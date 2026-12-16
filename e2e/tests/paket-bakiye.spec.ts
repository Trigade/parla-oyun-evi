import { test, expect } from "@playwright/test";
import { ADMIN_USERNAME, ADMIN_PASSWORD } from "../utils/api";
import * as api from "../utils/api";
import { genValidTC, genValidPhone } from "../utils/tc";
import { oturumGirisiniGeriCek, psql, testMusterileriniSil } from "../utils/db";
import { loginViaUIWithTotp } from "../utils/auth";

// Saat bakiyeli paket: 10 saatlik paketten 1 saat kullanılınca 9 saat kalmalı ve değeri de
// azalmalı; bakiyeyi aşan oturum ücretsiz düşülemez, aşanı tahsil edilir. Kurulum API ile,
// kritik adımlar (giriş, müşteri seçimi, paketten düş) UI'dan. Gerçek 1 saat beklenemeyeceği
// için yalnızca bu testin kendi oturumlarının giriş zamanı DB'den geriye çekilir.

const PAKET_KURUS = 150000;
const ad = `E2EBakiye${Date.now()}`;
let paketTanimId = 0;
let musteriId = 0;
let tc = "";

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  const token = await api.adminToken();
  await api.ensureGunAcik(token);
  const tanim = await api.createPackageDefinition(token, {
    tur: "bakiye",
    ad: `E2E 10 Saatlik ${Date.now()}`,
    dakika: 600,
    aylik_ucret_kurus: PAKET_KURUS,
  });
  paketTanimId = tanim.id;

  // Müşteri, ilk oturumla birlikte oluşur; paketi sattıktan sonra oturumu kapatıp yeniden açacağız.
  tc = genValidTC();
  const c = await api.createCheckedInTestCustomer(token, { tc, ad, soyad: "Musteri", telefon: genValidPhone() });
  musteriId = c.customerId;
  await api.closeSession(token, c.sessionId);
  await api.purchasePackage(token, musteriId, paketTanimId, "nakit");
});

test.afterAll(async () => {
  // Hata olsa da çalışır; yalnızca bu testin ürettiği kayıtlara dokunur.
  if (musteriId) testMusterileriniSil([musteriId]);
  if (paketTanimId) psql(`UPDATE package_definitions SET aktif = false WHERE id = ${paketTanimId}`);
});

async function oturumAcVeSec(page: import("@playwright/test").Page, dakikaGeri: number) {
  const token = await api.adminToken();
  const s = await api.startSession(token, { tc_kimlik_no: tc, ad, soyad: "Musteri", telefon: genValidPhone() });
  oturumGirisiniGeriCek(s.oturum.id, dakikaGeri);
  await page.goto("/");
  await page.getByRole("cell", { name: `${ad} Musteri` }).click();
  return s.oturum.id;
}

test("Müşteriler listesinde 'Kalan Süre' hücresi bakiyeyi gösterir", async ({ page }) => {
  await loginViaUIWithTotp(page, ADMIN_USERNAME, ADMIN_PASSWORD);
  await page.goto("/musteriler");
  await page.getByPlaceholder(/Örn: Ahmet/).fill(ad);
  const satir = page.getByRole("row", { name: new RegExp(`${ad} Musteri`) });
  await expect(satir.getByText("10 saat kaldı")).toBeVisible();
});

test("1 saat kullanılıp 'Paketten Düş' ile kapatılınca bakiye 9 saate ve değer 1.350 TL'ye düşer", async ({ page }) => {
  const token = await api.adminToken();
  await loginViaUIWithTotp(page, ADMIN_USERNAME, ADMIN_PASSWORD);
  await expect(page.getByRole("heading", { name: "Kasa Ekranı" })).toBeVisible();

  const oturumId = await oturumAcVeSec(page, 60);
  await expect(page.getByText(/Kalan bakiye: 10 saat \(.*1\.500,00.* değerinde\) \/ toplam 10 saat/)).toBeVisible();
  await page.getByRole("button", { name: "Paketten Düş (Ücretsiz)" }).click();
  await expect(page.getByRole("cell", { name: `${ad} Musteri` })).toHaveCount(0, { timeout: 10000 });

  const [paket] = await api.listCustomerPackages(token, musteriId);
  expect(paket.kalan_dakika).toBe(540);
  expect(paket.kalan_deger_kurus).toBe((PAKET_KURUS * 9) / 10);
  const oturum = (await api.getCustomerSessions(token, musteriId)).find((s) => s.id === oturumId)!;
  expect(oturum.paketten_dusulen_dakika).toBe(60);
  expect(oturum.tahsil_tutar_kurus).toBe(0);

  // Yeni oturum açılınca kasada 9 saat görünür.
  await oturumAcVeSec(page, 1);
  await expect(page.getByText(/Kalan bakiye: 9 saat \(.*1\.350,00.* değerinde\) \/ toplam 10 saat/)).toBeVisible();
  await page.getByRole("button", { name: "Nakit Ödendi" }).click(); // 1 dk'lık oturum: bakiyeden değil normal ücretle kapanır
  await expect(page.getByRole("cell", { name: `${ad} Musteri` })).toHaveCount(0, { timeout: 10000 });
});

test("1 dakikadan kısa oturumda 'Paketten Düş' bilgi mesajı gösterir ve bakiye değişmez", async ({ page }) => {
  const token = await api.adminToken();
  const onceki = (await api.listCustomerPackages(token, musteriId))[0].kalan_dakika ?? 0;
  await loginViaUIWithTotp(page, ADMIN_USERNAME, ADMIN_PASSWORD);
  await expect(page.getByRole("heading", { name: "Kasa Ekranı" })).toBeVisible();

  await oturumAcVeSec(page, 0); // giriş zamanı geri çekilmez: 0 tam dakika
  await page.getByRole("button", { name: "Paketten Düş (Ücretsiz)" }).click();
  await expect(page.getByText(/1 dakikadan kısa sürdüğü için ücretsiz kapatıldı/)).toBeVisible();
  await expect(page.getByRole("cell", { name: `${ad} Musteri` })).toHaveCount(0, { timeout: 10000 });

  const [paket] = await api.listCustomerPackages(token, musteriId);
  expect(paket.kalan_dakika ?? 0).toBe(onceki);
});

test("kalan bakiyeyi aşan oturumda 'Paketten Düş' devre dışıdır; 'Aşanı Tahsil Et: Nakit' bakiyeyi sıfırlar", async ({ page }) => {
  const token = await api.adminToken();
  await loginViaUIWithTotp(page, ADMIN_USERNAME, ADMIN_PASSWORD);
  await expect(page.getByRole("heading", { name: "Kasa Ekranı" })).toBeVisible();

  const oturumId = await oturumAcVeSec(page, 600); // 540 dk kalanı 60 dk aşar
  await expect(page.getByText(/Kalan bakiye: 9 saat/)).toBeVisible();
  await expect(page.getByText(/Kalan bakiyeyi 1 saat aşıyor/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Paketten Düş (Ücretsiz)" })).toBeDisabled();
  await page.getByRole("button", { name: "Aşanı Tahsil Et: Nakit" }).click();
  await expect(page.getByRole("cell", { name: `${ad} Musteri` })).toHaveCount(0, { timeout: 10000 });

  const [paket] = await api.listCustomerPackages(token, musteriId);
  expect(paket.kalan_dakika ?? 0).toBe(0); // omitempty: 0 alanda görünmez
  expect((await api.getPackageStatus(token, musteriId)).var).toBe(false);
  const oturum = (await api.getCustomerSessions(token, musteriId)).find((s) => s.id === oturumId)!;
  expect(oturum.paketten_dusulen_dakika).toBe(540);
  expect(oturum.tahsil_tutar_kurus).toBeGreaterThan(0);
});

test("250 dakika önce eski bakiyeyi bitirir, yeni paketten 50 dakika düşer", async () => {
  const token = await api.adminToken();
  await api.ensureGunAcik(token);
  const kimlik = { tc: genValidTC(), ad: `E2EFifo${Date.now()}`, soyad: "Musteri", telefon: genValidPhone() };
  const c = await api.createCheckedInTestCustomer(token, kimlik);
  const tanimlar: number[] = [];
  try {
    async function satinAl(dakika: number) {
      const tanim = await api.createPackageDefinition(token, {
        tur: "bakiye", ad: `E2E FIFO ${dakika} ${Date.now()}`, dakika, aylik_ucret_kurus: PAKET_KURUS,
      });
      tanimlar.push(tanim.id);
      return api.purchasePackage(token, c.customerId, tanim.id);
    }
    const ilk = await satinAl(300);
    oturumGirisiniGeriCek(c.sessionId, 100);
    await api.closeSession(token, c.sessionId, "nakit", "ucretsiz");
    const ikinci = await satinAl(200);
    expect((await api.getPackageStatus(token, c.customerId)).kalan_dakika).toBe(400);
    const { tc: numara, ...bilgiler } = kimlik;
    const { oturum } = await api.startSession(token, { ...bilgiler, tc_kimlik_no: numara });
    oturumGirisiniGeriCek(oturum.id, 250);
    await api.closeSession(token, oturum.id, "nakit", "ucretsiz");
    const paketler = await api.listCustomerPackages(token, c.customerId);
    expect(paketler.find(p => p.id === ilk.id)!.kalan_dakika ?? 0).toBe(0);
    expect(paketler.find(p => p.id === ikinci.id)!.kalan_dakika).toBe(150);
    const kapanan = (await api.getCustomerSessions(token, c.customerId)).find(s => s.id === oturum.id)!;
    expect(kapanan.paketten_dusulen_dakika).toBe(250);
    expect(kapanan.tahsil_tutar_kurus).toBe(0);
  } finally {
    if (c.customerId > 2) testMusterileriniSil([c.customerId]);
    for (const id of tanimlar) if (id > 4) psql(`UPDATE package_definitions SET aktif = false WHERE id = ${id}`);
  }
});

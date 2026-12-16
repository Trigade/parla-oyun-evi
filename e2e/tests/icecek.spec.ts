import { test, expect } from "@playwright/test";
import * as api from "../utils/api";
import { genUsername } from "../utils/tc";
import { loginViaStorage } from "../utils/auth";

test("İçecek satışı, yetki, rapor ve iki kalem nakit ödeme", async ({ page, request }) => {
  const token = await api.adminToken();
  await api.ensureGunAcik(token);
  const headers = { Authorization: "Bearer " + token };
  const url = api.API_BASE + "/icecek-satislari";
  const gun = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
  async function gelir() {
    const res = await request.get(api.API_BASE + "/reports?from=" + gun + "&to=" + gun, { headers });
    expect(res.ok()).toBeTruthy();
    return (await res.json()).icecek_kurus;
  }
  const username = genUsername("icecek");
  const password = "GecerliSifre123";
  const user = await api.createUser(token, { username, password, is_admin: false, permissions: ["musteriler"] });
  const urunler: number[] = [];
  const satislar = new Set<number>();
  const customers: number[] = [];
  try {
    const kasiyer = await api.login(username, password);
    for (const ad of [username + " A", username + " B"]) {
      const res = await request.post(api.API_BASE + "/menu", { headers, data: { ad, fiyat_kurus: 1234 } });
      expect(res.status()).toBe(201);
      urunler.push((await res.json()).id);
    }
    const once = await gelir();
    const first = await api.createCheckedInTestCustomer(token);
    customers.push(first.customerId);
    const path = api.API_BASE + "/sessions/" + first.sessionId;
    const res = await request.post(path + "/icecekler", { headers, data: {
      kalemler: [{ urun_id: urunler[0], adet: 2, fiyat_kurus: 1 }],
    } });
    expect(res.status()).toBe(201);
    const satis = await res.json();
    const id = satis.ids[0];
    satislar.add(id);
    expect(satis.tutar_kurus).toBe(2468);
    expect(await gelir()).toBe(once);
    const paket = await request.post(path + "/close", { headers, data: {odeme_tipi:"paket", paket_modu:"ucretsiz"} });
    expect(paket.status()).toBe(400);
    expect(await paket.text()).toContain("İçecek ödemesi");
    const close = await request.post(path + "/close", {headers, data: {
      odeme_tipi:"kredi_karti", sure_duzeltme_dakika:30, ozel_tutar_kurus:5000
    }});
    expect(close.ok()).toBeTruthy();
    const paid = await close.json();
    expect(paid.icecek_toplam_kurus).toBe(2468);
    expect(paid.genel_toplam_kurus).toBe(paid.tahsil_tutar_kurus + 2468);
    expect(await gelir()).toBe(once + 2468);
    const iptal = url + "/" + id + "/iptal";
    expect((await request.post(iptal, { headers: { Authorization: "Bearer " + kasiyer.token } })).status()).toBe(403);
    expect((await request.post(iptal, { headers })).ok()).toBeTruthy();
    satislar.delete(id);
    expect(await gelir()).toBe(once);

    const second = await api.createCheckedInTestCustomer(token);
    customers.push(second.customerId);
    await loginViaStorage(page, api.ADMIN_USERNAME, api.ADMIN_PASSWORD);
    await page.goto("/");
    await page.getByRole("row").filter({hasText:second.ad + " " + second.soyad}).click();
    for (const ad of [username + " A", username + " B"]) {
      const added = page.waitForResponse(r => r.url().endsWith("/icecekler") && r.request().method() === "POST");
      await page.getByRole("button", {name:ad}).click();
      satislar.add((await (await added).json()).ids[0]);
      await expect(page.getByText(`1 × ${ad} · ₺12,34`, { exact: true })).toBeVisible();
    }
    const response = page.waitForResponse(r => r.url().endsWith("/sessions/" + second.sessionId + "/close"));
    await page.getByRole("button", {name:"Nakit Ödendi", exact:true}).click();
    expect(await (await response).json()).toMatchObject({odeme_tipi:"nakit", icecek_toplam_kurus:2468});
  } finally {
    for (const id of satislar) await request.post(url + "/" + id + "/iptal", { headers });
    for (const id of urunler) await api.patch("/menu/" + id, token, { aktif: false });
    for (const id of customers) await api.deleteCustomer(token,id);
    await api.deleteUser(token, user.id);
  }
});

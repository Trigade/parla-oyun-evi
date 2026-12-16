import { test, expect, type Page } from "@playwright/test";
import { ADMIN_USERNAME, ADMIN_PASSWORD } from "../utils/api";
import * as api from "../utils/api";
import { loginViaStorage } from "../utils/auth";

async function gotoFiyatPolitikasi(page: Page) {
  await loginViaStorage(page, ADMIN_USERNAME, ADMIN_PASSWORD);
  await page.goto("/fiyat-politikasi");
  await expect(page.getByRole("heading", { name: "Fiyat Politikası" })).toBeVisible();
}

test.describe("Fiyat Politikası", () => {
  test("süre blokları düzenlenir ve fiyat geçmişi görüntülenir", async ({ page }) => {
    await gotoFiyatPolitikasi(page);
    await expect(page.getByRole("heading", { name: "Ücretleri Güncelle" })).toBeVisible();
    await page.getByLabel("1. blok bitiş (dk)", { exact: true }).fill("75");
    await expect(page.getByLabel("1 sa 15 dk", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("0–75 dk", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "Fiyat Geçmişi" })).toBeVisible();
  });

  test("negatif ücret client-side hata mesajıyla engellenir (kaydedilmez)", async ({ page }) => {
    await gotoFiyatPolitikasi(page);
    await page.locator("#fiyat-0").fill("-25");
    await page.getByRole("button", { name: "Kaydet ve Uygula" }).click();

    await expect(page.getByText(/için geçerli bir ücret girin\.$/)).toBeVisible();
  });

  test("yeni fiyat politikası eklenince aktif politika güncellenir (ve test sonunda eski değere geri döndürülür)", async ({ page }) => {
    // Bu test GERÇEK/canlı fiyatları değiştirir — bundan sonra kapanan tüm
    // oturumların tutar hesaplaması etkilenir. Bu yüzden varsayılan olarak ATLANIR;
    // bilinçli olarak çalıştırmak isteyen RUN_DESTRUCTIVE_TESTS=1 ayarlamalıdır.
    test.skip(
      process.env.RUN_DESTRUCTIVE_TESTS !== "1",
      "Canlı fiyat politikasını değiştiren yıkıcı bir test; sadece RUN_DESTRUCTIVE_TESTS=1 ile çalışır."
    );

    const token = await api.adminToken();
    const orijinal = await api.getActivePricingPolicy(token);
    const orijinalTiers = orijinal.tiers.map(({ min_dakika, max_dakika, tutar_kurus }) => ({ min_dakika, max_dakika, tutar_kurus }));

    try {
      await gotoFiyatPolitikasi(page);
      await page.locator("#fiyat-0").fill("77");
      await page.getByRole("button", { name: "Kaydet ve Uygula" }).click();

      await expect(page.getByText(/itibarıyla geçerli\.$/)).toBeVisible();
      const yeni = await api.getActivePricingPolicy(token);
      expect(yeni.tiers[0].tutar_kurus).toBe(7700);
    } finally {
      await api.createPricingPolicy(token, orijinalTiers, orijinal.yuvarlama_tolerans_dakika);
    }
  });
});

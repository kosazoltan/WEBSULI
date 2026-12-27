/** Előfizetés F14 (docs/specs/2026-12-27-elofizetes-f14-elesitesi-ellenorzo.md) R4: az ellenőrzőlista az admin felületen. */
import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block" });

for (const width of [360, 1280]) {
  test(`R4: ${width} képpontnál látszik, mi van hátra, kinek a dolga; hibánál és kérésre újratölt`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const vat = { id: "vat", title: "Áfabeállítás", state: "teendo", owner: "konyvelo", next: "A könyvelő döntése után: BILLING_VAT=27 vagy BILLING_VAT=AAM." };
    const prices = { id: "stripe-prices", title: "Árak a Stripe-ban", state: "ismeretlen", owner: "fejlesztes", next: "A Stripe most nem válaszol. Nézd meg újra egy kicsit később!" };
    let down = true;
    await page.route("**/api/**", (r) => r.fulfill({ json: [] }));
    await page.route("**/api/auth/user", (r) => r.fulfill({ json: { id: "fixture", isAdmin: true, firstName: "Teszt" } }));
    await page.route("**/api/admin/parent-dashboard*", (r) => r.fulfill({ json: { days: 7, cutoff: "2026-12-27T09:00:00Z", students: [], totalStudents: 0, totalXp: 0, totalGames: 0, gamesCatalog: [] } }));
    await page.route("**/api/admin/billing-readiness", (r) => (down ? r.fulfill({ status: 500, json: { message: "x" } })
      : r.fulfill({ json: { saleOpen: false, paywallOn: false, items: [{ id: "mail", title: "Levélküldés", state: "kesz", owner: "te", next: "A levélküldő be van állítva." }, vat, prices] } })));
    await page.goto("/admin?tab=parent-dashboard");
    const card = page.getByTestId("readiness-card");
    await expect(card.getByRole("alert")).toContainText("nem töltődött be", { timeout: 20_000 });
    down = false;
    await card.getByRole("button", { name: "Újra" }).click();
    await expect(page.getByTestId("readiness-summary")).toHaveText("1 kész, 2 van hátra. Vásárolni most nem lehet. Minden tananyag nyitva van.");
    await expect(page.getByTestId("readiness-vat")).toContainText(/Teendő: Áfabeállítás.*Könyvelő.*BILLING_VAT=27/s);
    await expect(page.getByTestId("readiness-stripe-prices")).toContainText("Most nem ellenőrizhető");
    await expect(page.getByTestId("readiness-mail")).toBeHidden();
    await page.getByTestId("readiness-done").click();
    await expect(page.getByTestId("readiness-mail")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    Object.assign(vat, { state: "kesz", next: "Be van állítva." });
    await page.getByTestId("readiness-refresh").click();
    await expect(page.getByTestId("readiness-summary")).toContainText("2 kész, 1 van hátra.");
  });
}

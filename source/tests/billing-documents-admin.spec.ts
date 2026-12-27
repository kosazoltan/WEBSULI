/** Előfizetés F6 (docs/specs/2026-12-27-elofizetes-f6-szamlazas.md) B7: bizonylatok az admin felületen. */
import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block" });

for (const width of [360, 1280]) {
  test(`B7: ${width} képpontnál a figyelmet kérő számla oka látszik, a vevő javítása után elkészül`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const buyer = { name: "Minta Szülő", country: "HU", postalCode: "1011", city: "Budapest", address: "Minta utca" };
    const doc = { id: "d1", kind: "invoice", amountHuf: 2990, buyer, status: "attention", number: null as string | null, errorCode: "BAD_ADDRESS" as string | null, paidAt: "2026-12-27T09:00:00Z", issuedAt: null as string | null };
    const view = { ready: false, documents: [doc] }, saved: unknown[] = [];
    await page.route("**/api/**", (r) => r.fulfill({ json: [] }));
    await page.route("**/api/auth/user", (r) => r.fulfill({ json: { id: "fixture", isAdmin: true, firstName: "Teszt" } }));
    await page.route("**/api/csrf-token", (r) => r.fulfill({ json: { csrfToken: "t" } }));
    await page.route("**/api/admin/parent-dashboard*", (r) => r.fulfill({ json: { days: 7, cutoff: "2026-12-27T09:00:00Z", students: [], totalStudents: 0, totalXp: 0, totalGames: 0, gamesCatalog: [] } }));
    await page.route("**/api/admin/billing-documents", (r) => r.fulfill({ json: view }));
    await page.route("**/api/admin/billing-documents/d1/buyer", (r) => {
      saved.push(r.request().postDataJSON());
      if (saved.length === 1) return r.fulfill({ status: 400, json: { message: "Nézd át az adatokat! Az irányítószám négy számjegy." } });
      Object.assign(doc, { status: "issued", number: "WS-1", errorCode: null, issuedAt: "2026-12-28T09:00:00Z" });
      return r.fulfill({ json: view });
    });
    await page.goto("/admin?tab=parent-dashboard");
    await expect(page.getByTestId("documents-not-ready")).toContainText("még nincs bekötve");
    const row = page.getByTestId("document-d1");
    await expect(row).toContainText(/Számla: Minta Szülő, 2\s?990 Ft.*Figyelmet kér: hibás név vagy cím/s);
    await page.getByTestId("button-correct-d1").click();
    await page.getByTestId("buyer-address").fill("Minta utca 1.");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.getByTestId("button-buyer-save").click();
    await expect(page.getByRole("alert")).toContainText("Nézd át az adatokat");
    await page.getByTestId("button-buyer-save").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByTestId("documents-issued").click();
    await expect(row).toContainText("WS-1, kiállítva: 2026. december 28.");
    expect(saved[1]).toEqual({ name: "Minta Szülő", postalCode: "1011", city: "Budapest", address: "Minta utca 1." });
  });
}

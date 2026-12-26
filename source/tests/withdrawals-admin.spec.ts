/** Előfizetés F7 (docs/specs/2026-12-26-elofizetes-f7-elallas.md) E9: a visszatérítés jóváhagyása az admin felületen. */
import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block" });

for (const width of [360, 1280]) {
  test(`E9: ${width} képpontnál az elállás összege és határideje látszik, a jóváhagyás két lépés, a meghiúsult újraindítható`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const item = { id: "w1", name: "Minta Szülő", product: "alap_ev", receivedAt: "2026-12-27T09:00:00Z", refundBy: "2027-01-10T09:00:00Z", stoppedAt: "2026-12-27T09:00:02Z", approvedAt: null as string | null, failedAt: null as string | null, refundedAt: null as string | null, amountHuf: 24900, externalId: "sub_minta" };
    let approvals = 0;
    await page.route("**/api/**", (r) => r.fulfill({ json: [] }));
    await page.route("**/api/auth/user", (r) => r.fulfill({ json: { id: "fixture", isAdmin: true, firstName: "Teszt" } }));
    await page.route("**/api/csrf-token", (r) => r.fulfill({ json: { csrfToken: "t" } }));
    await page.route("**/api/admin/parent-dashboard*", (r) => r.fulfill({ json: { days: 7, cutoff: "2026-12-27T09:00:00Z", students: [], totalStudents: 0, totalXp: 0, totalGames: 0, gamesCatalog: [] } }));
    await page.route("**/api/admin/withdrawals", (r) => r.fulfill({ json: [item] }));
    await page.route("**/api/admin/withdrawals/w1/approve", (r) => {
      approvals++;
      Object.assign(item, { approvedAt: "2026-12-28T09:00:00Z" }, approvals === 1 ? { failedAt: "2026-12-28T09:00:01Z" } : { failedAt: null, refundedAt: "2026-12-29T09:00:00Z" });
      return r.fulfill({ json: [item] });
    });
    await page.goto("/admin?tab=parent-dashboard");
    const row = page.getByTestId("withdrawal-w1"), button = page.getByTestId("button-approve-w1");
    await expect(row).toContainText(/Minta Szülő, 24\s?900 Ft.*2027\. január 10\..*Jóváhagyásra vár/s);
    await button.click();
    await expect(page.getByRole("alertdialog")).toContainText(/24\s?900 Ft visszatérítése/);
    expect(approvals).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.getByTestId("button-approve-confirm").click();
    await expect(row).toContainText("A visszatérítés nem sikerült");
    await expect(button).toHaveText("Visszatérítés újra");
    await button.click();
    await page.getByTestId("button-approve-confirm").click();
    await expect(row).toContainText("Visszatérítve: 2026. december 29.");
    await expect(button).toHaveCount(0);
    expect(approvals).toBe(2);
  });
}

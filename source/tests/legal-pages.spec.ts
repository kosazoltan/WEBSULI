/** Előfizetés F9 (docs/specs/2026-12-27-elofizetes-f9-jogi-oldalak.md) J1, J4, J5: a jogi oldalak és a rájuk mutató hivatkozások a böngészőben. */
import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block" });
const PAGES = [["/impresszum", "Impresszum", false], ["/adatvedelem", "Adatkezelési tájékoztató", true], ["/sutik", "Sütik és helyi tárolás", false], ["/aszf", "Általános szerződési feltételek", true], ["/elallas", "Elállási tájékoztató", true]] as const;

for (const width of [360, 1280]) {
  test(`J1, J4: ${width} képpontnál mind az öt oldal közvetlenül megnyílik, a tervezet jelölve`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    for (const [path, title, draft] of PAGES) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
      await expect(page).toHaveTitle(`${title} – WebSuli`);
      await expect(page.getByTestId("legal-draft")).toHaveCount(draft ? 1 : 0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), path).toBe(true);
    }
  });

  test(`J1: ${width} képpontnál a lábléc a főoldalról vezet, a leckében nincs`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    const footer = page.getByTestId("site-footer");
    await expect(footer.getByRole("link")).toHaveText(["Impresszum", "Adatkezelés", "Sütik", "ÁSZF", "Elállás"]);
    for (const link of await footer.getByRole("link").all()) expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await footer.getByRole("link", { name: "Impresszum" }).click();
    await expect(page.getByTestId("page-legal")).toContainText("02-10-060505");
    await page.goto("/preview/nincs-ilyen");
    await expect(footer).toHaveCount(0);
  });
}

test("J5: a családi nyilatkozat mellől új lapon nyílik a szöveg, a jelölőnégyzet nem változik", async ({ page, context }) => {
  await page.route("**/api/auth/user", (r) => r.fulfill({ json: null }));
  await page.route("**/api/csrf-token", (r) => r.fulfill({ json: { csrfToken: "t" } }));
  await page.route("**/api/player/status", (r) => r.fulfill({ json: { enabled: true } }));
  await page.route("**/api/player/me", (r) => r.fulfill({ json: { id: "p-1", nickname: "Szülő", needsProfile: false } }));
  await page.route("**/api/player/family", (r) => r.fulfill({ json: { family: null, maxChildren: 4, consentVersions: { terms: "t", privacy: "t", guardian: "t" } } }));
  await page.goto("/csalad");
  for (const [name, path] of [["általános szerződési feltételeket", "/aszf"], ["adatkezelési tájékoztatót", "/adatvedelem"]] as const) {
    const opened = context.waitForEvent("page");
    await page.getByRole("link", { name }).click();
    const tab = await opened;
    await tab.waitForLoadState("domcontentloaded");
    expect(new URL(tab.url()).pathname).toBe(path);
    await tab.close();
  }
  for (const kind of ["terms", "privacy"]) await expect(page.getByTestId(`consent-${kind}`)).not.toBeChecked();
  await page.getByTestId("consent-terms").click();
  await expect(page.getByTestId("consent-terms")).toBeChecked();
});

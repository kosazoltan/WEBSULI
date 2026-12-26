/** SEC-06b (docs/specs/2026-12-26-potlas-nyitott-hibak.md, H11): a feliratkozás megerősítése a böngészőben; H10: a kereső betűmérete telefonon. */
import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block", viewport: { width: 360, height: 740 } });

test("a megerősítő link csak gombnyomásra iratkoztat fel, és a token eltűnik a címsorból", async ({ page }) => {
  const sent: unknown[] = [];
  await page.route("**/api/csrf-token", (r) => r.fulfill({ json: { csrfToken: "t" } }));
  await page.route("**/api/subscribe-email/confirm", (r) => { sent.push(r.request().postDataJSON()); return r.fulfill({ json: { success: true } }); });
  await page.goto("/feliratkozas#t=abc.DEF-1_2");
  await expect(page.getByText("Megerősíted a feliratkozást?")).toBeVisible();
  await expect(page).toHaveURL(/\/feliratkozas$/);
  expect(sent).toEqual([]);
  await page.getByTestId("button-subscribe-confirm").click();
  await expect(page.getByText("Kész, feliratkoztál!")).toBeVisible();
  expect(sent).toEqual([{ token: "abc.DEF-1_2" }]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

// A szerver 400-as döntését a subscribe-email.test.ts méri; az e2e-szerver http-n fut, ott a Secure süti miatt nincs valódi írás.
test("hibás link: érthető üzenet; link nélkül nincs gomb; hálózati hibánál újra lehet próbálni", async ({ page }) => {
  let status = 503;
  await page.route("**/api/csrf-token", (r) => r.fulfill({ json: { csrfToken: "t" } }));
  await page.route("**/api/subscribe-email/confirm", (r) => r.fulfill({ status, json: { message: "x" } }));
  await page.goto("/feliratkozas#t=hamis.token");
  await page.getByTestId("button-subscribe-confirm").click();
  await expect(page.getByRole("alert")).toContainText("próbáld újra");
  status = 400;
  await page.getByTestId("button-subscribe-confirm").click();
  await expect(page.getByText("Ez a link hibás vagy lejárt")).toBeVisible();
  await page.goto("/feliratkozas");
  await page.reload();
  await expect(page.getByTestId("button-subscribe-confirm")).toHaveCount(0);
});

test("kétlépcsős feliratkozásnál a párbeszédablak a postaládához irányít", async ({ page }) => {
  await page.route("**/api/csrf-token", (r) => r.fulfill({ json: { csrfToken: "t" } }));
  await page.route("**/api/subscribe-email", (r) => r.fulfill({ json: { success: true, pending: true } }));
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.goto("/");
  await page.getByTestId("button-open-subscribe-dialog").click();
  await page.getByTestId("input-subscribe-email").fill("szulo@example.com");
  await page.getByTestId("dialog-email-subscribe").getByTestId("checkbox-classroom-3").click();
  await page.getByTestId("dialog-email-subscribe").locator("button[type=submit]").click();
  await expect(page.getByTestId("subscribe-pending")).toContainText("Nézd meg a postaládád!");
});

test("H10: a főoldali kereső telefonon legalább 16 px (iOS nem nagyít bele)", async ({ page }) => {
  await page.goto("/");
  expect(await page.getByTestId("input-search").evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(16);
});

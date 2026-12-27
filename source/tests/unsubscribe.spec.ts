/** Leiratkozás (docs/specs/2026-12-27-leiratkozas.md) L4, L5: a levélből megnyíló oldal. */
import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block" });
const TOKEN = "AbC_123-xyz";

for (const width of [360, 1280]) {
  test(`L5: ${width} képpontnál gombnyomásra iratkozik le, megnyitástól nem; hálózati hiba után újra próbálható`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const bodies: unknown[] = [];
    await page.route("**/api/csrf-token", (r) => r.fulfill({ json: { csrfToken: "t" } }));
    await page.route("**/api/email/unsubscribe", async (r) => {
      bodies.push(r.request().postDataJSON());
      if (bodies.length === 1) await r.fulfill({ status: 500, json: { message: "hiba" } }); else await r.fulfill({ json: { success: true } });
    });
    await page.goto(`/leiratkozas#t=${TOKEN}`);
    const box = page.getByTestId("page-unsubscribe"), button = page.getByTestId("button-unsubscribe");
    await expect(box).toContainText("Leiratkozol a levelekről?");
    expect(page.url()).not.toContain(TOKEN);
    expect(bodies).toEqual([]);
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await button.click();
    await expect(page.getByRole("alert")).toContainText("Most nem sikerült");
    await button.click();
    await expect(box).toContainText("Kész, leiratkoztál!");
    expect(bodies).toEqual([{ token: TOKEN }, { token: TOKEN }]);
    await expect(button).toHaveCount(0);
  });
}

test("L2, L4: hibás linknél nincs gomb, van elérhetőség; a fejléc címe a gombos oldalra visz", async ({ page }) => {
  await page.goto("/leiratkozas");
  await expect(page.getByTestId("page-unsubscribe")).toContainText("Ez a link hibás");
  await expect(page.getByTestId("button-unsubscribe")).toHaveCount(0);
  const answer = await page.request.get(`/api/email/unsubscribe?t=${TOKEN}`, { maxRedirects: 0 });
  expect(answer.status()).toBe(302);
  expect(answer.headers().location).toMatch(new RegExp(`/leiratkozas#t=${TOKEN}$`));
});

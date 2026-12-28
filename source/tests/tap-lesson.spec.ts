/** Koppintós lecke (docs/specs/2026-12-28-tananyag-f18-kezdo-kor.md) K3–K5 a böngészőben. */
import { expect, test, type Page } from "@playwright/test";
import { tapLessonFixture } from "../shared/fixtures/tap-lesson";

test.use({ serviceWorkers: "block" });
const lesson = tapLessonFixture();

async function open(page: Page, over: Record<string, unknown> = {}) {
  const sent: Array<Record<string, unknown>> = [];
  await page.addInitScript(() => {
    const said: string[] = []; (window as unknown as { __said: string[] }).__said = said;
    const synth = { speaking: false, pending: false, getVoices: () => [{ name: "Magyar", lang: "hu-HU", localService: true }], cancel() {}, addEventListener() {}, speak(u: SpeechSynthesisUtterance) { said.push(u.text); setTimeout(() => { u.onstart?.(new Event("start") as SpeechSynthesisEvent); u.onend?.(new Event("end") as SpeechSynthesisEvent); }, 5); } };
    Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true });
  });
  await page.route("**/api/**", (r) => r.fulfill({ json: [] }));
  await page.route("**/api/config", (r) => r.fulfill({ json: { baseUrl: "", materialOrigin: "", environment: "test" } }));
  await page.route("**/api/auth/user", (r) => r.fulfill({ status: 401, json: {} }));
  await page.route("**/api/html-files/tap1", (r) => r.fulfill({ json: { id: "tap1", title: lesson.title, description: lesson.description, classroom: 2, contentType: "kezdo", content: JSON.stringify(lesson), ...over } }));
  await page.route("**/api/material-result", (r) => { sent.push(r.request().postDataJSON() as Record<string, unknown>); return r.fulfill({ status: 202, json: { success: true } }); });
  await page.goto("/preview/tap1");
  return sent;
}
const said = (page: Page) => page.evaluate(() => (window as unknown as { __said: string[] }).__said);
const wide = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

for (const [width, height] of [[360, 740], [768, 1024], [1280, 800]] as const) {
  test(`K3: ${width} képpontnál elfér, a gombok nagyok és látszanak`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    expect(await wide(page)).toBeLessThanOrEqual(0);
    await page.getByTestId("tap-start").click();
    await page.getByTestId("tap-begin").click();
    for (let i = 0; i < 8; i++) {
      await expect(page.getByTestId("tap-task")).toHaveAttribute("data-phase", "kerdes");
      const boxes = await page.locator(".tap-option").evaluateAll((els) => els.map((el) => { const b = el.getBoundingClientRect(); return { h: b.height, bottom: b.bottom + window.scrollY }; }));
      expect(boxes).toHaveLength(4);
      for (const b of boxes) { expect(b.h).toBeGreaterThanOrEqual(64); expect(b.bottom).toBeLessThanOrEqual(height); }
      expect(await wide(page)).toBeLessThanOrEqual(0);
      await page.getByTestId("tap-option-right").click();
      await page.getByTestId("tap-next").click();
    }
    await expect(page.getByTestId("tap-end")).toBeVisible();
  });
}

test("K4: felolvas, hibánál a kép számol, kör végén csillag, szülői mondat és egy eredményküldés; újratöltés után a csillag megvan", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const sent = await open(page);
  await page.getByTestId("tap-start").click();
  await page.getByTestId("tap-begin").click();
  await expect.poll(() => said(page)).toEqual([lesson.rounds[0]!.say, "Mennyi 2-szor 3?"]);
  await page.getByTestId("tap-replay").click();
  await expect.poll(async () => (await said(page)).length).toBe(3);

  // Egy hiba: segít; a rossz gomb kialszik, a csoportok alatt összeg jelenik meg, a jó gomb még a gyereké.
  await page.getByTestId("tap-option").first().click();
  await expect(page.getByTestId("tap-task")).toHaveAttribute("data-phase", "segit");
  await expect(page.locator(".tap-option:disabled")).toHaveCount(1);
  await expect(page.locator(".tap-sum").nth(1)).toHaveText("6");
  await expect(page.getByTestId("tap-next")).toHaveCount(0);
  await page.getByTestId("tap-option-right").click();
  await page.getByTestId("tap-next").click();
  // Két hiba: megmutatja a jó választ.
  for (let i = 0; i < 2; i++) await page.locator('[data-testid="tap-option"]:not(:disabled)').first().click();
  await expect(page.getByTestId("tap-task")).toHaveAttribute("data-phase", "mutat");
  await expect(page.getByTestId("tap-option-right")).toHaveAttribute("data-right", "true");
  await page.getByTestId("tap-next").click();
  for (let i = 0; i < 6; i++) { await page.getByTestId("tap-option-right").click(); await page.getByTestId("tap-next").click(); }

  await expect(page.getByTestId("tap-parent-sentence")).toHaveText("Szülőnek: „A 3-as tábla”: 8 feladatból 6 sikerült elsőre. Ezt érdemes még gyakorolni: 2 · 3 és 3 · 3.");
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toMatchObject({ materialId: "tap1", subject: lesson.title, auto: true });
  expect(String(sent[0]!.body)).toContain("75%");
  await page.reload();
  await expect(page.getByTestId("tap-round-harmas")).toHaveAttribute("data-done", "true");
  await expect(page.getByTestId("tap-start")).toHaveText("Folytassuk!");
});

test("a hang kikapcsolható, és kikapcsolva marad", async ({ page }) => {
  await open(page);
  await page.getByTestId("tap-sound").click();
  await page.getByTestId("tap-start").click();
  await page.getByTestId("tap-begin").click();
  await expect(page.getByTestId("tap-task")).toBeVisible();
  await expect(page.getByTestId("tap-replay")).toHaveCount(0);
  expect(await said(page)).toEqual([]);
  await page.reload();
  await expect(page.getByTestId("tap-sound")).toHaveAttribute("aria-pressed", "false");
});

test("K5: zárt lecke az előfizetéses oldalt mutatja; hibás tartalom érthető üzenetet ad", async ({ page }) => {
  await open(page, { locked: true, content: "" });
  await expect(page.getByTestId("locked-material")).toBeVisible();
  await expect(page.getByTestId("tap-lesson")).toHaveCount(0);
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await open(page, { content: "{}" });
  await expect(page.getByTestId("tap-broken")).toContainText("most nem nyitható meg");
});

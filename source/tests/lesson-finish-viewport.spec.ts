import { test, expect, type Locator, type Page } from "@playwright/test";

// MOBIL-KIERTEKELES-LATOTER (docs/specs/2026-12-09-mobil-kiertekeles-latoter.md). Live measurement 2026-12-08: on a phone the
// confirm buttons appeared below the viewport (top 724/784 in 640 px) and the result 6157 px below it. `locator.click()` scrolls
// the target into view first and hides exactly this bug, so every evaluation step here is a real coordinate tap
// (`page.touchscreen.tap`) on what the learner can actually see.

test.use({ serviceWorkers: "block", isMobile: true, hasTouch: true });

/** Waits until the page stops scrolling (smooth scroll has settled), so a tap lands where the element is drawn. */
async function settled(page: Page) {
  await page.waitForFunction(() => new Promise<boolean>(resolve => {
    const y = scrollY;
    requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve(scrollY === y))));
  }));
}

async function tapOn(page: Page, target: Locator) {
  await expect(target).toBeInViewport({ ratio: 1 });
  await settled(page);
  const box = (await target.boundingBox())!;
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
}

/** The element is fully on screen and not covered (e.g. by the sticky tab bar). */
async function expectSeen(target: Locator) {
  await expect(target).toBeInViewport({ ratio: 1 });
  await expect.poll(() => target.evaluate(el => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!hit && el.contains(hit);
  })).toBe(true);
}

/**
 * Puts the finish button at the bottom of the screen, like after scrolling down to it with a thumb. The extra 24 px keep it
 * fully visible (`block: "end"` alone left a sub-pixel cut: viewport ratio 0.99), while the confirm buttons below it stay off
 * screen unless the app reveals them.
 */
async function finishAtBottom(page: Page, name: string) {
  const finish = page.getByRole("button", { name, exact: true });
  await finish.evaluate(el => { el.scrollIntoView({ block: "end", behavior: "instant" }); window.scrollBy({ top: 24, behavior: "instant" }); });
  return finish;
}

async function closeWithSkipped(page: Page, panel: Locator, finishName: string, resultName: string) {
  await tapOn(page, await finishAtBottom(page, finishName));
  const keep = panel.getByRole("button", { name: "Folytatom a kitöltést", exact: true });
  const close = panel.getByRole("button", { name: "Lezárom a kihagyásokkal", exact: true });
  await expectSeen(keep);
  await expectSeen(close);
  await expect(keep).toBeFocused();
  await tapOn(page, close);
  const title = page.getByRole("region", { name: resultName, exact: true }).getByRole("heading").first();
  await expectSeen(title);
  await expect(title).toBeFocused();
  return title;
}

for (const { width, height, reducedMotion } of [
  { width: 390, height: 844, reducedMotion: "no-preference" as const },
  { width: 360, height: 640, reducedMotion: "reduce" as const },
]) {
  test.describe(`${width}x${height} (${reducedMotion} motion)`, () => {
    test.use({ viewport: { width, height } });

    test("quiz: the confirm question and the result appear on screen after a tap", async ({ page }) => {
      await page.emulateMedia({ reducedMotion });
      const errors: string[] = [];
      page.on("pageerror", e => errors.push(e.message));
      await page.goto("/__lesson-runtime-probe?fusion=1");
      if (reducedMotion === "reduce") {
        await expect(page.locator("html")).toHaveCSS("scroll-behavior", "auto");
      }
      await tapOn(page, page.getByRole("tab", { name: "Kvíz", exact: true }));
      const panel = page.getByRole("tabpanel", { name: "Kvíz", exact: true });
      const quiz = panel.locator("[data-quiz-id]");
      await expect(quiz).toHaveCount(25);
      // Answering is not under test: two answers, the rest is skipped (the measured case).
      for (const n of [0, 1]) await quiz.nth(n).getByRole("button").first().click();
      const title = await closeWithSkipped(page, panel, "Kvíz kiértékelése", "Kvíz eredmény");
      await expect(title).toContainText("%");
      await expect(panel.getByText(/Nem válaszoltál · 0 pont/).first()).toBeAttached();
      expect(errors).toEqual([]);
    });

    test("tasks: the confirm question and the result appear on screen after a tap", async ({ page }) => {
      await page.emulateMedia({ reducedMotion });
      const errors: string[] = [];
      page.on("pageerror", e => errors.push(e.message));
      await page.goto("/__lesson-runtime-probe?fusion=1");
      await tapOn(page, page.getByRole("tab", { name: "Feladatok", exact: true }));
      const panel = page.getByRole("tabpanel", { name: "Feladatok", exact: true });
      await expect(panel.locator("[data-task-id]")).toHaveCount(15);
      await panel.locator("[data-task-id] textarea").first().fill("12");
      const title = await closeWithSkipped(page, panel, "Feladatok kiértékelése", "Feladatok eredmény");
      await expect(title).toContainText("%");
      expect(errors).toEqual([]);
    });
  });
}

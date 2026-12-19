import { expect, test } from "@playwright/test";

/** V4 (docs/specs/2026-11-24-valtozatossag-12-tengely-vegrehajtas.md): kvíztípusok a lecke-kvízben. */
test.use({ serviceWorkers: "block" });

test("kiegészítésnél a választott opció a hiányba kerül; a kakukktojás és a számolós kérdés címkét kap", async ({ page }) => {
  await page.goto("/__lesson-runtime-probe?fusion=1&quizFormats=1");
  const quizTab = page.getByRole("tab", { name: "Kvíz", exact: true });
  await quizTab.click();
  const questions = page.locator("[data-quiz-id]");
  await expect(questions).toHaveCount(25);
  // A random 25 of the 75 probe questions need not contain all four formats.
  // Resume a real saved round with one complete cycle and keep the remaining random questions.
  const cycle = ["q1", "q2", "q3", "q4"];
  await page.evaluate((ids) => {
    const key = Object.keys(localStorage).find(k => k.startsWith("websuli:fusion:probe-lesson:") && k.endsWith(":quiz"));
    if (!key) throw new Error("Missing probe quiz round");
    const round = JSON.parse(localStorage.getItem(key)!) as { ids: string[] };
    round.ids = [...ids, ...round.ids.filter(id => !ids.includes(id))].slice(0, round.ids.length);
    localStorage.setItem(key, JSON.stringify(round));
  }, cycle);
  await page.reload();
  await quizTab.click();
  await expect(questions).toHaveCount(25);
  expect(await questions.evaluateAll(els => els.slice(0, 4).map(el => el.getAttribute("data-quiz-format"))))
    .toEqual(["choice", "fillGap", "oddOneOut", "number"]);
  const gap = page.locator('[data-quiz-format="fillGap"]').first();
  await expect(gap).toBeVisible();
  await expect(gap.getByTestId("quiz-gap")).toHaveText("___");
  const first = gap.locator(".lesson-option").first();
  const text = (await first.textContent())!.trim();
  await first.click();
  await expect(gap.getByTestId("quiz-gap")).not.toHaveText("___");
  const fill = (await gap.getByTestId("quiz-gap").textContent())!.trim();
  expect(fill.length).toBeGreaterThan(0);
  expect(text).toContain(fill); // a gomb szövege a betűjelet (A/B/C) is tartalmazza
  await expect(page.locator('[data-quiz-format="oddOneOut"]').first()).toContainText("Kakukktojás");
  await expect(page.locator('[data-quiz-format="number"]').first()).toContainText("Számolós kérdés");
});

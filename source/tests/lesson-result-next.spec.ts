import { expect, test, type Locator, type Page } from "@playwright/test";
import { fusionFixture } from "../shared/fixtures/lesson-fusion";
import { balancedLayouts, choiceSeed } from "../shared/option-order";

/**
 * MOBIL-EREDMENY-UTJA (docs/specs/2026-12-06-mobil-eredmeny-utja.md) — real render, guest learner, 360×640: after the quiz the
 * result card offers "Következő lecke" + "Hibáim átnézése", a readable summary instead of the JSON download, and a login line.
 */
test.use({ serviceWorkers: "block" });

const LESSONS = [
  { id: "lesson-a", title: "Háromszögek A", classroom: 7, subject: "matematika", contentType: "lesson", createdAt: "2026-02-03T00:00:00Z" },
  { id: "lesson-b", title: "Háromszögek B", classroom: 7, subject: "matematika", contentType: "lesson", createdAt: "2026-02-02T00:00:00Z" },
  { id: "other-subject", title: "Más tantárgy", classroom: 7, subject: "magyar-nyelvtan", contentType: "lesson", createdAt: "2026-02-01T00:00:00Z" },
];

async function mock(page: Page) {
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/user") return route.fulfill({ json: null });
    if (path === "/api/csrf-token") return route.fulfill({ json: { csrfToken: "test" } });
    if (path === "/api/html-files") return route.fulfill({ json: LESSONS.map(l => ({ ...l, userId: null, description: null, content: "" })) });
    const file = LESSONS.find(l => path === `/api/html-files/${l.id}`);
    if (file) return route.fulfill({ json: { ...file, userId: null, description: null, content: "" } });
    const lesson = LESSONS.find(l => path === `/api/lessons/by-file/${l.id}`);
    if (lesson) return route.fulfill({ json: { lessonId: `${lesson.id}-lesson`, version: 1, lesson: fusionFixture() } });
    if (path.startsWith("/api/design-assets/")) return route.fulfill({ status: 404, json: {} });
    return route.fulfill({ json: [] });
  });
}

/** The control is at least 44 px tall and the top-most element at its centre belongs to it (nothing covers it). */
async function expectTappable(locator: Locator) {
  await locator.scrollIntoViewIfNeeded();
  const box = (await locator.boundingBox())!;
  expect(box.height, "≥ 44 px tap target").toBeGreaterThanOrEqual(44);
  expect(await locator.evaluate(el => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!hit && (hit === el || el.contains(hit));
  }), "not covered").toBe(true);
}

async function finishQuizWithOneMistake(page: Page) {
  await page.getByRole("tab", { name: "Kvíz", exact: true }).click();
  const quiz = page.locator("[data-quiz-id]");
  await expect(quiz).toHaveCount(25);
  const bank = fusionFixture().experience!.quiz;
  const round = (await quiz.evaluateAll(els => els.map(el => el.getAttribute("data-quiz-id")!))).map(id => bank.find(q => q.id === id)!);
  const layouts = balancedLayouts(round);
  const correctAt = (n: number) => layouts.get(choiceSeed(round[n].question, round[n].options))!.indexOf(round[n].correctIndex);
  await quiz.first().locator("button.lesson-option").nth((correctAt(0) + 1) % round[0].options.length).click();
  for (let i = 1; i < 25; i++) await quiz.nth(i).locator("button.lesson-option").nth(correctAt(i)).click();
  await page.getByRole("button", { name: "Kvíz kiértékelése" }).click();
  return round[0];
}

test("guest quiz result: readable summary, next lesson, review mistakes and a login line — all tappable on 360×640", async ({ page }) => {
  await mock(page);
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("/preview/lesson-a");
  const wrong = await finishQuizWithOneMistake(page);

  const result = page.getByRole("region", { name: "Kvíz eredmény" });
  await expect(result).toContainText("24 / 25 pont");
  await expect(result).toContainText("24 jó · 1 rossz válasz");
  await expect(result.getByTestId("result-chapters")).toContainText("Az alap és a magasság együtt számít");
  await expect(result.getByRole("button", { name: "Eredmény letöltése" })).toHaveCount(0);
  await expect(result.getByRole("button", { name: "Részletek letöltése" })).toBeVisible();

  const next = result.getByRole("link", { name: /Következő lecke/ });
  const review = result.getByRole("button", { name: "Hibáim átnézése" });
  const login = result.getByRole("link", { name: /Lépj be, hogy a szülőd is lássa/ });
  for (const control of [next, review, login]) { await expect(control).toBeVisible(); await expectTappable(control); }
  await expect(login).toHaveAttribute("href", "/belepes");
  await expect(next).toHaveAttribute("href", "/preview/lesson-b");

  await review.click();
  const visible = page.locator("[data-quiz-id]:visible");
  await expect(visible).toHaveCount(1);
  await expect(visible).toHaveAttribute("data-quiz-id", wrong.id);
  await expect(visible).toContainText(`Helyes válasz: ${wrong.options[wrong.correctIndex]}`);
  await expect(visible).toBeInViewport();
  await page.getByRole("button", { name: "Minden kérdés mutatása" }).click();
  await expect(page.locator("[data-quiz-id]:visible")).toHaveCount(25);

  await result.getByRole("link", { name: /Következő lecke/ }).click();
  await expect(page).toHaveURL(/\/preview\/lesson-b$/);
  await expect(page.getByRole("tab", { name: "Tananyag", exact: true })).toBeVisible();
});

test("the last lesson of a grade + subject sends the learner back to the lesson list", async ({ page }) => {
  await mock(page);
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("/preview/lesson-b");
  await finishQuizWithOneMistake(page);
  const next = page.getByRole("region", { name: "Kvíz eredmény" }).getByRole("link", { name: /Következő lecke/ });
  await expect(next).toHaveAttribute("href", "/");
  await next.click();
  await expect(page).toHaveURL(/\/$/);
});

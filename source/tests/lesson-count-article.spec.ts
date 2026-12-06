import { expect, test, type Page } from "@playwright/test";
import { fusionFixture } from "../shared/fixtures/lesson-fusion";

/**
 * Mobil: a lecke Feladatok és Kvíz fülének fejléce helyes névelővel és raggal írja a bank méretét
 * (docs/specs/2026-12-06-mobil-szam-nevelo.md; élő lelet K3: „15 feladat a 58-ből”, „25 kérdés a 98-ből”).
 */
test.use({ serviceWorkers: "block", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

function lesson() {
  const l = fusionFixture();
  const e = l.experience!;
  // 13 feladat → „a 13-ból”, 50 kérdés → „az 50-ből” (a régi fix szöveg „a 13-ből” / „a 50-ből” volt).
  e.tasks = e.tasks.slice(0, 13);
  e.quiz = e.quiz.slice(0, 50);
  return l;
}

async function mock(page: Page) {
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/user") return route.fulfill({ json: null });
    if (path === "/api/csrf-token") return route.fulfill({ json: { csrfToken: "test" } });
    if (path === "/api/html-files/count-fixture") return route.fulfill({ json: { id: "count-fixture", title: "Lecke", contentType: "lesson", classroom: 5 } });
    if (path === "/api/lessons/by-file/count-fixture") return route.fulfill({ json: { lessonId: "lesson-count", version: 1, lesson: lesson() } });
    if (path.startsWith("/api/design-assets/")) return route.fulfill({ status: 404, json: {} });
    return route.fulfill({ json: [] });
  });
}

test("Feladatok és Kvíz fejléce: helyes névelő és rag a bank mérete előtt", async ({ page }) => {
  await mock(page);
  await page.goto("/preview/count-fixture");
  await page.getByRole("tab", { name: "Feladatok", exact: true }).tap();
  const tasksHead = page.locator(".fusion-panel:not([hidden]) .fusion-round-head p").first();
  await expect(tasksHead).toContainText("feladat a 13-ból");
  await page.getByRole("tab", { name: "Kvíz", exact: true }).tap();
  const quizHead = page.locator(".fusion-panel:not([hidden]) .fusion-round-head p").first();
  await expect(quizHead).toContainText("kérdés az 50-ből");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});

import { expect, test, type Page } from "@playwright/test";
import { standardFusionFixture } from "../shared/fixtures/lesson-fusion";

/**
 * Mobil: a lecke Feladatok és Kvíz fülének fejléce helyes névelővel és raggal írja a bank méretét
 * (docs/specs/2026-12-06-mobil-szam-nevelo.md; élő lelet K3: „15 feladat a 58-ből”, „25 kérdés a 98-ből”).
 */
test.use({ serviceWorkers: "block", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

// The standard 7.4 bank: 59 tasks → „az 59-ből”, 98 quiz → „a 98-ból” (the old fixed text said „a 59-ből” / „a 98-ből”).
const lesson = () => standardFusionFixture();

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
  await expect(tasksHead).toContainText("feladat az 59-ből");
  await page.getByRole("tab", { name: "Kvíz", exact: true }).tap();
  const quizHead = page.locator(".fusion-panel:not([hidden]) .fusion-round-head p").first();
  await expect(quizHead).toContainText("kérdés a 98-ból");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});

import { expect, test } from "@playwright/test";

// MOBIL-P3-APROSAGOK R2 (docs/specs/2026-12-09-mobil-p3-aprosagok.md): iOS Safari zooms into a focused input whose font is
// below 16 px and the page stays zoomed. The live walkthrough (2026-12-08) measured the home search at 12 px on 360 and 390.
test.use({ serviceWorkers: "block" });

const base = { userId: null, content: "", description: "", curriculum: null };
const FILES = [
  { ...base, id: "p3-a", title: "Kivonás 10-es átlépéssel", classroom: 3, contentType: "html", createdAt: "2026-12-01T10:00:00Z" },
  { ...base, id: "p3-b", title: "Mesék és mondák", classroom: 5, contentType: "html", createdAt: "2026-12-02T10:00:00Z" },
];

for (const [width, height] of [[390, 844], [360, 640]]) {
  test(`R2: the home search input is at least 16 px on a ${width}x${height} phone`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.route("**/api/**", (route) => route.fulfill({ json: {} }));
    await page.route("**/api/auth/user", (route) => route.fulfill({ json: null }));
    await page.route("**/api/html-files", (route) => route.fulfill({ json: FILES }));
    await page.goto("/");
    const search = page.getByTestId("input-search");
    await expect(search).toBeVisible();
    const fontSize = await search.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(fontSize, "search font-size (px)").toBeGreaterThanOrEqual(16);
    // The larger text must not push the page sideways.
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  });
}

test("R2: the desktop home search keeps its dense (below 16 px) text", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.route("**/api/**", (route) => route.fulfill({ json: {} }));
  await page.route("**/api/auth/user", (route) => route.fulfill({ json: null }));
  await page.route("**/api/html-files", (route) => route.fulfill({ json: FILES }));
  await page.goto("/");
  const search = page.getByTestId("input-search");
  await expect(search).toBeVisible();
  // Unchanged desktop layout: the shared Input's md:text-sm gives 14 px here (measured on main).
  expect(await search.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeLessThan(16);
});

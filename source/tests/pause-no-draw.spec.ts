import { expect, test, type Page } from "@playwright/test";

/*
 * G-7 (kanban #74, D-10 (a)): a nyitott szünet menü alatt a játékok 3D-háttere nem rajzol — az utolsó képkocka álló,
 * elmosott képként marad; Folytatás után a rajzolás folytatódik. A mérés a WebGL-rajzhívások számlálója (a lapba injektálva).
 */
test.use({ serviceWorkers: "block", viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("websuli.classroomGrade", "4");
    const w = window as unknown as { __glDraws: number };
    w.__glDraws = 0;
    for (const proto of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype] as unknown as Record<string, unknown>[]) {
      for (const name of ["drawArrays", "drawElements", "drawArraysInstanced", "drawElementsInstanced"]) {
        const orig = proto[name] as ((...a: unknown[]) => unknown) | undefined;
        if (typeof orig !== "function") continue;
        proto[name] = function (this: unknown, ...a: unknown[]) {
          w.__glDraws += 1;
          return orig.apply(this, a);
        };
      }
    }
  });
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    let data: unknown = [];
    if (p === "/api/auth/user") data = null;
    if (p.includes("quiz-bank") || p.includes("material-quizzes")) data = { items: [], materials: [] };
    if (p.includes("sync-eligibility")) data = { eligible: false };
    if (p.includes("leaderboard") || p.includes("/api/games/score")) data = { ok: true };
    await route.fulfill({ json: data });
  });
});

const draws = (page: Page) => page.evaluate(() => (window as unknown as { __glDraws: number }).__glDraws);

/** A rajzhívások száma `ms` alatt, a lapon belül mérve. */
const drawsDuring = (page: Page, ms: number) =>
  page.evaluate(
    (wait) =>
      new Promise<number>((resolve) => {
        const w = window as unknown as { __glDraws: number };
        const start = w.__glDraws;
        window.setTimeout(() => resolve(w.__glDraws - start), wait);
      }),
    ms,
  );

const GAMES: { name: string; path: string; start: (page: Page) => Promise<void> }[] = [
  { name: "Szökőár", path: "/games/tsunami-english?seed=29&difficulty=easy", start: (page) => page.getByTestId("button-tsunami-start").tap() },
  { name: "Brain Rot", path: "/games/brain-rot-steal?seed=7", start: (page) => page.getByRole("button", { name: /vadászat indítása/i }).tap() },
  { name: "Szólétra", path: "/games/word-ladder-hu-en", start: (page) => page.getByTestId("wl-start").tap() },
];

for (const g of GAMES) {
  test(`${g.name}: a szünet menü alatt a 3D-háttér nem rajzol, a kép elmosott; Folytatás után újra rajzol (G-7)`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto(g.path);
    await g.start(page);
    await expect(page.getByTestId("game-pause")).toBeVisible({ timeout: 20_000 });
    // A 3D-jelenet már rajzol (különben a mérés értelmetlen — fej nélküli WebGL nélkül a teszt itt bukik, nem csendben zöld).
    await expect.poll(() => draws(page), { timeout: 20_000 }).toBeGreaterThan(0);
    await page.getByTestId("game-pause").tap();
    await expect(page.getByTestId("game-pause-menu")).toBeVisible();
    // A menü megnyitása utáni első képkocka(ák) még lefuthatnak; utána csend.
    await page.waitForTimeout(300);
    expect(await drawsDuring(page, 1_000), "szünetben 1 s alatt 0 WebGL-rajzhívás").toBe(0);
    const blurred = await page.evaluate(() =>
      Array.from(document.querySelectorAll("canvas"))
        .filter((c) => c.getBoundingClientRect().width > 100)
        .some((c) => /blur\(/.test(getComputedStyle(c).filter)),
    );
    expect(blurred, "szünetben a játéktér vászna elmosott").toBe(true);
    await page.getByTestId("game-resume").tap();
    await expect(page.getByTestId("game-pause-menu")).toHaveCount(0);
    await expect.poll(() => drawsDuring(page, 500), { timeout: 10_000 }).toBeGreaterThan(0);
  });
}

import { expect, test, type Page } from "@playwright/test";

/**
 * Spec docs/specs/2026-12-01-tgm-s6c2c-folyamat-idovonal.md (TGM S6c-2c, V21c / V22) — a folyamat és az idővonal új megjelenése
 * VALÓS renderben a `?flow=1` (szokásos) és `=max` (5 és 8 hosszú lépés, 12 esemény) mérőleckén, `&variety=1` jelöléssel.
 * Nézetenként: nincs oldalgörgetés, az ábra a blokkján belül, szöveg nincs levágva, lépés / esemény nem fedi egymást;
 * jelölés nélkül a régi megjelenítő (nincs `data-style="v2"`). Képernyőképek: test-results/variety-flow/.
 */
test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => { await page.route("**/api/design-assets/**", (route) => route.fulfill({ status: 404, json: { message: "teszt" } })); });

const VIEWPORTS = [
  { name: "allo-360", width: 360, height: 640 },
  { name: "allo-390", width: 390, height: 844 },
  { name: "fekvo-844", width: 844, height: 390 },
  { name: "asztali-1280", width: 1280, height: 800 },
] as const;
const SHOTS = "test-results/variety-flow";

async function open(page: Page, viewport: { width: number; height: number }, variant: "1" | "max", marked = true) {
  await page.setViewportSize(viewport);
  await page.goto(`/__lesson-runtime-probe?flow=${variant}&classroom=6${marked ? "&variety=1" : ""}`);
  await page.locator('figure[data-anim="timeline"]').last().waitFor({ state: "visible", timeout: 30_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(250);
}

async function measure(page: Page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const problems: string[] = [];
    const cut = (s: string | null) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
    const overlap = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
    const figures = [...document.querySelectorAll<HTMLElement>('figure[data-style="v2"]')];
    for (const fig of figures) {
      const kind = fig.dataset.anim;
      const box = fig.getBoundingClientRect();
      const parent = fig.closest<HTMLElement>('[data-block="animate"]')!.getBoundingClientRect();
      if (box.left < -0.5 || box.right > window.innerWidth + 0.5) problems.push(`${kind}: az ábra kilóg a nézetből`);
      if (box.left < parent.left - 0.5 || box.right > parent.right + 0.5) problems.push(`${kind}: az ábra kilóg a blokkjából`);
      for (const el of fig.querySelectorAll<HTMLElement>("span, li, figcaption")) {
        if (!el.textContent?.trim() || el.children.length) continue;
        if (getComputedStyle(el).display === "inline") continue;
        if (el.scrollWidth > el.clientWidth + 1) problems.push(`${kind}: vízszintesen levágott szöveg — „${cut(el.textContent)}”`);
        const r = el.getBoundingClientRect();
        if (r.left < box.left - 0.5 || r.right > box.right + 0.5 || r.bottom > box.bottom + 0.5) problems.push(`${kind}: a szöveg kilóg az ábrából — „${cut(el.textContent)}”`);
      }
      const items = [...fig.querySelectorAll(".vv-step, .vv-event")];
      for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
        if (overlap(items[i].getBoundingClientRect(), items[j].getBoundingClientRect())) problems.push(`${kind}: átfedés — „${cut(items[i].textContent)}” × „${cut(items[j].textContent)}”`);
      }
    }
    return { pageOverflow: doc.scrollWidth - doc.clientWidth, kinds: figures.map((f) => f.dataset.anim),
      items: figures.map((f) => f.querySelectorAll(".vv-step, .vv-event").length), problems: [...new Set(problems)] };
  });
}

for (const viewport of VIEWPORTS) {
  for (const variant of ["1", "max"] as const) {
    test(`folyamat és idővonal, jelölt lecke (${variant === "max" ? "legnagyobb tartalom" : "szokásos"}) — ${viewport.name}: nincs kilógás, levágás, átfedés, oldalgörgetés`, async ({ page }) => {
      await open(page, viewport, variant);
      const report = await measure(page);
      expect(report.kinds).toEqual(variant === "max" ? ["process", "process", "timeline"] : ["process", "timeline"]);
      expect(report.items, "minden lépés és esemény megjelenik").toEqual(variant === "max" ? [5, 8, 12] : [4, 4]);
      expect(report.pageOverflow, "az oldal nem görög vízszintesen").toBeLessThanOrEqual(0);
      expect(report.problems).toEqual([]);
      const figs = page.locator('figure[data-style="v2"]');
      for (let i = 0; i < await figs.count(); i++) await figs.nth(i).screenshot({ path: `${SHOTS}/${viewport.name}-${variant}-${i}.png` });
    });
  }
}

test("jelöletlen leckén a régi megjelenítő (nincs data-style=v2)", async ({ page }) => {
  await open(page, VIEWPORTS[0], "1", false);
  await expect(page.locator('figure[data-anim="process"]')).toHaveCount(1);
  await expect(page.locator('figure[data-style="v2"]')).toHaveCount(0);
});

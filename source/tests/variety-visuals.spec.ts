import { expect, test, type Page } from "@playwright/test";

/**
 * Spec docs/specs/2026-11-29-tgm-s6c2a-sav-abrak.md (TGM S6c-2a, V21b) — a négy leíratlan ábrafajta (tört, térkép, szóépítés,
 * mondatrészek) sávszínű megjelenítője VALÓS renderben a `?kinds=1` (szokásos) és `=max` (17/4, 8 egy helyre zsúfolt pont,
 * hosszú szórészek, 8 mondatrész) mérőleckén. Nézetenként: nincs oldalgörgetés, az ábra a blokkján belül, szöveg nincs levágva,
 * a térképjelölők és a mondatrészek nem fedik egymást. Képernyőképek: test-results/variety-visuals/.
 */
test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => { await page.route("**/api/design-assets/**", (route) => route.fulfill({ status: 404, json: { message: "teszt" } })); });

const VIEWPORTS = [
  { name: "allo-360", width: 360, height: 640 },
  { name: "allo-390", width: 390, height: 844 },
  { name: "fekvo-844", width: 844, height: 390 },
  { name: "asztali-1280", width: 1280, height: 800 },
] as const;
const KINDS = ["fraction", "map", "wordBuilder", "sentenceParts"];
const SHOTS = "test-results/variety-visuals";

async function open(page: Page, viewport: { width: number; height: number }, variant: "1" | "max") {
  await page.setViewportSize(viewport);
  await page.goto(`/__lesson-runtime-probe?kinds=${variant}&classroom=6`);
  await page.locator('figure[data-anim="sentenceParts"]').last().waitFor({ state: "visible", timeout: 30_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(250);
}

async function measure(page: Page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const problems: string[] = [];
    const cut = (s: string | null) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
    const overlap = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
    const figures = [...document.querySelectorAll<HTMLElement>("figure.vv-figure")];
    for (const fig of figures) {
      const kind = fig.dataset.anim;
      const box = fig.getBoundingClientRect();
      const parent = fig.closest<HTMLElement>('[data-block="animate"]')!.getBoundingClientRect();
      if (box.left < -0.5 || box.right > window.innerWidth + 0.5) problems.push(`${kind}: az ábra kilóg a nézetből`);
      if (box.left < parent.left - 0.5 || box.right > parent.right + 0.5) problems.push(`${kind}: az ábra kilóg a blokkjából`);
      if (box.height < 40) problems.push(`${kind}: üres ábra`);
      for (const el of fig.querySelectorAll<HTMLElement>("span, li, figcaption")) {
        if (!el.textContent?.trim() || el.children.length) continue;
        const style = getComputedStyle(el);
        if (style.display === "inline") continue;
        if (el.scrollWidth > el.clientWidth + 1) problems.push(`${kind}: vízszintesen levágott szöveg — „${cut(el.textContent)}”`);
        const r = el.getBoundingClientRect();
        if (r.left < box.left - 0.5 || r.right > box.right + 0.5) problems.push(`${kind}: a szöveg kilóg az ábrából — „${cut(el.textContent)}”`);
      }
      const groups: Element[][] = [[...fig.querySelectorAll(".vv-marker")], [...fig.querySelectorAll(".vv-part")], [...fig.querySelectorAll(".vv-chip")], [...fig.querySelectorAll(".vv-legend > li")]];
      for (const group of groups) for (let i = 0; i < group.length; i++) for (let j = i + 1; j < group.length; j++) {
        if (overlap(group[i].getBoundingClientRect(), group[j].getBoundingClientRect())) problems.push(`${kind}: átfedés — „${cut(group[i].textContent)}” × „${cut(group[j].textContent)}”`);
      }
      for (const m of fig.querySelectorAll<HTMLElement>(".vv-marker")) {
        const r = m.getBoundingClientRect();
        const area = m.parentElement!.getBoundingClientRect();
        if (r.left < area.left - 0.5 || r.right > area.right + 0.5 || r.top < area.top - 0.5 || r.bottom > area.bottom + 0.5) problems.push(`${kind}: jelölő a térképen kívül — ${cut(m.textContent)}`);
      }
    }
    return { pageOverflow: doc.scrollWidth - doc.clientWidth, kinds: figures.map((f) => f.dataset.anim), problems: [...new Set(problems)] };
  });
}

for (const viewport of VIEWPORTS) {
  for (const variant of ["1", "max"] as const) {
    test(`sávszínű ábrák (${variant === "max" ? "legnagyobb tartalom" : "szokásos"}) — ${viewport.name}: nincs kilógás, levágás, átfedés, oldalgörgetés`, async ({ page }) => {
      await open(page, viewport, variant);
      const report = await measure(page);
      expect(report.kinds).toEqual(KINDS);
      expect(report.pageOverflow, "az oldal nem görög vízszintesen").toBeLessThanOrEqual(0);
      expect(report.problems).toEqual([]);
      if (variant === "max") await expect(page.locator('figure[data-anim="fraction"]')).toContainText("4");
      for (const kind of KINDS) await page.locator(`figure[data-anim="${kind}"]`).screenshot({ path: `${SHOTS}/${viewport.name}-${variant}-${kind}.png` });
    });
  }
}

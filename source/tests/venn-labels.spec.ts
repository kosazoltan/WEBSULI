import { expect, test } from "@playwright/test";

import { BAR_LONG_FIXTURES, VENN_LONG_FIXTURES } from "../shared/fixtures/venn-labels";
import { measureFigureLabels } from "./helpers/figure-label-geometry";

/**
 * HALMAZ-ABRA-FELIRAT-ATFEDES (docs/specs/2026-12-07-halmaz-abra-felirat.md) — the worst published set (Venn) figures and bar
 * charts of the live audit, in a REAL render (`?venn-long=1`), on a 360 px phone and a 1366 px desktop. Measured per glyph run (getExtentOfChar):
 * no two labels overlap, none leaves the figure, the smallest letter is ≥ 11 px, contrast ≥ 3:1, set names stay outside the
 * circles, no horizontal scroll. Old renderer (measured): the two set names ran into each other and out of the frame, bar labels
 * ran into the neighbouring ones, and three of the eleven figures were not drawn at all.
 */
for (const width of [320, 360, 1366] as const) {
  test(`halmazábrák és oszlopdiagramok hosszú feliratokkal: nincs átfedés, kilógás, apró betű (${width} px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/__lesson-runtime-probe?venn-long=1");
    await page.waitForSelector('[data-testid="lesson-section-0"]');
    await page.evaluate(() => document.fonts.ready);
    const reports = await page.evaluate(measureFigureLabels, { minPx: 11, minContrast: 3 });
    const ids = [...VENN_LONG_FIXTURES.map((f) => f.id), ...BAR_LONG_FIXTURES.map((f) => f.id)];
    expect(reports.map((r) => r.kind), "minden ábra kirajzolódik").toEqual([...VENN_LONG_FIXTURES.map(() => "venn"), ...BAR_LONG_FIXTURES.map(() => "barChart")]);
    for (const [i, r] of reports.entries()) {
      const id = ids[i];
      if (r.kind === "venn") expect(r.minPx, id).toBeGreaterThanOrEqual(width === 320 ? 12 : 14);
      expect(r.overlaps, `${id}: egymásra csúszó felirat`).toEqual([]);
      expect(r.clipped, `${id}: kilógó felirat`).toEqual([]);
      expect(r.small, `${id}: 11 px alatti betű`).toEqual([]);
      expect(r.lowContrast, `${id}: gyenge kontraszt`).toEqual([]);
    }
    // Set names outside every circle (screen geometry of the rendered circles and glyph boxes).
    const inCircle = await page.evaluate(() => [...document.querySelectorAll<SVGTextElement>('figure[data-anim="venn"] text[data-venn-role="set"]')].flatMap((t) => {
      const svg = t.ownerSVGElement!;
      const box = t.getBoundingClientRect();
      return [...svg.querySelectorAll("circle")].filter((c) => {
        const m = c.getScreenCTM()!;
        const p = new DOMPoint(c.cx.baseVal.value, c.cy.baseVal.value).matrixTransform(m), rr = c.r.baseVal.value * m.a;
        const nx = Math.max(box.left, Math.min(p.x, box.right)), ny = Math.max(box.top + box.height * 0.15, Math.min(p.y, box.bottom - box.height * 0.15));
        return Math.hypot(nx - p.x, ny - p.y) < rr - 1;
      }).map(() => t.textContent ?? "");
    }));
    expect(inCircle, "halmaznév a körben").toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "vízszintes görgetősáv").toBe(true);
    await page.screenshot({ path: `test-results/abrak/venn-long-${width}.png`, fullPage: true });
  });
}

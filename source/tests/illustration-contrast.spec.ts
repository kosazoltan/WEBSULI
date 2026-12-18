import { expect, test } from "@playwright/test";
import { measureFigureLabels } from "./helpers/figure-label-geometry";

/**
 * ILLUSZTRACIO-KONTRASZT-REJTES (docs/specs/2026-12-07-illusztracio-kontraszt.md): two affected published lessons' illustrations
 * (`?illustration-contrast=1`, verbatim stored SVGs from shared/fixtures/illustration-contrast.ts) in the real lesson runtime on a
 * phone. Before the fix the renderer hid both figures (white labels at 3.36–4.34:1 on the palette's brick / water / plant
 * fills); now they must render and every label must reach 4.5:1 against the fill really painted under it — in light and dark mode.
 */

const EXPECTED_FIGURES = 2;

for (const mode of ["light", "dark"] as const) {
  test(`hidden illustrations render with readable labels (360 px, ${mode})`, async ({ page }) => {
    const warnings: string[] = [];
    page.on("console", (m) => { if (m.type() === "warning" && m.text().includes("[illustration]")) warnings.push(m.text()); });
    await page.emulateMedia({ colorScheme: mode, reducedMotion: "reduce" });
    await page.setViewportSize({ width: 360, height: 900 });
    await page.goto("/__lesson-runtime-probe?illustration-contrast=1");
    // Both illustration blocks are on the page (their "Illusztráció" label renders even when the figure itself is hidden).
    await expect(page.getByText("Illusztráció", { exact: true })).toHaveCount(EXPECTED_FIGURES);
    await expect(page.locator('figure[data-anim="illustration"] svg')).toHaveCount(EXPECTED_FIGURES);
    const report = await page.evaluate(() => {
      const parse = (c: string) => (c.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
      const lum = ([r, g, b]: number[]) => [r, g, b].map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }).reduce((acc, v, i) => acc + v * [0.2126, 0.7152, 0.0722][i], 0);
      const ratio = (a: number[], b: number[]) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
      return [...document.querySelectorAll<SVGSVGElement>('figure[data-anim="illustration"] svg')].map((svg) => {
        const box = svg.getBoundingClientRect();
        const labels = [...svg.querySelectorAll("text")].map((t) => {
          const r = t.getBoundingClientRect();
          const x = r.left + r.width / 2, y = r.top + r.height / 2;
          // The filled shape really painted under the label's centre (the figure paper at the latest).
          const under = document.elementsFromPoint(x, y).find((el) => el instanceof SVGGeometryElement && svg.contains(el) && getComputedStyle(el).fill.startsWith("rgb"));
          const fill = parse(getComputedStyle(t).fill);
          const bg = under ? parse(getComputedStyle(under).fill) : [248, 250, 252];
          return { text: (t.textContent ?? "").trim(), ratio: ratio(fill, bg), visible: r.width > 0 && r.height > 0 };
        });
        return { width: box.width, labels };
      });
    });
    expect(report).toHaveLength(EXPECTED_FIGURES);
    for (const fig of report) {
      expect(fig.width, "the figure is laid out").toBeGreaterThan(200);
      expect(fig.labels.length).toBeGreaterThan(0);
      for (const l of fig.labels) {
        expect(l.visible, `${l.text}: visible`).toBe(true);
        expect(l.ratio, `${l.text}: contrast`).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(warnings, "no illustration was hidden").toEqual([]);
    await page.screenshot({ path: `test-results/illustration-contrast/probe-360-${mode}.png`, fullPage: true });
  });
}

test("contrast follows each painted digit, including a light digit in a dark row", async ({ page }) => {
  await page.setContent(`<section data-testid="lesson-section-0"><figure><svg width="300" height="120">
    <rect width="300" height="120" fill="white"/>
    <text y="40" fill="#aaa"><tspan x="30" fill="black">4</tspan><tspan x="90" fill="black">2</tspan></text>
    <text y="80" fill="black">6<tspan x="90" fill="#aaa">7</tspan>8</text>
  </svg></figure></section>`);
  const [report] = await page.evaluate(measureFigureLabels, { minPx: 11, minContrast: 4.5 });
  expect(report.svgTexts).toBe(2);
  expect(report.lowContrast).toEqual([expect.stringMatching(/^7 \(/)]);
});

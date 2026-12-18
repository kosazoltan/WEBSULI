import { test } from "node:test";
import assert from "node:assert/strict";
import * as svgContrast from "../shared/svg-contrast";
import { contrastRatio, measureIllustrationText, MIN_TEXT_CONTRAST } from "../shared/svg-contrast";
import { sanitizeIllustration } from "../shared/illustration-svg";
import { ILLUSTRATION_CONTRAST_FIXTURES } from "../shared/fixtures/illustration-contrast";

/**
 * ILLUSZTRACIO-KONTRASZT-REJTES (docs/specs/2026-12-07-illusztracio-kontraszt.md). Owner decision (2026-12-07): "fix the colours
 * up to 4.5:1, keep the figure". The live audit found 15 published illustrations hidden because the strict post-check rejected
 * white labels on mid-tone palette fills (4.34–4.40:1). The renderer (display mode) shifts such a label's OKLCH lightness until it
 * reaches 4.5:1 against what is really painted under it; the production rule (default mode) stays strict.
 */

/** The two extremes the runtime paints a figure card with (svg-contrast.test.ts): dark "arena" and a light surface. */
const DARK = { background: "#2d3f5f", ink: "#f0f9ff" };
const LIGHT = { background: "#ffffff", ink: "#172c45" };

const minRatio = (svg: string) => Math.min(...[DARK, LIGHT].flatMap((s) => measureIllustrationText(svg, s).map((t) => t.ratio)));

/** Deterministic PRNG (mulberry32) — the property tests are reproducible. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hexOf = (r: () => number) => `#${[0, 1, 2].map(() => Math.floor(r() * 256).toString(16).padStart(2, "0")).join("")}`;
type ColourApi = {
  adjustLightnessForContrast: (color: string, background: string, min?: number) => string | null;
  toOklch: (color: string) => { l: number; c: number; h: number };
};
/** The display-only colour adjustment API (asserted, so a missing export fails as an assertion, not as a load error). */
function colourApi(): ColourApi {
  const api = svgContrast as unknown as Partial<ColourApi>;
  assert.equal(typeof api.adjustLightnessForContrast, "function", "svg-contrast exports adjustLightnessForContrast");
  assert.equal(typeof api.toOklch, "function", "svg-contrast exports toOklch");
  return api as ColourApi;
}
const hueGap = (a: number, b: number) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

test("the 15 live cases: production mode still rejects them (the strict rule is unchanged)", () => {
  assert.equal(ILLUSTRATION_CONTRAST_FIXTURES.length, 15);
  for (const fx of ILLUSTRATION_CONTRAST_FIXTURES) {
    const strict = sanitizeIllustration(fx.svg);
    assert.equal(strict.ok, false, `${fx.id}: the production gate must stay strict`);
    if (!strict.ok) assert.match(strict.problems.join(" "), /olvashatatlan felirat/, fx.id);
  }
});

test("the 15 live cases: display mode shows them, every label >= 4.5:1 on both theme surfaces", () => {
  for (const fx of ILLUSTRATION_CONTRAST_FIXTURES) {
    const shown = sanitizeIllustration(fx.svg, { display: true });
    assert.ok(shown.ok, `${fx.id}: hidden today, must be visible (${shown.ok ? "" : shown.problems.join("; ")})`);
    if (!shown.ok) continue;
    assert.ok(minRatio(shown.svg) >= MIN_TEXT_CONTRAST, `${fx.id}: lowest label contrast ${minRatio(shown.svg).toFixed(2)}`);
    // Only the failing labels change: every label text survives, in the same order.
    assert.deepEqual(shown.labels, sanitizeIllustrationLabels(fx.svg), fx.id);
  }
});

test("review #911: display rescue uses the original blues and reds after both strict passes", () => {
  const bg = "#b5651d";
  const colors = ["#3b82c4", "#ef4444"];
  const svg = `<svg viewBox="0 0 400 180"><rect width="400" height="180" fill="${bg}"/>` +
    colors.map((fill, i) => `<text x="${40 + i * 200}" y="90" font-size="24" fill="${fill}">${i ? "Piros" : "Kék"}</text>`).join("") + "</svg>";
  assert.equal(sanitizeIllustration(svg).ok, false);
  const shown = sanitizeIllustration(svg, { display: true });
  assert.ok(shown.ok);
  const inks = measureIllustrationText(shown.svg, LIGHT).map(t => t.color);
  assert.notEqual(inks[0], inks[1]);
  assert.deepEqual(inks, colors.map(color => colourApi().adjustLightnessForContrast(color, bg)));
  assert.ok(minRatio(shown.svg) >= MIN_TEXT_CONTRAST);
  const again = sanitizeIllustration(shown.svg, { display: true });
  assert.ok(again.ok);
  assert.equal(again.svg, shown.svg);
});

const sanitizeIllustrationLabels = (svg: string) => [...svg.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)].map((m) => m[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim()).filter(Boolean);

test("display mode keeps today's behaviour for a non-contrast rejection (unsupported label position)", () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 220"><text x="20" y="40" font-size="20"><tspan dy="10%">Százalék</tspan></text></svg>';
  assert.equal(sanitizeIllustration(svg).ok, false);
  assert.equal(sanitizeIllustration(svg, { display: true }).ok, false, "display mode rescues contrast only");
});

test("300 generated colour pairs: >= 4.5:1, hue kept, an already readable colour unchanged", () => {
  const { adjustLightnessForContrast, toOklch } = colourApi();
  const r = rng(20261207);
  let adjusted = 0, colourful = 0, keptHue = 0;
  for (let i = 0; i < 300; i++) {
    const color = hexOf(r), bg = hexOf(r);
    const out = adjustLightnessForContrast(color, bg);
    assert.ok(out, `${color} on ${bg}: an opaque background always admits a 4.5:1 colour`);
    if (!out) continue;
    assert.ok(contrastRatio(out, bg) >= MIN_TEXT_CONTRAST, `${color} on ${bg} -> ${out}: ${contrastRatio(out, bg).toFixed(3)}`);
    if (contrastRatio(color, bg) >= MIN_TEXT_CONTRAST) { assert.equal(out, color, `${color} on ${bg}: already readable, unchanged`); continue; }
    adjusted++;
    const a = toOklch(color), b = toOklch(out);
    if (a.c >= 0.04) colourful++;
    if (a.c >= 0.04 && b.c >= 0.04) { assert.ok(hueGap(a.h, b.h) <= 6, `${color} -> ${out}: hue ${a.h.toFixed(1)} -> ${b.h.toFixed(1)}`); keptHue++; }
  }
  assert.ok(adjusted >= 100, `the sample exercises the adjustment (${adjusted} adjusted)`);
  // The hue is really kept, not dropped to grey: most colourful labels stay colourful (only the darkest steps lose chroma).
  assert.ok(keptHue >= colourful / 3, `colourful labels that keep a visible hue: ${keptHue}/${colourful}`);
});

test("the live palette: white on brick / water / plant gets a readable colour, a coloured label keeps its hue", () => {
  const { adjustLightnessForContrast, toOklch } = colourApi();
  for (const bg of ["#b5651d", "#3b82c4", "#4f9d4a"]) {
    const out = adjustLightnessForContrast("#ffffff", bg);
    assert.ok(out && contrastRatio(out, bg) >= MIN_TEXT_CONTRAST, `white on ${bg} -> ${out}`);
  }
  const blue = adjustLightnessForContrast("#3b82c4", "#b5651d");
  assert.ok(blue && contrastRatio(blue, "#b5651d") >= MIN_TEXT_CONTRAST, `blue on brick -> ${blue}`);
  assert.ok(blue && hueGap(toOklch(blue).h, toOklch("#3b82c4").h) <= 6, `blue stays blue -> ${blue}`);
});

test("300 generated illustrations: display mode shows every one >= 4.5:1; output identical where production accepts", () => {
  const r = rng(7122026);
  let rescued = 0, identical = 0;
  for (let i = 0; i < 300; i++) {
    const fill = hexOf(r), ink = hexOf(r), faded = r() < 0.2;
    const label = `<text x="40" y="80" font-size="${16 + Math.floor(r() * 30)}" fill="${ink}">Felirat ${i}</text>`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 220"><rect x="10" y="10" width="380" height="200" fill="${fill}"/>${faded ? `<g opacity="0.5">${label}</g>` : label}</svg>`;
    const strict = sanitizeIllustration(svg);
    const shown = sanitizeIllustration(svg, { display: true });
    assert.ok(shown.ok, `${fill}/${ink}: ${shown.ok ? "" : shown.problems.join("; ")}`);
    if (!shown.ok) continue;
    assert.ok(minRatio(shown.svg) >= MIN_TEXT_CONTRAST, `${fill}/${ink}: ${minRatio(shown.svg).toFixed(3)}`);
    if (strict.ok) { assert.equal(shown.svg, strict.svg, `${fill}/${ink}: accepted figures are unchanged`); identical++; } else rescued++;
  }
  assert.ok(rescued >= 5 && identical >= 100, `both branches exercised (rescued ${rescued}, identical ${identical})`);
});

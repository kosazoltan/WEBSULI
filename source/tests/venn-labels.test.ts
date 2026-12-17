import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { BarChartAnim, VennAnim } from "../client/src/lesson-runtime/blocks/explanatory-visuals";
import { BAR_LONG_FIXTURES, VENN_LONG_FIXTURES } from "../shared/fixtures/venn-labels";
import { figureLabelAuditStatus, type FigureLabelReport } from "./helpers/figure-label-geometry";

// `jsx: "preserve"` in tsconfig.json (Vite transforms): .tsx components need the global `React` in node tests.
(globalThis as { React?: typeof React }).React = React;

/**
 * HALMAZ-ABRA-FELIRAT-ATFEDES (docs/specs/2026-12-07-halmaz-abra-felirat.md) — the set (Venn) figure's rendered markup, measured
 * INDEPENDENTLY of the layout code: every SVG text line gets a box from its own x / y / font-size / anchor with a uniform,
 * conservative advance of 0.62 em per character (ascent 0.8 em, descent 0.25 em). On the worst published cases of the live
 * audit, and on wrapped text region values:
 * - E1 every figure renders (a long set name must not make the figure disappear);
 * - E2 no two text lines overlap; E3 every line stays inside the view box (2 units margin);
 * - E4 set names lie outside every circle; E5 every region value lies in its own region (inside its circles, outside the rest);
 * - E6 font size ≥ 14 units (≈ 11.4 px at the 294 px figure width of a 360 px phone);
 * - E7 a region value that cannot fit its region is listed under the figure, with the same marker in the region.
 */

const EM = 0.62, ASC = 0.8, DESC = 0.25, MARGIN = 2;
type Line = { text: string; l: number; r: number; t: number; b: number; textIdx: number; role: string | null; region: string | null; size: number };
type Circle = { x: number; y: number; r: number };

const attr = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1] ?? null;
const unescape = (s: string) => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#x27;/g, "'");

function parse(markup: string) {
  const viewBox = attr(markup.match(/<svg[^>]*>/)![0], "viewBox")!.split(/\s+/).map(Number);
  const circles: Circle[] = [...markup.matchAll(/<circle[^>]*>/g)].map((m) => ({ x: Number(attr(m[0], "cx")), y: Number(attr(m[0], "cy")), r: Number(attr(m[0], "r")) }));
  const lines: Line[] = [];
  [...markup.matchAll(/<text([^>]*)>([\s\S]*?)<\/text>/g)].forEach((m, textIdx) => {
    const tag = `<text${m[1]}>`;
    const size = Number(attr(tag, "font-size"));
    const anchor = attr(tag, "text-anchor") ?? "start";
    const role = attr(tag, "data-venn-role"), region = attr(tag, "data-venn-region");
    const spans = [...m[2].matchAll(/<tspan([^>]*)>([\s\S]*?)<\/tspan>/g)];
    const parts = spans.length
      ? spans.map((s) => ({ x: Number(attr(`<t${s[1]}>`, "x") ?? attr(tag, "x")), y: Number(attr(`<t${s[1]}>`, "y") ?? attr(tag, "y")), text: unescape(s[2]) }))
      : [{ x: Number(attr(tag, "x")), y: Number(attr(tag, "y")), text: unescape(m[2]) }];
    for (const p of parts) {
      const w = [...p.text].length * EM * size;
      const l = anchor === "middle" ? p.x - w / 2 : anchor === "end" ? p.x - w : p.x;
      lines.push({ text: p.text, l, r: l + w, t: p.y - ASC * size, b: p.y + DESC * size, textIdx, role, region, size });
    }
  });
  return { viewBox, circles, lines };
}

const MEMBERS: Record<string, number[]> = { A: [0], B: [1], C: [2], AB: [0, 1], AC: [0, 2], BC: [1, 2], ABC: [0, 1, 2], none: [] };
const corners = (l: Line) => { const pts: [number, number][] = []; for (let i = 0; i <= 4; i++) for (const y of [l.t, (l.t + l.b) / 2, l.b]) pts.push([l.l + ((l.r - l.l) * i) / 4, y]); return pts; };
const boxHitsCircle = (l: Line, c: Circle) => Math.hypot(Math.max(l.l, Math.min(c.x, l.r)) - c.x, Math.max(l.t, Math.min(c.y, l.b)) - c.y) < c.r;

type Params = { sets: string[]; regions?: Record<string, number | string>; universe?: string };
/** Checks E1–E7 on one rendered figure; returns how the text region values were shown (inline / legend). */
function checkVenn(params: Params, caption: string): { inline: number; legend: number } {
  let inline = 0, legend = 0;
  const fx = { params };
  {
    const markup = renderToStaticMarkup(React.createElement(VennAnim, { params, caption }));
    assert.match(markup, /<svg/, "E1: a halmazábra nem rajzolódott ki");
    const { viewBox: [vx, vy, vw, vh], circles, lines } = parse(markup);
    assert.equal(circles.length, fx.params.sets.length);
    for (const l of lines) {
      assert.ok(l.l >= vx + MARGIN && l.r <= vx + vw - MARGIN && l.t >= vy + MARGIN && l.b <= vy + vh - MARGIN, `E3: „${l.text}” kilóg a nézetből (${l.l.toFixed(0)}–${l.r.toFixed(0)} × ${l.t.toFixed(0)}–${l.b.toFixed(0)}, nézet ${vw}×${vh})`);
      assert.ok(l.size >= 14, `E6: „${l.text}” betűmérete ${l.size}`);
    }
    for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
      const a = lines[i], b = lines[j];
      const ix = Math.min(a.r, b.r) - Math.max(a.l, b.l), iy = Math.min(a.b, b.b) - Math.max(a.t, b.t);
      assert.ok(!(ix > 0 && iy > 0), `E2: „${a.text}” × „${b.text}” egymásra csúszik`);
    }
    const sets = lines.filter((l) => l.role === "set");
    assert.equal(new Set(sets.map((l) => l.textIdx)).size, fx.params.sets.length, "E4: minden halmaznak van felirata");
    for (const l of sets) for (const c of circles) assert.ok(!boxHitsCircle(l, c), `E4: a(z) „${l.text}” halmaznév a körbe lóg`);
    const regions = lines.filter((l) => l.role === "region" || l.role === "none");
    for (const key of Object.keys(fx.params.regions ?? {})) {
      if (key.includes("C") && fx.params.sets.length < 3) continue;
      const own = regions.filter((l) => l.region === key);
      assert.ok(own.length, `E5: a(z) ${key} tartomány értéke hiányzik`);
      for (const l of own) for (const [x, y] of corners(l)) circles.forEach((c, i) => {
        const d = Math.hypot(x - c.x, y - c.y);
        if (MEMBERS[key].includes(i)) assert.ok(d <= c.r, `E5: „${l.text}” (${key}) kilóg a(z) ${i}. körből`);
        else assert.ok(d >= c.r, `E5: „${l.text}” (${key}) belelóg a(z) ${i}. körbe`);
      });
    }
    // E7: a text value that does not fit is listed under the figure, with the same marker in its region.
    for (const [key, value] of Object.entries(fx.params.regions ?? {})) {
      if (key.includes("C") && fx.params.sets.length < 3) continue;
      const shown = regions.filter((l) => l.region === key).map((l) => l.text).join(" ").replace(/- /g, "");
      if (shown === String(value)) { if (typeof value === "string") inline++; continue; }
      legend++;
      const item = markup.match(new RegExp(`<li[^>]*data-venn-legend="${key}"[^>]*>([\\s\\S]*?)</li>`));
      assert.ok(item, `E7: a(z) ${key} értéke („${value}”) sem az ábrán, sem a jelmagyarázatban nem olvasható (ábrán: „${shown}”)`);
      const plain = unescape(item[1].replace(/<[^>]+>/g, ""));
      assert.ok(plain.includes(shown) && plain.includes(String(value)), `E7: a(z) ${key} jelmagyarázata („${plain}”) nem a jelölőt („${shown}”) és az értéket adja`);
    }
  }
  return { inline, legend };
}

for (const fx of VENN_LONG_FIXTURES) {
  test(`halmazábra „${fx.id}”: nincs átfedés, kilógás; a feliratok a helyükön (E1–E7)`, () => {
    checkVenn(fx.params, fx.caption);
  });
}

/** Deterministic PRNG (mulberry32) — the generated cases are the same on every run. */
function rng(seed: number) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const WORDS = ["kék", "kabát", "mitokondrium", "membránnal", "határolt", "szaporító", "szervek", "Egyesült", "Királyság", "(állam)", "WWW", "mm", "i", "legfeljebb", "7", "gyerek", "elektronegativitás", "és", "nem", "mindig"];

test("halmazábra: 300 generált eset (2–3 halmaz, 1–60 karakteres nevek, szöveges és számos tartományok) — E1–E7 mindegyikben", () => {
  const rand = rng(20261207);
  const phrase = (maxChars: number) => {
    let out = WORDS[Math.floor(rand() * WORDS.length)];
    while (rand() < 0.75) { const next = `${out} ${WORDS[Math.floor(rand() * WORDS.length)]}`; if (next.length > maxChars) break; out = next; }
    return out.slice(0, maxChars);
  };
  let inline = 0, legend = 0;
  for (let n = 0; n < 300; n++) {
    const three = rand() < 0.4;
    const keys = three ? ["A", "B", "C", "AB", "AC", "BC", "ABC", "none"] : ["A", "B", "AB", "none"];
    const regions: Record<string, number | string> = {};
    for (const k of keys) if (rand() < 0.8) regions[k] = rand() < 0.6 ? Math.floor(rand() * 400) : phrase(20);
    const params: Params = { sets: Array.from({ length: three ? 3 : 2 }, () => phrase(60)), regions, ...(rand() < 0.7 ? { universe: phrase(80) } : {}) };
    const got = checkVenn(params, "generált");
    inline += got.inline; legend += got.legend;
  }
  // Both paths of a text value are exercised: written in its region, and listed under the figure.
  assert.ok(inline > 0 && legend > 0, `szöveges érték: ${inline} az ábrán, ${legend} a jelmagyarázatban`);
});

/**
 * Bar chart (same audit, same independent box model): B1 the chart renders; B2 no two text lines overlap; B3 every line inside the
 * view box; B4 every category label (or its number) stays inside its own bar slot; B5 font ≥ 14 units; B6 numbered bars list every
 * name (and value, if it is not above the bar) under the chart.
 */
for (const fx of BAR_LONG_FIXTURES) {
  test(`oszlopdiagram „${fx.id}”: nincs átfedés, kilógás; minden felirat a saját oszlopa alatt (B1–B6)`, () => {
    const markup = renderToStaticMarkup(React.createElement(BarChartAnim, { params: fx.params, caption: fx.caption }));
    assert.match(markup, /<svg/, "B1: az oszlopdiagram nem rajzolódott ki");
    const { viewBox: [vx, vy, vw, vh], lines } = parse(markup);
    const n = fx.params.bars.length;
    const axis = [...markup.matchAll(/<line[^>]*>/g)].map((m) => ({ x1: Number(attr(m[0], "x1")), x2: Number(attr(m[0], "x2")), y: Number(attr(m[0], "y1")) }))[0];
    const slot = (axis.x2 - axis.x1) / n;
    for (const l of lines) {
      assert.ok(l.l >= vx + MARGIN && l.r <= vx + vw - MARGIN && l.t >= vy + MARGIN && l.b <= vy + vh - MARGIN, `B3: „${l.text}” kilóg a nézetből (${l.l.toFixed(0)}–${l.r.toFixed(0)} × ${l.t.toFixed(0)}–${l.b.toFixed(0)}, nézet ${vw}×${vh})`);
      assert.ok(l.size >= 14, `B5: „${l.text}” betűmérete ${l.size}`);
    }
    for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
      const a = lines[i], b = lines[j];
      const ix = Math.min(a.r, b.r) - Math.max(a.l, b.l), iy = Math.min(a.b, b.b) - Math.max(a.t, b.t);
      assert.ok(!(ix > 0 && iy > 0), `B2: „${a.text}” × „${b.text}” egymásra csúszik`);
    }
    // B4: every text line below the axis is inside the slot of the bar it belongs to (slot index from its centre).
    for (const l of lines.filter((x) => x.t > axis.y)) {
      const k = Math.floor(((l.l + l.r) / 2 - axis.x1) / slot);
      assert.ok(l.l >= axis.x1 + k * slot - 0.5 && l.r <= axis.x1 + (k + 1) * slot + 0.5, `B4: „${l.text}” kilóg a(z) ${k + 1}. oszlop sávjából`);
    }
    const legend = markup.match(/<ol[^>]*data-bar-legend[^>]*>([\s\S]*?)<\/ol>/);
    if (legend) {
      const plain = unescape(legend[1].replace(/<[^>]+>/g, " "));
      for (const b of fx.params.bars) assert.ok(plain.includes(b.label), `B6: „${b.label}” hiányzik a jelmagyarázatból`);
    } else {
      const below = lines.filter((x) => x.t > axis.y).map((x) => x.text).join(" ");
      for (const b of fx.params.bars) for (const w of b.label.split(/\s+/)) assert.ok(below.includes(w), `B6: „${b.label}” nem olvasható a diagramon`);
    }
  });
}

test("hosszú egyik sem felirat külön soron, hosszú alaphalmaz és részleges tartománylista mellett is olvasható", () => {
  const params = { sets: ["Kisebb az átlagnál", "Nagyobb a mediánnál"], regions: { none: "A felsorolt két feltétel közül egyik sem teljesül" }, universe: "Az osztály valamennyi megkérdezett tanulója" };
  const rendered = renderToStaticMarkup(React.createElement(VennAnim, { params, caption: "Kérdőív" }));
  assert.match(rendered, /data-venn-region="none"/);
  checkVenn(params, "Kérdőív");
});

test("a háromhalmazos jelmagyarázat megnevezi a páronkénti tartományból kizárt halmazt", () => {
  const value = "nagyon hosszú tartományfelirat";
  const params = { sets: ["Piros", "Kék", "Zöld"], regions: { AB: value, AC: value, BC: value, ABC: value } };
  const markup = renderToStaticMarkup(React.createElement(VennAnim, { params, caption: "Halmazok" }));
  assert.match(markup, /data-venn-legend="AB"><span[^>]*>[^<]+<\/span><span>Piros és Kék, de nem Zöld: nagyon hosszú tartományfelirat<\/span>/);
  assert.match(markup, /data-venn-legend="AC"><span[^>]*>[^<]+<\/span><span>Piros és Zöld, de nem Kék: nagyon hosszú tartományfelirat<\/span>/);
  assert.match(markup, /data-venn-legend="BC"><span[^>]*>[^<]+<\/span><span>Kék és Zöld, de nem Piros: nagyon hosszú tartományfelirat<\/span>/);
  assert.match(markup, /data-venn-legend="ABC"><span[^>]*>[^<]+<\/span><span>Piros és Kék és Zöld: nagyon hosszú tartományfelirat<\/span>/);

  const twoSets = { sets: ["Piros", "Kék"], regions: { AB: value } };
  const twoSetMarkup = renderToStaticMarkup(React.createElement(VennAnim, { params: twoSets, caption: "Két halmaz" }));
  assert.match(twoSetMarkup, /data-venn-legend="AB"><span[^>]*>[^<]+<\/span><span>Piros és Kék: nagyon hosszú tartományfelirat<\/span>/);
});

test("az oszlopdiagram jelmagyarázatában a kategória szövege külön mérhető", () => {
  const params = { bars: [{ label: "a".repeat(60), value: 1 }, { label: "Második", value: 2 }] };
  const markup = renderToStaticMarkup(React.createElement(BarChartAnim, { params, caption: "Kategóriák" }));
  assert.match(markup, /data-bar-legend="true"><li><span[^>]*>1\.<\/span><span>a{60}<\/span><\/li>/);
});

test("az audit megkülönbözteti a hiányzó rajzot, a felirathibát és a felirat nélküli rajzot", () => {
  const report: FigureLabelReport = {
    section: 0, kind: null, rendered: false, svgTexts: 0,
    overlaps: [], clipped: [], small: [], lowContrast: [], htmlOverflow: [], minPx: null, width: 360,
  };
  assert.equal(figureLabelAuditStatus(report), "missing");
  assert.equal(figureLabelAuditStatus({ ...report, rendered: true, htmlOverflow: ["kilógó jelmagyarázat"] }), "defect");
  assert.equal(figureLabelAuditStatus({ ...report, rendered: true }), "ok");
});

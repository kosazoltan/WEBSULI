import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ANIMATE_REGISTRY } from "../client/src/lesson-runtime/blocks/animate-blocks";
import { MAP_MIN_GAP, MAP_Y_SCALE, fractionLayout, sentencePartsView, spreadMapSpots, wordBuilderView } from "../shared/variety-visual-layout";

// Spec docs/specs/2026-11-29-tgm-s6c2a-sav-abrak.md (TGM S6c-2a): a négy leíratlan ábrafajta sávszínű megjelenítője, L2 / L3 / L4.

(globalThis as { React?: typeof React }).React = React;
const KINDS = ["fraction", "map", "wordBuilder", "sentenceParts"] as const;
const render = (kind: (typeof KINDS)[number], params: Record<string, unknown>, caption = "") =>
  renderToStaticMarkup(React.createElement(ANIMATE_REGISTRY[kind], { params, caption }));
const HARD_COLOR = /#[0-9a-fA-F]{3,8}\b|\b(?:bg|text|border|fill|stroke)-(?:emerald|sky|amber|green|blue|red|yellow|slate|gray)-\d{2,3}\b|rgba?\(|hsl\(/u;

test("L3: áltörtnél a valódi egészrész és maradék — 17/4 = 4 egész + 1/4", () => {
  const f = fractionLayout(17, 4);
  assert.equal(f.wholes, 4);
  assert.equal(f.remainder, 1);
  assert.equal(f.improper, true);
  assert.deepEqual(f.bars, [4, 4, 4, 4, 1], "4 teljes sáv + a maradék sávja");
  assert.equal(f.hiddenWholes, 0);
  assert.equal(f.pieFilled, 1, "a kör a maradékot mutatja");
  const big = fractionLayout(30, 4);
  assert.deepEqual([big.wholes, big.remainder, big.bars.length, big.hiddenWholes], [7, 2, 6, 2], "legfeljebb 5 teljes sáv, a többi egész szövegesen");
  const exact = fractionLayout(8, 4);
  assert.deepEqual([exact.wholes, exact.remainder, exact.pieFilled, exact.bars.length], [2, 0, 4, 2]);
  const proper = fractionLayout(3, 8);
  assert.deepEqual([proper.wholes, proper.remainder, proper.improper, proper.bars], [0, 3, false, [3]]);
});

test("L3: tűrés — hibás nevező / számláló ésszerű határok közé kerül", () => {
  const f = fractionLayout(Number.NaN, 0);
  assert.equal(f.denominator, 2);
  assert.equal(f.numerator, 1, "hiányzó / hibás számláló → 1 (a régi alapérték)");
  assert.deepEqual(f.bars, [1]);
  assert.deepEqual(fractionLayout(0, 5).bars, [0], "0/5: egy üres sáv");
});

test("review #701: nagy nevezőnél a tört ÉRTÉKE változatlan — csak a rajz arányos (1/100, 25/100)", () => {
  const f = fractionLayout(1, 100);
  assert.deepEqual([f.numerator, f.denominator, f.cells, f.improper, f.wholes, f.remainder], [1, 100, 0, false, 0, 1]);
  assert.equal(fractionLayout(25, 100).improper, false, "25/100 nem áltört");
  assert.deepEqual([fractionLayout(5, 24).cells, fractionLayout(5, 25).cells], [24, 0]);
  assert.equal(fractionLayout(3, 1).wholes, 3, "3/1 = 3 egész");
  // review #701 (2. kör): 1-es nevezőnél a körcikk-ív egy pontba esne — teljes, kitöltött kör kell.
  const whole = render("fraction", { numerator: 3, denominator: 1 });
  assert.match(whole, /<circle[^>]*class="vv-slice vv-slice-on"/u);
  assert.doesNotMatch(whole, /<path[^>]*vv-slice/u);
  // Negatív / nem egész érték sem torzul: a felirat a megadott számot mutatja, a rajz arányos.
  const neg = fractionLayout(-17, 4);
  assert.deepEqual([neg.numerator, neg.wholes, neg.remainder], [-17, 4, 1]);
  assert.match(render("fraction", { numerator: -17, denominator: 4 }), /aria-label="\u221217\/4 = \u22124 egész 1\/4"/u);
  const dec = fractionLayout(2.5, 4);
  assert.deepEqual([dec.numerator, dec.cells, dec.improper], [2.5, 0, false]);
  assert.match(render("fraction", { numerator: 2.5, denominator: 4 }), /vv-frac-num">2,5</u);
  const html = render("fraction", { numerator: 1, denominator: 100 });
  assert.match(html, /aria-label="1\/100"/u);
  assert.match(html, /vv-frac-den">100</u);
  assert.match(html, /vv-bar vv-bar-solid/u, "arányos sáv a 100 cella helyett");
  assert.match(html, /width:1%/u);
  assert.equal((html.match(/vv-slice/gu) ?? []).length <= 3, true, "nem rajzol 100 körcikket");
});

test("L4: a térképjelölők páronként legalább MAP_MIN_GAP távolságra, a dobozon belül — 8 azonos pontnál is", () => {
  const cases = [
    Array.from({ length: 8 }, (_, i) => ({ label: `P${i + 1}`, x: 50, y: 50 })),
    Array.from({ length: 8 }, (_, i) => ({ label: `S${i + 1}`, x: 2, y: 3 })),
    [{ label: "Budapest", x: 50, y: 40 }, { label: "Szentendre", x: 51, y: 38 }, { label: "Vác", x: 52, y: 35 }],
    // review #701: egy függőleges / vízszintes egyenesre eső pontok (a függőleges sorba nem fér el 8 pont MAP_MIN_GAP-pel)
    Array.from({ length: 8 }, (_, i) => ({ label: `V${i + 1}`, x: 50, y: 30 + i * 3 })),
    Array.from({ length: 8 }, (_, i) => ({ label: `H${i + 1}`, x: 44 + i * 2, y: 50 })),
    Array.from({ length: 8 }, (_, i) => ({ label: `E${i + 1}`, x: 94, y: 10 + i * 10 })),
  ];
  for (const spots of cases) {
    const out = spreadMapSpots(spots);
    assert.equal(out.length, spots.length);
    for (const s of out) assert.ok(s.x >= 6 && s.x <= 94 && s.y >= 10 && s.y <= 90, `${s.label}: ${s.x},${s.y}`);
    for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) {
      const d = Math.hypot(out[i].x - out[j].x, (out[i].y - out[j].y) * MAP_Y_SCALE);
      assert.ok(d >= MAP_MIN_GAP - 0.01, `${out[i].label}–${out[j].label}: ${d.toFixed(2)}`);
    }
  }
  assert.deepEqual(spreadMapSpots([{ label: "A", x: 20, y: 20 }, { label: "B", x: 80, y: 80 }]).map((s) => [s.x, s.y]), [[20, 20], [80, 80]], "távoli pont nem mozdul");
  assert.equal(spreadMapSpots(Array.from({ length: 12 }, (_, i) => ({ label: String(i), x: i * 8, y: 50 }))).length, 8);
  assert.deepEqual(spreadMapSpots([null, "x", { label: "", x: 10, y: 10 }] as never), [], "címke nélküli / hibás pont kiesik");
});

test("L2: összeolvasott szót a program nem képez — eredmény csak a megadott result mezőből", () => {
  assert.deepEqual(wordBuilderView({ parts: ["kéz", "-vel"] }), { parts: ["kéz", "-vel"], result: "" });
  assert.deepEqual(wordBuilderView({ parts: ["kéz", "-vel"], result: "kézzel" }), { parts: ["kéz", "-vel"], result: "kézzel" });
  assert.equal(wordBuilderView({ parts: "kéz" }).parts.length, 0);
  assert.equal(wordBuilderView({ parts: ["a", "b", "c", "d", "e", "f", "g"] }).parts.length, 6);
  const html = render("wordBuilder", { parts: ["ló", "-k"] });
  assert.doesNotMatch(html, /lók/u, "nincs hamis összeolvasás");
});

test("mondatrészek: \"[szerep] szöveg\" és { text, role } alak; azonos szerep azonos tónus", () => {
  const v = sentencePartsView({ parts: ["[alany] A kutya", "[állítmány] ugat", { text: "a macska", role: "alany" }, "[alany]", "sima"] });
  assert.deepEqual(v.map((p) => [p.role, p.text]), [["alany", "A kutya"], ["állítmány", "ugat"], ["alany", "a macska"], ["", "alany"], ["", "sima"]]);
  assert.equal(v[0].tone, v[2].tone, "azonos szerep, azonos tónus");
  assert.notEqual(v[0].tone, v[1].tone);
  assert.equal(sentencePartsView({ parts: Array.from({ length: 12 }, (_, i) => `[r${i}] s${i}`) }).length, 8);
});

test("V21a: a négy fajta az új, sávszínű megjelenítővel rajzol — kódba írt szín nélkül", () => {
  const samples: Record<(typeof KINDS)[number], Record<string, unknown>> = {
    fraction: { numerator: 17, denominator: 4 },
    map: { spots: [{ label: "Budapest", x: 50, y: 40 }, { label: "Szeged", x: 60, y: 80 }] },
    wordBuilder: { parts: ["kéz", "-vel"], result: "kézzel" },
    sentenceParts: { parts: ["[alany] A kutya", "[állítmány] ugat"] },
  };
  for (const kind of KINDS) {
    const html = render(kind, samples[kind], "Felirat");
    assert.match(html, new RegExp(`<figure class="vv-figure[^"]*" data-anim="${kind}"`, "u"), kind);
    assert.doesNotMatch(html, HARD_COLOR, `${kind}: kódba írt szín`);
    assert.match(html, /Felirat/u);
  }
  assert.match(render("fraction", samples.fraction), /4<\/span>.*1.*4/su, "vegyes szám: 4 egész 1/4");
  assert.doesNotMatch(render("fraction", samples.fraction), /és még/u, "17/4: minden egész sávként látszik");
  const frac = render("fraction", { numerator: 30, denominator: 4 });
  const bars = [...frac.matchAll(/class="vv-bar"/gu)].map((m) => m.index!);
  const more = frac.indexOf("és még 2 egész");
  assert.equal(bars.length, 6);
  assert.ok(more > bars[4] && more < bars[5], "a rejtett egészek az 5 teljes sáv után, a maradék sávja előtt");
  assert.match(render("map", samples.map), /Budapest/u, "jelmagyarázat");
  const src = readFileSync(new URL("../client/src/lesson-runtime/blocks/variety-visuals.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, HARD_COLOR, "variety-visuals.tsx: kódba írt szín");
  const css = readFileSync(new URL("../client/src/lesson-runtime/lesson-design.css", import.meta.url), "utf8");
  const vvRules = [...css.matchAll(/[^{}]*\.vv-[\w-]+[^{}]*\{[^}]*\}/gu)].map((m) => m[0]);
  assert.ok(vvRules.length >= 8, "a .vv-* szabályok a lesson-design.css-ben");
  for (const rule of vvRules) assert.doesNotMatch(rule.replace(/\/\*[\s\S]*?\*\//gu, ""), /#[0-9a-fA-F]{3,8}\b|rgba?\(/u, rule.slice(0, 80));
});

test("tűrés: hibás paraméter nem dob kivételt", () => {
  const bad: Array<Record<string, unknown>> = [{}, { numerator: "x", denominator: null }, { spots: "nincs" }, { spots: [1, null, { x: "a" }] }, { parts: [1, null, {}] }];
  for (const kind of KINDS) for (const params of bad) assert.doesNotThrow(() => render(kind, params), `${kind} ${JSON.stringify(params)}`);
});

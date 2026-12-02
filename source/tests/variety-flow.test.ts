import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ANIMATE_REGISTRY } from "../client/src/lesson-runtime/blocks/animate-blocks";
import { FeedbackVarietyContext } from "../client/src/lesson-runtime/feedback-variety";
import { ClipOverlay } from "../client/src/lesson-runtime/clips/clip2-overlays";
import { LESSON_VARIETY_VERSION } from "../shared/lesson-feedback-openers";

// Spec docs/specs/2026-12-01-tgm-s6c2c-folyamat-idovonal.md (TGM S6c-2c): a folyamat és az idővonal új megjelenése csak jelölt
// leckén (V22), jelöletlen leckén a főág DOM-ja bájtra (L1), a kisfilm panelje a régi, tömör megjelenítőt kapja (L5).

(globalThis as { React?: typeof React }).React = React;
const MARKED = { marker: { version: LESSON_VARIETY_VERSION }, band: "middle", mapId: "m1" } as unknown as React.ContextType<typeof FeedbackVarietyContext>;
const STEPS = { steps: ["Mérd meg", "Szorozd", "Írd le"] };
const EVENTS = { events: ["1848: forradalom", "1849: szabadságharc"] };
const render = (kind: "process" | "timeline", params: Record<string, unknown>, caption: string, marked: boolean) => {
  const el = React.createElement(ANIMATE_REGISTRY[kind], { params, caption });
  return renderToStaticMarkup(marked ? React.createElement(FeedbackVarietyContext.Provider, { value: MARKED }, el) : el);
};
const HARD_COLOR = /#[0-9a-fA-F]{3,8}\b|\b(?:bg|text|border|fill|stroke)-(?:emerald|sky|amber|green|blue|red|yellow|slate|gray)-\d{2,3}\b|rgba?\(|hsl\(/u;

// A főág (2e5ca358) markupja — a jelöletlen lecke DOM-ja ettől bájtra nem térhet el (L1).
const MAIN_PROCESS = '<figure class="motion-safe:animate-draw border rounded-lg bg-card p-4 motion-reduce:animate-none" data-anim="process"><div class="flex flex-wrap items-center gap-2"><div class="flex items-center gap-2"><div class="border rounded-md px-3 py-2 text-sm bg-muted/40">Mérd meg</div><span class="text-muted-foreground">→</span></div><div class="flex items-center gap-2"><div class="border rounded-md px-3 py-2 text-sm bg-muted/40">Szorozd</div><span class="text-muted-foreground">→</span></div><div class="flex items-center gap-2"><div class="border rounded-md px-3 py-2 text-sm bg-muted/40">Írd le</div></div></div><figcaption class="text-sm text-muted-foreground mt-2">A számolás</figcaption></figure>';
const MAIN_TIMELINE = '<figure class="motion-safe:animate-draw border rounded-lg bg-card p-4 motion-reduce:animate-none" data-anim="timeline"><div class="flex items-center gap-1"><div class="flex-1 flex items-center"><div class="flex flex-col items-center gap-1 w-full"><div class="w-3 h-3 rounded-full bg-emerald-500"></div><div class="text-xs text-center leading-tight">1848: forradalom</div></div><div class="h-0.5 flex-1 bg-muted"></div></div><div class="flex-1 flex items-center"><div class="flex flex-col items-center gap-1 w-full"><div class="w-3 h-3 rounded-full bg-emerald-500"></div><div class="text-xs text-center leading-tight">1849: szabadságharc</div></div></div></div><figcaption class="text-sm text-muted-foreground mt-2">Idővonal</figcaption></figure>';

test("L1: jelöletlen leckén a folyamat és az idővonal DOM-ja a főágéval bájtra azonos", () => {
  assert.equal(render("process", STEPS, "A számolás", false), MAIN_PROCESS);
  assert.equal(render("timeline", EVENTS, "", false), MAIN_TIMELINE);
});

test("V22: jelölt leckén a folyamat számozott, sávszínű lépésekkel (data-style=v2), minden lépés megjelenik", () => {
  const html = render("process", STEPS, "A számolás", true);
  assert.match(html, /data-anim="process"/);
  assert.match(html, /data-style="v2"/);
  assert.match(html, /<ol class="vv-steps"/);
  for (const [i, step] of STEPS.steps.entries()) assert.match(html, new RegExp(`<span class="vv-step-num"[^>]*>${i + 1}</span><span class="vv-step-text">${step}</span>`));
  assert.match(html, /sv-tone-a/); assert.match(html, /sv-tone-b/); assert.match(html, /sv-tone-c/);
  assert.match(html, /A számolás/);
  const many = render("process", { steps: Array.from({ length: 9 }, (_, i) => `Lépés ${i + 1}`) }, "", true);
  assert.equal((many.match(/class="vv-step /g) ?? []).length, 9, "nincs levágott lépés");
  assert.match(render("process", { steps: ["a", "b", "c", "d", "e"] }, "", true), /data-layout="row"/, "≤ 5 lépés: széles tárolóban egy sor");
  assert.match(render("process", { steps: ["a", "b", "c", "d", "e", "f"] }, "", true), /data-layout="column"/, "6+ lépés: egymás alatt");
});

test("V22: jelölt leckén az idővonal függőleges idősín, az „évszám: esemény” alak időpontja kiemelve", () => {
  const html = render("timeline", { events: ["1848: forradalom", "1849: szabadságharc", "Később a kiegyezés jött"] }, "", true);
  assert.match(html, /data-anim="timeline"/);
  assert.match(html, /data-style="v2"/);
  assert.match(html, /<span class="vv-event-when">1848<\/span><span class="vv-event-what">forradalom<\/span>/);
  assert.match(html, /<span class="vv-event-what">Később a kiegyezés jött<\/span>/, "időpont nélküli esemény teljes szövegként");
  assert.doesNotMatch(html, /vv-event-when">Később/);
  const many = render("timeline", { events: Array.from({ length: 14 }, (_, i) => `${1800 + i}: esemény ${i}`) }, "", true);
  assert.equal((many.match(/class="vv-event /g) ?? []).length, 14, "nincs levágott esemény");
});

test("V22: tűrés — 2-nél kevesebb elem vagy hibás paraméter → nincs ábra, kivétel nincs", () => {
  for (const marked of [true, false]) {
    assert.equal(render("process", { steps: ["egy"] }, "", marked), "");
    assert.equal(render("timeline", { events: "nem tömb" }, "", marked), "");
    assert.equal(render("process", { steps: [1, null, "a"] }, "", marked), "");
  }
});

test("V21c: az új megjelenítőkben nincs kódba írt szín; a CSS a sáv tokenjeiből színez", () => {
  const src = readFileSync(new URL("../client/src/lesson-runtime/blocks/variety-visuals.tsx", import.meta.url), "utf8");
  const flow = src.slice(src.indexOf("export function ProcessVisual"));
  assert.ok(flow.length > 100, "ProcessVisual / TimelineVisual a variety-visuals.tsx-ben");
  assert.doesNotMatch(flow, HARD_COLOR);
  const css = readFileSync(new URL("../client/src/lesson-runtime/lesson-design.css", import.meta.url), "utf8");
  const rules = css.split("\n").filter((l) => /\.vv-(steps|step|timeline|event|flow)/.test(l)).join("\n");
  assert.ok(rules.length > 0, "van .vv-steps / .vv-timeline szabály");
  assert.doesNotMatch(rules, /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsl\(/u);
});

test("L5: a jelölt lecke kisfilm-panelje a régi, tömör megjelenítőt kapja (a függőleges idővonal nem kerül a fix magasságú panelbe)", () => {
  const section = { heading: "A", blocks: [{ kind: "animate", animKind: "timeline", params: EVENTS, caption: "", coversConceptIds: [] },
    { kind: "animate", animKind: "process", params: STEPS, caption: "", coversConceptIds: [] }] };
  for (const blockIndex of [0, 1]) {
    const overlay = React.createElement(ClipOverlay, { overlay: { kind: "lessonVisual", blockIndex } as never, ms: 1000, section: section as never });
    const html = renderToStaticMarkup(React.createElement(FeedbackVarietyContext.Provider, { value: MARKED }, overlay));
    assert.match(html, /clip2-visual/);
    assert.doesNotMatch(html, /data-style="v2"/);
    assert.match(html, blockIndex === 0 ? /data-anim="timeline"/ : /data-anim="process"/);
  }
});

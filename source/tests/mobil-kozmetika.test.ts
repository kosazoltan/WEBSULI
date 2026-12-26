import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { runInNewContext } from "node:vm";
import { evaluateOpenAnswer, evaluateOpenAnswerV1, evaluateOpenAnswerV2, shortAndIncompleteReason, verdictHeadline } from "../shared/lesson-experience-score";
import { huPartAllative, huPartSubject } from "../shared/hu-part-label";
import { ClipEndContinue } from "../client/src/lesson-runtime/clips/ClipEndContinue";
import { allowViewportZoom } from "../server/material-viewport";
import type { OpenTask } from "../shared/lesson-experience";
import { standardFusionFixture } from "../shared/fixtures/lesson-fusion";

// MOBIL-KOZMETIKAI-KOR (docs/specs/2026-12-07-mobil-kozmetikai-kor.md) — live mobile walkthrough 2026-12-06, findings C1–C5.
// The client components use the classic JSX runtime under tsx (tsconfig "jsx": "preserve") — same as pdf-view-header.test.ts.
(globalThis as { React?: typeof React }).React = React;
const src = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const base = (over: Partial<OpenTask>): OpenTask => ({
  ...standardFusionFixture().experience!.tasks[0],
  q: "Mi az erdő?", required: [["élőhely"], ["fák", "fa"]], bonus: [], minWords: 4, needsSentence: false,
  sample: "Az erdő élőhely, ahol fák nőnek.",
  ...over,
});

test("C1a review (PR #867): the scorers keep their blank-answer result — v1 HTML parity, open-answer-2 rules unchanged", () => {
  // docs/lesson-improvement.md: "A v1 pontozó változatlan (régi leckék, HTML-paritás)"; the rules version only moves with the rules.
  const plain = base({});
  const typed = base({ required: [["eredmény"]], sample: "Az eredmény 36.", typedAnswers: [{ part: "a", kind: "number", value: "36" }] });
  for (const answer of ["", "   ", "\n"]) {
    assert.deepEqual(evaluateOpenAnswerV1(answer, plain), { state: "fail", score: 0, reason: shortAndIncompleteReason(4) }, JSON.stringify(answer));
    const v2 = evaluateOpenAnswerV2(answer, typed);
    assert.deepEqual({ state: v2.state, score: v2.score }, { state: "fail", score: 0 }, JSON.stringify(answer));
    assert.equal(v2.reason, evaluateOpenAnswerV2("Az eredmény semmi.", typed).reason, "the v2 blank answer takes the normal wrong-result path");
    for (const v of [evaluateOpenAnswer(answer, plain), evaluateOpenAnswer(answer, typed)]) assert.doesNotMatch(v.reason, /Nem válaszoltál/);
  }
  assert.equal(evaluateOpenAnswer("kutya", plain).reason, shortAndIncompleteReason(4), "a non-empty short answer keeps its message");
});

test("C1a: verdict headline — a blank answer reads like the quiz ('Nem válaszoltál'), decided by the learner's answer", () => {
  const fail = { state: "fail" as const, reason: shortAndIncompleteReason(4) };
  for (const answer of ["", "   ", "\n\t"]) assert.equal(verdictHeadline(fail, answer), "Nem válaszoltál", JSON.stringify(answer));
  assert.equal(verdictHeadline(fail, "kutya"), "Hiányos");
  assert.equal(verdictHeadline({ state: "partial", reason: "x" }, "fák"), "Részben jó");
  assert.equal(verdictHeadline({ state: "ok", reason: "x" }, "Az erdő élőhely, ahol fák nőnek."), "Elfogadva");
  // An arbiter-accepted verdict is never relabelled, even if the stored answer were blank.
  assert.equal(verdictHeadline({ state: "ok", reason: "x" }, ""), "Elfogadva");
  const view = src("../client/src/lesson-runtime/LessonExperienceView.tsx");
  assert.match(view, /verdictHeadline\(verdict, answer\)/, "the view passes the learner's actual answer");
  assert.match(view, /!blank && <p>\{verdict\.reason\}<\/p>/, "the reason line is dropped for a blank answer");
  assert.doesNotMatch(view, /"Részben jó" : "Hiányos"/, "the inline three-way label is replaced");
});

test("C1b: part labels with the right article — no 'A(z) a rész'", () => {
  const cases: Array<[string, number, string, string]> = [
    ["a", 1, "A feladat", "A feladathoz"],
    ["hányados", 1, "A feladat", "A feladathoz"],
    ["a", 2, "Az a) rész", "Az a) részhez"],
    ["b", 2, "A b) rész", "A b) részhez"],
    ["f", 3, "Az f) rész", "Az f) részhez"],
    ["x", 2, "Az x) rész", "Az x) részhez"],
    ["Q", 2, "A Q) rész", "A Q) részhez"],
    ["a)", 2, "Az a) rész", "Az a) részhez"],
    ["1", 2, "Az 1. rész", "Az 1. részhez"],
    ["2", 2, "A 2. rész", "A 2. részhez"],
    ["hányados", 2, "A „hányados” rész", "A „hányados” részhez"],
    ["eredmény", 2, "Az „eredmény” rész", "Az „eredmény” részhez"],
    ["a szorzat", 2, "A „szorzat” rész", "A „szorzat” részhez"],
    ["az összeg", 2, "Az „összeg” rész", "Az „összeg” részhez"],
  ];
  for (const [part, count, subject, allative] of cases) {
    assert.equal(huPartSubject(part, count), subject, `${part}/${count}`);
    assert.equal(huPartAllative(part, count), allative, `${part}/${count}`);
  }
});

test("C1b: the typed grader's learner messages never print 'A(z)' / 'a(z)'", () => {
  const one = (typedAnswers: OpenTask["typedAnswers"]) => base({ required: [["eredmény"]], sample: "Az eredmény 4.", typedAnswers });
  const verdicts = [
    evaluateOpenAnswer("8 : 2 = 5", one([{ part: "a", kind: "number", value: "4" }])),
    evaluateOpenAnswer("36 m", one([{ part: "a", kind: "number", value: "36", unit: "cm" }])),
    evaluateOpenAnswer("2/4", one([{ part: "a", kind: "fraction", value: "1/2", form: "simplified-fraction" }])),
    evaluateOpenAnswer("Az első 3, a második 9 lett.", one([{ part: "a", kind: "number", value: "3" }, { part: "b", kind: "number", value: "8" }])),
  ];
  for (const v of verdicts) assert.doesNotMatch(v.reason, /[Aa]\(z\)/, v.reason);
  assert.equal(verdicts[0].reason, "A feladat eredménye hiányzik vagy hibás.");
  assert.equal(verdicts[1].reason, "A feladat eredménye cm mértékegységgel hiányzik vagy hibás.");
  assert.equal(verdicts[2].reason, "A feladat eredményét egyszerűsített törtként várjuk.");
  assert.match(verdicts[3].reason, /A b\) rész eredménye hiányzik vagy hibás\./);
  assert.doesNotMatch(src("../shared/answer-value.ts"), /`A\(z\) \$\{expected\.part\}/, "no fixed 'A(z) ${part}' learner message left");
});

test("C2: the clip end offers 'Tovább a leckéhez' in both players", () => {
  let closed = 0;
  const html = renderToStaticMarkup(React.createElement(ClipEndContinue, { onContinue: () => { closed++; } }));
  assert.match(html, /Tovább a leckéhez/);
  assert.match(html, /data-testid="clip-continue"/);
  assert.match(html, /<button[^>]*type="button"/);
  assert.equal(closed, 0);
  // Review PR #867: exercise the real click handler — tapping the button must call onContinue (closes the player).
  const element = ClipEndContinue({ onContinue: () => { closed++; } }) as React.ReactElement<{ onClick: () => void; type: string }>;
  assert.equal(element.type, "button");
  element.props.onClick();
  assert.equal(closed, 1);
  for (const file of ["../client/src/lesson-runtime/clips/Clip2Player.tsx", "../client/src/lesson-runtime/clips/code/CodeClipPlayer.tsx"]) {
    assert.match(src(file), /\{finished && <ClipEndContinue onContinue=\{onClose\} \/>\}/, file);
  }
});

test("C3b: a legacy HTML material's zoom-blocking viewport is rewritten", () => {
  const blocked = '<html><head><meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no"><title>x</title></head><body>Szia</body></html>';
  const out = allowViewportZoom(blocked);
  assert.match(out, /<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=5.0, user-scalable=yes">/);
  assert.doesNotMatch(out, /user-scalable=no|maximum-scale=1\.0/);
  assert.equal(out.replace(/<meta name="viewport"[^>]*>/, ""), blocked.replace(/<meta name="viewport"[^>]*>/, ""), "the rest is untouched");
  assert.match(allowViewportZoom("<meta content='width=device-width,user-scalable=0' name='viewport'>"), /user-scalable=yes/);
  const ok = '<meta name="viewport" content="width=device-width, initial-scale=1.0">';
  assert.equal(allowViewportZoom(ok), ok, "a zoomable viewport is unchanged");
  assert.equal(allowViewportZoom("<p>no head</p>"), "<p>no head</p>");
  assert.match(src("../server/routes.ts"), /allowViewportZoom\(/);
});

test("C3b review (PR #867, security): unterminated '<meta' prefixes are scanned in linear time (public /dev/:id render)", () => {
  // The old regex rescanned the rest of the document for every '<meta' prefix: 20 000 × '<meta ' > 1 s and 5 000 ×
  // '<meta name=viewport ' > 180 s (measured). 100 000 prefixes also catch a rescan by indexOf (fast, but still quadratic).
  // The vm timeout interrupts a runaway scan instead of hanging the suite.
  for (const unit of ["<meta ", "<meta name=viewport ", '<meta name="viewport" content="user-scalable=no ', "<META NAME=VIEWPORT\n"]) {
    const input = `<html><head>${unit.repeat(100_000)}`;
    const started = performance.now();
    const out = runInNewContext("rewrite(input)", { rewrite: allowViewportZoom, input }, { timeout: 1000 }) as string;
    const elapsed = performance.now() - started;
    assert.equal(out, input, `${JSON.stringify(unit)}: no complete tag, nothing to rewrite`);
    assert.ok(elapsed < 1000, `${JSON.stringify(unit)}: ${Math.round(elapsed)} ms`);
  }
  // A complete viewport tag after many unterminated-looking prefixes is still rewritten (the scan does not give up early).
  const tail = '<meta name="viewport" content="width=device-width, user-scalable=no">';
  const mixed = `${"<meta charset=utf-8>".repeat(5_000)}${tail}`;
  assert.match(runInNewContext("rewrite(input)", { rewrite: allowViewportZoom, input: mixed }, { timeout: 1000 }) as string, /user-scalable=yes">$/);
});

test("C3b review (PR #867): only the real 'content' attribute is rewritten, never 'data-content'", () => {
  const tag = '<meta name="viewport" data-content="keep user-scalable=no" content="width=device-width, maximum-scale=1, user-scalable=no">';
  assert.equal(allowViewportZoom(tag), '<meta name="viewport" data-content="keep user-scalable=no" content="width=device-width, maximum-scale=5.0, user-scalable=yes">');
  assert.equal(allowViewportZoom("<meta data-content='x' name=viewport content=user-scalable=no>"), "<meta data-content='x' name=viewport content=user-scalable=yes>", "unquoted values");
  assert.equal(allowViewportZoom('<meta data-name="viewport" content="user-scalable=no">'), '<meta data-name="viewport" content="user-scalable=no">', "data-name is not name");
  assert.equal(allowViewportZoom('<meta name="description" content="user-scalable=no">'), '<meta name="description" content="user-scalable=no">', "other metas untouched");
  assert.equal(allowViewportZoom('<meta name="viewport" content="user-scalable=no" content="x">'), '<meta name="viewport" content="user-scalable=yes" content="x">', "the first duplicate wins");
});

test("C5: no 11 px learner text on the home sponsor label, the grade badge and the code-clip role label", () => {
  const css = src("../client/src/index.css");
  for (const m of css.matchAll(/[^\n}]*sponsor-bar-label[^{]*\{[^}]*\}/g)) assert.doesNotMatch(m[0], /font-size:\s*11px/, m[0]);
  assert.doesNotMatch(src("../client/src/components/ClassroomBadge.tsx"), /text-\[11px\]/);
  assert.doesNotMatch(src("../client/src/components/UserFileList.tsx"), /text-\[11px\][^"]*">Egyszerre mindkettő/, "the home filter hint");
  assert.doesNotMatch(src("../client/src/lesson-runtime/clips/code/code-clip.css"), /\.cc-role[^}]*clamp\(11px/);
});

test("MOBIL-VIEWPORT-RAWTEXT: script, style, textarea, title and comment text is never rewritten; the real meta after it is", () => {
  const meta = '<meta name="viewport" content="width=device-width, user-scalable=no">';
  const fixed = '<meta name="viewport" content="width=device-width, user-scalable=yes">';
  for (const raw of [`<script>const t = '${meta}';</script>`, `<SCRIPT type="text/template">${meta}</SCRIPT >`, `<style>/* ${meta} */</style>`, `<textarea>${meta}</textarea>`, `<title>${meta}</title>`, `<!-- ${meta} -->`]) {
    assert.equal(allowViewportZoom(`${raw}${meta}`), `${raw}${fixed}`, raw);
    assert.equal(allowViewportZoom(`${meta}${raw}`), `${fixed}${raw}`, raw);
  }
  // Unclosed raw text swallows the rest of the document in the browser too; look-alike tag names are not raw text.
  assert.equal(allowViewportZoom(`<script>${meta}`), `<script>${meta}`);
  assert.equal(allowViewportZoom(`<!-- ${meta}`), `<!-- ${meta}`);
  assert.equal(allowViewportZoom(`<scripted>${meta}</scripted>`), `<scripted>${fixed}</scripted>`);
  const started = performance.now();
  allowViewportZoom("<script></script".repeat(60_000));
  allowViewportZoom("<!--".repeat(200_000));
  assert.ok(performance.now() - started < 1500, "linear on hostile input");
});

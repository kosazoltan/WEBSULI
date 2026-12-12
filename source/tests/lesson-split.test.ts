import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

// tsconfig `jsx: "preserve"`: the tsx loader compiles .tsx components to classic `React.createElement` — React must be global.
(globalThis as { React?: typeof React }).React = React;

import { lessonSplitOf, MAX_SPLIT_LESSONS, planProductionStart, splitCostEstimate } from "../shared/lesson-split";
import { parseOneStepSplitRequest } from "../server/studio/one-step";
import { LessonSplitCard } from "../client/src/components/studio/LessonSplitCard";

test("review #832: bare break phrase asks approval; style parentheses are not topics; split schema takes an idempotency key", () => {
  const bare = lessonSplitOf("Dolgozd fel a forrást leckékre bontva.");
  assert.ok(bare && bare.generic && bare.items.length === 2);
  assert.ok(lessonSplitOf("Dolgozd fel a forrást leckékre osztva."));
  const style = lessonSplitOf("Készíts két leckét (rövid, érthető) a törtekről.");
  assert.ok(style && style.generic, "style list is not a topic list");
  const topics = lessonSplitOf("Készíts két leckét (törtek és tizedestörtek).");
  assert.deepEqual(topics?.items.map((i) => i.title), ["Törtek", "Tizedestörtek"]);
  const ok = parseOneStepSplitRequest({ splitKey: "abcdefgh-1", files: [{ name: "a.txt", kind: "text", content: "x" }], lessons: [{ instructions: "a" }, { instructions: "b" }] });
  assert.ok(ok.ok || ok.issues.every((i) => i.path !== "splitKey"));
});

/**
 * GYARTAS-TOBB-LECKE (docs/specs/2026-12-02-gyartas-tobb-lecke.md; owner decision 2026-12-02): a request asking for several lessons is
 * detected deterministically, proposed as a split on the step card (title + own sub-request per lesson, cost N × one lesson), and
 * only the owner's approval starts N separate productions with the same source.
 */
// Measured live request (studio_jobs 55b27786, 2026-11-29) — produced ONE lesson.
const REAL_55B27786 = "Készíts negyedik osztályos tanuló számára tananyagot a mellékelt anyagból. Nagyon fontos, értsd meg! Amennyiben két fő téma van (fejszámolás és a tízezres számosztályban történő műveletek), akkor két tananyagot készíts külön negyedik osztályos számára. Amennyiben ebben az anyagban csak a tízezres számkörben történő műveletek vannak, akkor csak egy tananyagot készíts.";

test("55b27786: two lessons proposed, titled by the two topics, conditional request flagged", () => {
  const p = lessonSplitOf(REAL_55B27786);
  assert.ok(p, "a split is proposed");
  assert.equal(p.items.length, 2);
  assert.deepEqual(p.items.map(i => i.title), ["Fejszámolás", "A tízezres számosztályban történő műveletek"]);
  assert.equal(p.conditional, true);
  assert.equal(p.generic, false);
  const [first, second] = p.items;
  assert.match(first.instructions, /EZ A LECKE \(1\/2\)/);
  assert.match(first.instructions, /kizárólag ezt a témát dolgozd fel: fejszámolás/);
  assert.match(first.instructions, /tízezres számosztályban történő műveletek\) külön leckében készül/);
  assert.match(second.instructions, /EZ A LECKE \(2\/2\)/);
  assert.match(first.instructions, /negyedik osztályos tanuló számára/, "the rest of the request is kept");
  assert.doesNotMatch(first.instructions, /két tananyagot|csak egy tananyagot/, "the lesson-count sentences are removed from the sub-request");
});

test("single-lesson requests (measured live ones) are NOT split — 'két mese' is two source works, not two lessons", () => {
  for (const text of [
    "Tantárgy: Magyar nyelv és irodalom, 5. osztály. Lecke a magyar népmesékről két mese alapján: Fehérlófia (Arany László gyűjtése) és Tündérszép Ilona és Árgyélus (Illyés Gyula: Hetvenhét magyar népmese). A forrás a két mese TELJES, HITELES, nyomtatásban megjelent szövege.",
    "Készíts hatodik osztályos, hatosztályos gimnáziumi felkészítő tananyagot a mellékelt dokumentumból.",
    "Készíts hatodik osztályos, hat osztályos gimnáziumi felvételire felkészítő tananyagot. A feltöltött fájl alapján kevésbé legyen metodikus, inkább gyakorlati szemléletű.",
    "Készíts kilencedik osztályos tananyagot a kémia tantárgyból: képletek, dolgozatfelkészüléséhez.",
    "Csak egy tananyagot készíts a mellékelt anyagból.",
    "Készíts két feladatsort a lecke végére.",
    "",
  ]) assert.equal(lessonSplitOf(text), null, text);
  assert.equal(lessonSplitOf(undefined), null);
});

test("other phrasings: 'három külön leckét: A, B és C', repeated 'külön leckét', 'két leckére: A; B', a count without topics", () => {
  const three = lessonSplitOf("Készíts három külön leckét a mellékelt anyagból: törtek összeadása, törtek szorzása és tizedes törtek.");
  assert.deepEqual(three?.items.map(i => i.title), ["Törtek összeadása", "Törtek szorzása", "Tizedes törtek"]);
  const repeated = lessonSplitOf("Készíts külön leckét a törtekről és külön leckét a tizedes törtekről.");
  assert.equal(repeated?.items.length, 2);
  const colon = lessonSplitOf("Bontsd két leckére: igeidők; módbeli segédigék.");
  assert.deepEqual(colon?.items.map(i => i.title), ["Igeidők", "Módbeli segédigék"]);
  // Case-insensitive Hungarian (sentence-initial "Két"), and an ordinal "2." / "12" is not a count.
  assert.deepEqual(lessonSplitOf("Két külön tananyagot készíts: Petőfi; Arany.")?.items.map(i => i.title), ["Petőfi", "Arany"]);
  assert.equal(lessonSplitOf("A 2. lecke legyen rövidebb. A 12 leckés sorozat része."), null);
  const generic = lessonSplitOf("A mellékelt anyagból 2 leckét készíts hetedikeseknek.");
  assert.equal(generic?.generic, true);
  assert.deepEqual(generic?.items.map(i => i.title), ["1. lecke", "2. lecke"]);
  assert.match(generic!.items[1].instructions, /a forrás 2 fő témája közül a 2\./i);
});

test("at most MAX_SPLIT_LESSONS lessons; every sub-request fits the 4000-character request limit", () => {
  const many = lessonSplitOf("Készíts hat külön leckét a mellékelt anyagból.");
  assert.equal(many?.items.length, MAX_SPLIT_LESSONS);
  assert.equal(many?.capped, true);
  const long = lessonSplitOf(`${"Fontos a gyakorlati szemlélet. ".repeat(130)}Készíts két tananyagot külön (fejszámolás és írásbeli osztás).`);
  assert.ok(long);
  for (const item of long.items) assert.ok(item.instructions.length <= 4000, String(item.instructions.length));
});

test("cost estimate = N × one lesson (measured live baseline: mean 6.58, p95 12.07 USD per run)", () => {
  assert.deepEqual(splitCostEstimate(2), { meanUsd: 13.16, p95Usd: 24.14 });
  assert.deepEqual(splitCostEstimate(3), { meanUsd: 19.74, p95Usd: 36.21 });
});

test("split start request: same one-step body + 2..MAX lessons with their own sub-request", () => {
  const files = [{ name: "forras.pdf", kind: "pdf", content: "x" }];
  const lessons = [{ title: "Fejszámolás", instructions: "a" }, { title: "Műveletek", instructions: "b" }];
  assert.equal(parseOneStepSplitRequest({ files, lessons }).ok, true);
  assert.equal(parseOneStepSplitRequest({ files, lessons: lessons.slice(0, 1) }).ok, false, "one lesson is not a split");
  assert.equal(parseOneStepSplitRequest({ files, lessons: Array.from({ length: MAX_SPLIT_LESSONS + 1 }, () => lessons[0]) }).ok, false);
  assert.equal(parseOneStepSplitRequest({ lessons }).ok, false, "the source is required");
});

test("step card: proposal, per-lesson sub-request, cost, approve / reject buttons (production only on click)", () => {
  const proposal = lessonSplitOf(REAL_55B27786)!;
  const html = renderToStaticMarkup(createElement(LessonSplitCard, { proposal, onApprove: () => {}, onReject: () => {}, pending: false }));
  assert.match(html, /data-testid="one-step-split"/);
  assert.match(html, /Fejszámolás/);
  assert.match(html, /A tízezres számosztályban történő műveletek/);
  assert.match(html, /EZ A LECKE \(1\/2\)/);
  assert.match(html, /data-testid="one-step-split-cost"[^>]*>[^<]*2 × /);
  assert.match(html, /13,16 USD/);
  assert.match(html, /data-testid="one-step-split-approve"/);
  assert.match(html, /data-testid="one-step-split-reject"/);
  assert.match(html, /feltételes/i, "conditional request notice");
});

test("wiring: the start button goes through the split check; the server exposes the split start route", () => {
  const form = readFileSync(new URL("../client/src/components/studio/SourceUploadForm.tsx", import.meta.url), "utf8");
  assert.match(form, /planProductionStart\(instructions/);
  assert.match(form, /\/api\/studio\/lessons\/one-step\/split/);
  assert.match(form, /<LessonSplitCard/);
  const routes = readFileSync(new URL("../server/studio/lesson-pipeline-routes.ts", import.meta.url), "utf8");
  assert.match(routes, /lessonPipelineRouter\.post\("\/lessons\/one-step\/split"/);
});

test("start button: a multi-lesson request only proposes (no production); a single-lesson request starts at once", () => {
  const calls: string[] = [];
  const start = { single: () => calls.push("single"), propose: (p: { items: unknown[] }) => calls.push(`propose:${p.items.length}`) };
  planProductionStart(REAL_55B27786, start);
  assert.deepEqual(calls, ["propose:2"], "nothing starts before the owner decides");
  calls.length = 0;
  planProductionStart("Készíts hatodik osztályos tananyagot a mellékelt anyagból.", start);
  assert.deepEqual(calls, ["single"]);
});

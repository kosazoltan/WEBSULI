import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import * as React from "react";
(globalThis as { React?: typeof React }).React = React;

import { lessonSplitOf, lessonScopeOf, lessonScopeSourceLines, lessonScopeConceptProblem } from "../shared/lesson-split";

test("review #832: a concept containing another part's topic is out of scope", () => {
  const scope = lessonScopeOf(lessonSplitOf("Két leckét kérek: törtek, tizedes törtek.")!.items[0].instructions)!;
  assert.ok(lessonScopeConceptProblem({ id: "c9", term: "Tizedes törtek összeadása" }, scope));
  assert.equal(lessonScopeConceptProblem({ id: "c8", term: "Törtek összeadása" }, scope), undefined);
});

/* PR #832 review (12-11): (1) the split keeps the shared requirements of the count sentence (grade, style); (2) every part carries a
   structured scope that the source station uses to build a map of ONLY that topic — the plan and the coverage gate are measured on it. */

test("review #832: grade and style in the count sentence survive the split, the count and the topic list do not", () => {
  const p = lessonSplitOf("Készíts két tananyagot negyedik osztályosoknak, röviden, gyakorlati szemlélettel (fejszámolás és írásbeli osztás).");
  assert.ok(p);
  for (const item of p.items) {
    for (const keep of ["negyedik osztályosoknak", "röviden", "gyakorlati szemlélettel"]) assert.ok(item.instructions.includes(keep), `${keep} | ${item.instructions}`);
    assert.ok(!/két tananyagot/i.test(item.instructions), item.instructions);
    assert.ok(!item.instructions.includes("(fejszámolás és írásbeli osztás)"), item.instructions);
  }
  const q = lessonSplitOf("Készíts két külön leckét ötödikeseknek, rövid magyarázatokkal: törtek; tizedes törtek.");
  assert.ok(q);
  for (const item of q.items) {
    assert.ok(item.instructions.includes("ötödikeseknek") && item.instructions.includes("rövid magyarázatokkal"), item.instructions);
    assert.ok(!/két külön leckét/i.test(item.instructions), item.instructions);
  }
  // A count sentence with nothing else in it leaves no empty verb behind.
  const r = lessonSplitOf("Két leckét kérek: törtek, tizedes törtek. Ötödikeseknek szól.");
  assert.ok(r);
  assert.ok(r.items[0].instructions.startsWith("Ötödikeseknek szól."), r.items[0].instructions);
});

test("review #832: every split part round-trips to a structured scope (topic, the other topics, index, total)", () => {
  const p = lessonSplitOf("Készíts két külön leckét ötödikeseknek: törtek; tizedes törtek.")!;
  assert.deepEqual(lessonScopeOf(p.items[0].instructions), { index: 1, total: 2, topic: "törtek", others: ["tizedes törtek"] });
  assert.deepEqual(lessonScopeOf(p.items[1].instructions), { index: 2, total: 2, topic: "tizedes törtek", others: ["törtek"] });
  const g = lessonSplitOf("Bontsd két tananyagra a forrást.") ?? lessonSplitOf("Készíts három tananyagot a forrásból.")!;
  assert.deepEqual(lessonScopeOf(g.items[0].instructions), { index: 1, total: g.items.length, topic: undefined, others: [] });
  assert.equal(lessonScopeOf("5. osztályos szinten, röviden."), undefined);
  assert.equal(lessonScopeOf(undefined), undefined);
});

test("review #832: the source station builds the map of the scoped topic only, and refuses a concept of another part", () => {
  const scope = { index: 1, total: 2, topic: "törtek", others: ["tizedes törtek"] };
  const lines = lessonScopeSourceLines(scope).join("\n");
  assert.match(lines, /CSAK.*törtek/);
  assert.match(lines, /tizedes törtek/);
  assert.equal(lessonScopeConceptProblem({ id: "c1", term: "Tizedes törtek" }, scope)?.includes("tizedes törtek"), true);
  assert.equal(lessonScopeConceptProblem({ id: "c2", term: "Számláló" }, scope), undefined);
  assert.equal(lessonScopeConceptProblem({ id: "c3", term: "Tizedes törtek" }, undefined), undefined);
  // The engine wires both into station 1 instead of "every teachable concept of the source".
  const engine = readFileSync(new URL("../server/studio/single-run/engine.ts", import.meta.url), "utf8");
  const station = engine.slice(engine.indexOf("export async function readSourceStation("), engine.indexOf("export type SingleRunInput"));
  assert.match(station, /lessonScopeOf\(instruction\)/);
  assert.match(station, /lessonScopeSourceLines\(/);
  assert.match(station, /lessonScopeConceptProblem\(/);
});

import { splitRunsFromStorage, splitRunsToStorage, splitRunAfterDone, remakeRequestOf, type SplitRun } from "../shared/lesson-split";

test("review #832: a split run keeps its own full sub-request — remake / run switch use it, not the form's original request", () => {
  const long = `${"x".repeat(3900)} EZ A LECKE (2/2): kizárólag ezt a témát dolgozd fel: törtek.`;
  const runs: SplitRun[] = [{ runId: "r1", title: "Törtek", instructions: "A", done: false }, { runId: "r2", title: "Tizedes", instructions: long, done: false }];
  assert.equal(remakeRequestOf(runs, "r2", "Készíts két leckét…"), long, "the full 4000-char sub-request, no 2000-char cut");
  assert.equal(remakeRequestOf(runs, "r9", "eredeti"), "eredeti", "a run outside the split uses the form's request");
  assert.equal(remakeRequestOf([], "r1", ""), undefined);
});

test("review #832: the split run list survives a page reload (session storage round-trip, junk tolerated)", () => {
  const runs: SplitRun[] = [{ runId: "r1", title: "Törtek", instructions: "A", done: true }, { runId: "r2", title: "Tizedes", instructions: "B", done: false }];
  assert.deepEqual(splitRunsFromStorage(splitRunsToStorage(runs)), runs);
  assert.deepEqual(splitRunsFromStorage("nem json"), []);
  assert.deepEqual(splitRunsFromStorage(JSON.stringify([{ runId: 3 }])), []);
  assert.deepEqual(splitRunsFromStorage(null), []);
});

test("review #832: the first finished lesson does not detach the form while the other split runs still run", () => {
  const runs: SplitRun[] = [{ runId: "r1", title: "A", instructions: "a", done: false }, { runId: "r2", title: "B", instructions: "b", done: false }];
  const first = splitRunAfterDone(runs, "r1");
  assert.equal(first.allDone, false);
  assert.equal(first.next, "r2", "the form follows the next unfinished lesson");
  assert.deepEqual(first.runs.map((r) => r.done), [true, false]);
  const second = splitRunAfterDone(first.runs, "r2");
  assert.equal(second.allDone, true);
  assert.equal(second.next, undefined);
  assert.equal(splitRunAfterDone([], "x").allDone, true, "a single (unsplit) run finishes as before");
  const form = readFileSync(new URL("../client/src/components/studio/SourceUploadForm.tsx", import.meta.url), "utf8");
  assert.match(form, /splitRunAfterDone\(/);
  assert.match(form, /remakeRequestOf\(/);
  assert.match(form, /splitRunsFromStorage\(/);
});

test("review #832: a resumed split part replaces its run id in the list; the visual inventory is scoped to the part's topic", () => {
  const form = readFileSync(new URL("../client/src/components/studio/SourceUploadForm.tsx", import.meta.url), "utf8");
  const resume = form.slice(form.indexOf("const resume = useMutation"), form.indexOf("const remakeLock"));
  // The replaced id is the one captured at mutate time (mutation input), not the part selected when the response arrives.
  assert.match(resume, /onSuccess: async \(started, \{ fromRunId \}\)/);
  assert.match(resume, /setSplitRuns\(\(runs\) => runs\.map\(\(x\) => \(x\.runId === fromRunId/);
  assert.match(form, /resume\.mutate\(\{ jobId, fromRunId: runId \}\)/);
  // A closed status-error screen releases the split lock.
  assert.match(form, /onClick=\{\(\) => \{ setRunId\(null\); setSplitRuns\(\[\]\); \}\}>Bezárás/);
  const engine = readFileSync(new URL("../server/studio/single-run/engine.ts", import.meta.url), "utf8");
  const station = engine.slice(engine.indexOf("export async function readSourceStation("), engine.indexOf("export type SingleRunInput"));
  assert.match(station, /visualsOn && scope \?/);
  assert.match(station, /scope \? visuals\.filter\(\(v\) => v\.conceptIds\.length > 0\)/);
});

test("review #832: a style list after the colon is not a topic list — the parts stay generic and keep the style", () => {
  const p = lessonSplitOf("Készíts két leckét a forrásból: rövid, érthető.")!;
  assert.deepEqual(p.items.map((i) => i.title), ["1. lecke", "2. lecke"]);
  for (const item of p.items) assert.match(item.instructions, /rövid, érthető/);
  assert.deepEqual(lessonSplitOf("Készíts két leckét: törtek, tizedes törtek.")!.items.map((i) => i.title), ["Törtek", "Tizedes törtek"], "real topics unchanged");
});

import assert from "node:assert/strict";
import test from "node:test";
import { standardFusionFixture } from "../shared/fixtures/lesson-fusion";
import { GATE_MODES } from "../server/studio/gates/config";
import type { GateResult } from "../server/studio/gates/types";
import { LessonConversation, type ModelClient, type Turn } from "../server/studio/single-run/conversation";
import { runSingleLesson, singleRunSystemPrompt, type SingleRunDeps } from "../server/studio/single-run/engine";
import type { PipelineStore, JobPatch } from "../server/studio/pipeline-store";
import type { MapConcept } from "../server/studio/coverage";

/* docs/specs/2026-12-02-p030-sk2-variety-enforce.md (owner decision 2026-12-02): the variety gate blocks. A lesson that does not
   follow the program-assigned section pattern is not published; the repair round runs before the block. */

const fixture = standardFusionFixture();
const concepts: MapConcept[] = [{ localId: "area", examWeight: "core", term: "terület", definition: "A síkidom által lefedett rész nagysága." }];
const TRANSCRIPT = "A téglalap területe az oldalak szorzata. A terület mértékegysége a négyzetcentiméter.";
const outline = { sections: [{ heading: fixture.sections[0].heading, conceptIds: ["area"], sectionKind: "procedure", plannedBlocks: ["explain", "example", "animate", "recap"], animationSuggestions: [] }], misconceptions: [] };
const MISMATCH = "1. fejezet („Terület”): a kiosztott minta explain,try, a kész blokksor explain,example";

/** The bank answer with mixed quiz formats (as in lesson-variety-paths.test.ts). */
function bankAnswer(prompt: string, experience: unknown) {
  const packet = structuredClone(experience) as { quiz: Array<Record<string, unknown>> };
  const numeric = (q: Record<string, unknown>) => (q.options as string[]).every((o) => /^\d+ cm²$/.test(o));
  if (prompt.includes("KVÍZTÍPUSOK")) packet.quiz = packet.quiz.map((q, i) => ({ ...q, format: i % 2 && numeric(q) ? "number" : "choice" }));
  return packet;
}

function client(requests: string[], author?: object): ModelClient {
  const { experience: _bank, ...teaching } = fixture;
  return {
    model: "claude-opus-5-5",
    async complete(_system, turns: Turn[]) {
      const t = turns.at(-1)!.blocks.map((b) => (b.type === "text" ? b.text : "")).join("\n");
      requests.push(t);
      const station = /(\d)\. ÁLLOMÁS/.exec(t)?.[1] ?? (/A PROGRAM ELLENŐRZÉSE \((.+?)\)/.exec(t)?.[1] ?? "?");
      let json: unknown;
      if (station === "1") json = { title: "Terület", subject: fixture.subject, classroom: fixture.classroom, transcript: TRANSCRIPT,
        concepts: [{ id: "area", term: "terület", definition: "A síkidom által lefedett rész nagysága.", quote: "A téglalap területe az oldalak szorzata.", type: "concept", examWeight: "core", relatedIds: [] }] };
      else if (station === "2" || station === "tananyagterv") json = outline;
      else if (station === "3" || station === "tananyag") json = author ?? teaching;
      else if (station === "4") json = { patches: "nem érvényes ábrafolt" };
      else if (station === "5") json = bankAnswer(t, fixture.experience);
      else if (station === "6" || station === "lektorálás") json = { solutions: [], notes: [], reviewedAll: true };
      else json = {};
      return { text: JSON.stringify(json), model: "claude-opus-5-5", truncated: false, usage: { input: 1000, cachedInput: 600, output: 100 } };
    },
  };
}

function memory() {
  const steps: JobPatch[] = [];
  const lessons: unknown[] = [];
  let published = 0;
  let saved: MapConcept[] | null = null;
  const store = {
    async loadMap(id: string) { return id === "m1" ? { meta: { id: "m1", title: "Terület", subject: fixture.subject, classroom: fixture.classroom, sourceText: TRANSCRIPT, visuals: [] }, concepts: saved ?? concepts } : null; },
    async createJob() { return "job1"; },
    async saveStep(_id: string, patch: JobPatch) { steps.push(structuredClone(patch)); },
    async upsertLesson(_lessonId: string | null, _mapId: string, json: unknown) { lessons.push(structuredClone(json)); return "lesson1"; },
    async publishLesson() { published++; return { htmlFileId: "html1", exportedQuizItems: 3 }; },
    async loadJob() { return null; }, async loadBlockerNotes() { return []; }, async saveNotes() {},
  } as unknown as PipelineStore;
  return { store, steps, lessons, published: () => published, saveConcepts: (c: MapConcept[]) => { saved = c; } };
}

/** Gate stub: `fails(call)` decides per call (0-based) whether the structural check fails. */
function stubGate(fails: (call: number) => boolean, extra: string[] = []) {
  let calls = 0;
  const gate = (): GateResult => {
    const bad = fails(calls++);
    return { gate: "variety", ok: !bad, problems: [...(bad ? [MISMATCH] : []), ...extra], metrics: { checkedSections: 1, mismatchedSections: bad ? 1 : 0 } };
  };
  return { gate, calls: () => calls };
}

function run(mem: ReturnType<typeof memory>, requests: string[], extra: Partial<SingleRunDeps> & Record<string, unknown>, author?: object) {
  const c = client(requests, author);
  const deps = {
    conversation: new LessonConversation(singleRunSystemPrompt(), c, null),
    fresh: (system: string) => new LessonConversation(system, c, null),
    store: mem.store,
    async saveMap(map: { concepts: Array<{ id: string; examWeight: "core"; term: string; definition: string; quote?: string }> }) { mem.saveConcepts(map.concepts.map((x) => ({ localId: x.id, examWeight: x.examWeight, term: x.term, definition: x.definition, quote: x.quote }))); return "m1"; },
    lessonVariety: true,
    ...extra,
  } as unknown as SingleRunDeps;
  return runSingleLesson({ files: [{ name: "f.txt", kind: "text" as const, content: TRANSCRIPT }], ownerId: "u1" }, deps);
}

const lastOutput = (mem: ReturnType<typeof memory>) => mem.steps.at(-1)!.output as Record<string, unknown>;
const varietyRows = (mem: ReturnType<typeof memory>) => ((lastOutput(mem) as { telemetry?: { gateResults?: Array<{ gate: string; mode: string; ok: boolean }> } }).telemetry?.gateResults ?? []).filter((r) => r.gate === "variety");
const varietyFixRequests = (requests: string[]) => requests.filter((r) => r.startsWith("A PROGRAM ELLENŐRZÉSE (tananyag)") && r.includes("Változatossági kapu:"));

test("SK2-ENFORCE R1: the variety gate's default mode is enforce", () => {
  assert.equal(GATE_MODES.variety, "enforce");
});

test("SK2-ENFORCE R2/R3: a monotonous lesson (never follows the pattern) is NOT published — the repair round ran before the stop", async () => {
  const mem = memory();
  const requests: string[] = [];
  const stub = stubGate(() => true);
  await assert.rejects(run(mem, requests, { varietyGate: stub.gate }));
  assert.equal(mem.published(), 0, "no publication");
  assert.ok(varietyFixRequests(requests).length >= 1, "at least one repair round named the variety problem before the stop");
  assert.ok(varietyFixRequests(requests)[0].includes(MISMATCH));
});

test("SK2-ENFORCE R2: the repair round fixes the lesson → published, gate row in enforce mode, ok", async () => {
  const mem = memory();
  const requests: string[] = [];
  const stub = stubGate((call) => call === 0);
  await run(mem, requests, { varietyGate: stub.gate });
  assert.equal(mem.published(), 1);
  assert.equal(varietyFixRequests(requests).length, 1, "exactly one repair round for the variety problem");
  const rows = varietyRows(mem);
  assert.equal(rows.length, 1, "one variety gate row");
  assert.deepEqual([rows[0].mode, rows[0].ok], ["enforce", true]);
});

test("SK2-ENFORCE R3: failing only at the pre-publication check → gateStop, lesson saved as a draft, no publication", async () => {
  const mem = memory();
  const requests: string[] = [];
  const stub = stubGate((call) => call > 0);
  await assert.rejects(run(mem, requests, { varietyGate: stub.gate }), /változatossági kapu/);
  assert.equal(mem.published(), 0);
  assert.ok(mem.lessons.length >= 1, "the lesson is saved (draft)");
  const stop = (lastOutput(mem) as { gateStop?: { gate?: string; problems?: string[] } }).gateStop;
  assert.equal(stop?.gate, "variety");
  assert.deepEqual(stop?.problems, [MISMATCH]);
});

test("SK2-ENFORCE R3: signal lines (jelzés:) never block", async () => {
  const mem = memory();
  const requests: string[] = [];
  const stub = stubGate(() => false, ["jelzés: a try-arány 0/1 (< 1/3)"]);
  await run(mem, requests, { varietyGate: stub.gate });
  assert.equal(mem.published(), 1);
  assert.equal(varietyFixRequests(requests).length, 0);
});

test("SK2-ENFORCE R4: report override keeps the old behaviour — measured, published, no extra repair request", async () => {
  const mem = memory();
  const requests: string[] = [];
  const stub = stubGate(() => true);
  await run(mem, requests, { varietyGate: stub.gate, gateModes: { variety: "report" } });
  assert.equal(mem.published(), 1);
  assert.equal(varietyFixRequests(requests).length, 0);
  const rows = varietyRows(mem);
  assert.deepEqual(rows.map((r) => [r.mode, r.ok]), [["report", false]]);
});

test("SK2-ENFORCE R5: a throwing gate does not stop the run", async () => {
  const mem = memory();
  const requests: string[] = [];
  await run(mem, requests, { varietyGate: () => { throw new Error("bumm"); } });
  assert.equal(mem.published(), 1);
});

/* 2026-12-06 measurement (spec: "Mérés a kapcsolás előtt"): the REAL gate, no stub. For this one-section outline the program assigns
   explain,example,animate,try,check,recap (tryKind dragSort); the plain fixture (explain,example,animate,recap) is the monotonous case. */
function variedAuthor(): object {
  const { experience: _bank, ...teaching } = fixture;
  const blocks = teaching.sections[0].blocks;
  const check = { kind: "check", question: "Mi a terület mértékegysége?", options: ["négyzetcentiméter", "centiméter"], correctIndex: 0, feedbackPerOption: ["Igen.", "Ez hosszúság."], coversConceptIds: ["area"] };
  const sort = { kind: "try", tryKind: "dragSort", spec: { items: ["mérés", "szorzás"], correctOrder: ["mérés", "szorzás"] }, coversConceptIds: ["area"] };
  return { ...teaching, sections: [{ ...teaching.sections[0], blocks: [...blocks.slice(0, -1), sort, check, ...blocks.slice(-1)] }] };
}

test("SK2-ENFORCE real gate: a varied lesson that follows the assigned pattern is published with no variety repair round", async () => {
  const mem = memory();
  const requests: string[] = [];
  await run(mem, requests, {}, variedAuthor());
  assert.equal(mem.published(), 1);
  assert.equal(varietyFixRequests(requests).length, 0, "no variety repair round for a varied lesson");
  assert.deepEqual(varietyRows(mem).map((r) => [r.mode, r.ok]), [["enforce", true]]);
});

test("SK2-ENFORCE real gate: the monotonous lesson gets a variety repair round with the real mismatch, then is not published", async () => {
  const mem = memory();
  const requests: string[] = [];
  // The repair rounds are exhausted at the author station (the stub client never fixes it) → the run stops before publication.
  await assert.rejects(run(mem, requests, {}), /változatossági kapu/i);
  assert.equal(mem.published(), 0);
  const fixes = varietyFixRequests(requests);
  assert.ok(fixes.length >= 1, "the repair round ran before the stop");
  assert.ok(fixes[0].includes("a kiosztott minta explain,example,animate,try,check,recap, a kész blokksor explain,example,animate,recap"), fixes[0].slice(0, 400));
});

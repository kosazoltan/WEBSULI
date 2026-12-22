import test from "node:test";
import assert from "node:assert/strict";
import { standardFusionFixture } from "../shared/fixtures/lesson-fusion";
import { LessonConversation, type ModelClient, type Turn } from "../server/studio/single-run/conversation";
import { runSingleLesson, SingleRunError, singleRunSystemPrompt, type SingleRunDeps, type SingleRunMap } from "../server/studio/single-run/engine";
import { explicitClassroomOf } from "../server/studio/source-corrections";
import type { PipelineStore } from "../server/studio/pipeline-store";

/* docs/specs/2026-12-07-egyfutas-evfolyam-keres-kapu.md: when the owner's request names a grade explicitly („2. osztályos …”,
   „7.-eseknek”), the single-run engine must not let the map (source list, catalog match), the lesson or the published card drift
   from it. Measured before the fix: the source station took the model's classroom as-is (engine.ts:466 only checked 0–12), the
   map path ignored the request, and the published classroom was the author model's value. 0 USD: scripted model, no paid call. */

const fixture = standardFusionFixture();
const TRANSCRIPT = "A téglalap területe az oldalak szorzata. A terület mértékegysége a négyzetcentiméter.";
const CONCEPT = { id: "area", term: "terület", definition: "A síkidom által lefedett rész nagysága.", quote: "A téglalap területe az oldalak szorzata.", type: "concept", examWeight: "core", relatedIds: [] };
const outline = { sections: [{ heading: fixture.sections[0].heading, conceptIds: ["area"], plannedBlocks: ["explain", "example", "animate", "recap"], animationSuggestions: [] }], misconceptions: [] };

function lastUserText(turns: Turn[]): string {
  return turns.at(-1)!.blocks.map((b) => (b.type === "text" ? b.text : "")).join("\n");
}

/** Scripted single model: station 1 answers with `sourceClassroom` (undefined → the field is omitted). */
function scriptedClient(sourceClassroom: number | undefined): ModelClient & { calls: string[] } {
  const calls: string[] = [];
  const { experience: _bank, ...teaching } = fixture;
  return {
    model: "claude-opus-5-5", calls,
    async complete(_system, turns) {
      const t = lastUserText(turns);
      const station = /(\d)\. ÁLLOMÁS/.exec(t)?.[1] ?? (/A PROGRAM ELLENŐRZÉSE \((.+?)\)/.exec(t)?.[1] ?? "?");
      calls.push(station);
      let json: unknown = {};
      if (station === "1" || station === "forrás és tudásbank") json = { title: "Terület", subject: fixture.subject, ...(sourceClassroom !== undefined ? { classroom: sourceClassroom } : {}), transcript: TRANSCRIPT, concepts: [CONCEPT] };
      else if (station === "2") json = outline;
      else if (station === "3") json = teaching; // the author keeps the fixture's own classroom (7)
      else if (station === "4") json = { patches: "nem érvényes ábrafolt" };
      else if (station === "5") json = structuredClone(fixture.experience);
      else if (station === "6" || station === "lektorálás") json = { solutions: [], notes: [], reviewedAll: true, ownerRequest: { met: true, unmet: [] } };
      return { text: JSON.stringify(json), model: "claude-opus-5-5", truncated: false, usage: { input: 1000, cachedInput: 600, output: 100 } };
    },
  };
}

/** In-memory store: the loaded map carries the SAVED map's classroom (or `existingClassroom` for the map path). */
function harness(client: ModelClient, existingClassroom?: number) {
  const maps: SingleRunMap[] = [];
  const logs: string[] = [];
  let published: { classroom?: number } | null = null;
  let lesson: { classroom?: number } | null = null;
  let jobs = 0;
  const store = {
    async loadMap(id: string) {
      if (id !== "m1") return null;
      const saved = maps.at(-1);
      return { meta: { id: "m1", title: "Terület", subject: fixture.subject, classroom: saved ? saved.classroom : existingClassroom ?? fixture.classroom, sourceText: TRANSCRIPT, visuals: [] },
        concepts: [{ localId: "area", examWeight: "core", term: CONCEPT.term, definition: CONCEPT.definition, quote: CONCEPT.quote }] };
    },
    async createJob() { jobs++; return "job1"; },
    async saveStep() {},
    async upsertLesson(_lessonId: string | null, _mapId: string, json: unknown) { lesson = json as { classroom?: number }; return "lesson1"; },
    async publishLesson(request: { classroom?: number; explicitClassroom?: boolean }) { published = request; return { htmlFileId: "html1", exportedQuizItems: 3 }; },
    async loadJob() { return null; }, async loadBlockerNotes() { return []; }, async saveNotes() {},
  } as unknown as PipelineStore;
  const deps: SingleRunDeps = {
    conversation: new LessonConversation(singleRunSystemPrompt(), client, null),
    fresh: (system) => new LessonConversation(system, client, null),
    store,
    async saveMap(map) { maps.push(map); return "m1"; },
    log: (m) => logs.push(m),
  };
  return { deps, maps, logs, published: () => published, lesson: () => lesson, jobs: () => jobs };
}

const FILES = [{ name: "forras.txt", kind: "text" as const, content: TRANSCRIPT }];

// PR #881 review (sourcery, 12-11): a grade governed by „ne” is rejected like one governed by „nem”.
test("request recognition: a grade rejected with „ne” is not selected", () => {
  assert.equal(explicitClassroomOf("A 3.-osoknak, ne a 7.-eseknek"), 3);
  assert.equal(explicitClassroomOf("ne a 7. osztálynak, hanem az 5. osztálynak"), 5);
  assert.equal(explicitClassroomOf("hanem a 7.-eseknek"), 7, "„hanem” is not a negation");
});

// PR #881 review (sourcery, 12-11): converting a legacy grade-0 material with an explicit grade puts the grade on the card.
test("explicit grade request → publishLesson is told the grade is explicit; no grade → not explicit", async () => {
  const run = harness(scriptedClient(3));
  await runSingleLesson({ files: FILES, ownerId: "u1", instruction: "2. osztályos gyerekeknek készíts gyakorló leckét a 10-es átlépésről." }, run.deps);
  assert.equal((run.published() as { explicitClassroom?: boolean } | undefined)?.explicitClassroom, true);
  const plain = harness(scriptedClient(3));
  await runSingleLesson({ files: FILES, ownerId: "u1", instruction: "Rövid, áttekinthető tananyag legyen." }, plain.deps);
  assert.notEqual((plain.published() as { explicitClassroom?: boolean } | undefined)?.explicitClassroom, true);
});

test("request recognition: the measured owner phrasings give the grade, a school mark does not", () => {
  assert.equal(explicitClassroomOf("2. osztályos gyerekeknek készíts gyakorló leckét a 10-es átlépésről"), 2);
  assert.equal(explicitClassroomOf("Készíts leckét a 7.-eseknek a feltöltött füzetoldalakból"), 7);
  assert.equal(explicitClassroomOf("a 3.-osoknak szóló összefoglaló"), 3);
  assert.equal(explicitClassroomOf("Rövid, áttekinthető tananyag legyen."), undefined);
  assert.equal(explicitClassroomOf("nehezebb feladatokat az 5-ösöknek"), undefined, "a bare „5-ösöknek” may be a school mark");
});

test("„2. osztályos …” request, the source model says 3 → the map and the published lesson are grade 2, without a fix turn", async () => {
  const client = scriptedClient(3);
  const run = harness(client);
  await runSingleLesson({ files: FILES, ownerId: "u1", instruction: "2. osztályos gyerekeknek készíts gyakorló leckét a 10-es átlépésről." }, run.deps);
  assert.equal(run.maps[0]?.classroom, 2, "the saved map (source list, catalog match) carries the requested grade");
  assert.equal(run.published()?.classroom, 2, "the published card carries the requested grade");
  assert.equal(run.lesson()?.classroom, 2, "the stored lesson carries the requested grade");
  assert.ok(!client.calls.includes("forrás és tudásbank"), "no paid fix turn for the grade: " + JSON.stringify(client.calls));
  assert.ok(run.logs.some((l) => l.includes("Évfolyam") && l.includes("2.")), run.logs.filter((l) => /vfolyam/.test(l)).join("\n"));
});

test("„7.-eseknek” request → grade 7 on the map and the lesson, even when the source model says 5", async () => {
  const client = scriptedClient(5);
  const run = harness(client);
  await runSingleLesson({ files: FILES, ownerId: "u1", instruction: "Készíts leckét a 7.-eseknek a feltöltött füzetoldalakból." }, run.deps);
  assert.equal(run.maps[0]?.classroom, 7);
  assert.equal(run.published()?.classroom, 7);
});

test("requested grade and a missing model classroom → the requested grade, no fix turn", async () => {
  const client = scriptedClient(undefined);
  const run = harness(client);
  await runSingleLesson({ files: FILES, ownerId: "u1", instruction: "2. osztályos szinten, röviden." }, run.deps);
  assert.equal(run.maps[0]?.classroom, 2);
  assert.ok(!client.calls.includes("forrás és tudásbank"), JSON.stringify(client.calls));
});

test("no grade in the request → unchanged: the model's classroom stays and the run does not stop", async () => {
  const client = scriptedClient(3);
  const run = harness(client);
  const result = await runSingleLesson({ files: FILES, ownerId: "u1", instruction: "Rövid, áttekinthető tananyag legyen." }, run.deps);
  assert.equal(result.htmlFileId, "html1");
  assert.equal(run.maps[0]?.classroom, 3, "the source model's grade is kept");
  assert.equal(run.published()?.classroom, fixture.classroom, "the author's classroom is not overridden");
});

test("existing map of grade 3 + „2. osztályos” request → stops with a clear Hungarian reason before any model call or job", async () => {
  const client = scriptedClient(3);
  const run = harness(client, 3);
  await assert.rejects(runSingleLesson({ files: [], mapId: "m1", ownerId: "u1", instruction: "2. osztályos szinten készüljön." }, run.deps),
    (e: unknown) => e instanceof SingleRunError && e.station === "évfolyam" && /2\. osztály/.test(e.message) && /3\. osztály/.test(e.message));
  assert.deepEqual(client.calls, [], "no model call");
  assert.equal(run.jobs(), 0, "no job is created");
  assert.equal(run.published(), null);
});

test("existing map of the requested grade → runs; the author's different classroom is corrected at publish", async () => {
  const client = scriptedClient(2);
  const run = harness(client, 2);
  await runSingleLesson({ files: [], mapId: "m1", ownerId: "u1", instruction: "2. osztályos szinten készüljön." }, run.deps);
  assert.equal(run.published()?.classroom, 2, "the author model said 7; the requested grade wins");
  assert.equal(run.lesson()?.classroom, 2);
});

test("existing map without a grade in the request → unchanged (no stop)", async () => {
  const client = scriptedClient(3);
  const run = harness(client, 3);
  const result = await runSingleLesson({ files: [], mapId: "m1", ownerId: "u1" }, run.deps);
  assert.equal(result.htmlFileId, "html1");
});

test("Új kódos és korábbi videós döntés közzététele, átalakítás jelölés nélkül", async () => {
  for (const [options, video, code] of [
    [{ newStudioVideo: true }, true, false],
    [{ newStudioCode: true }, false, true],
    [{}, false, false],
    [{ newStudioVideo: true, targetHtmlFileId: "legacy", targetBaseline: "original" }, false, false],
    [{ newStudioCode: true, targetHtmlFileId: "legacy", targetBaseline: "original" }, false, false],
  ] as const) {
    const run = harness(scriptedClient(3));
    await runSingleLesson({ files: FILES, ownerId: "u1", ...options }, run.deps);
    const published = run.published() as { newStudioVideo?: boolean; newStudioCode?: boolean } | undefined;
    assert.ok(published);
    assert.equal(published.newStudioVideo === true, video);
    assert.equal(published.newStudioCode === true, code);
  }
});

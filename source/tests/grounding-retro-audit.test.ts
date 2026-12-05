import assert from "node:assert/strict";
import test from "node:test";

import {
  auditLesson,
  loadPublishedLessons,
  renderSummaryMd,
  summarizeAudit,
  type AuditQuery,
  type LessonAuditInput,
} from "../server/studio/grounding-retro-audit";

/**
 * GROUNDING-RETRO-AUDIT (docs/specs/2026-12-05-grounding-retro-audit.md): today's coverage/grounding gate re-run on every
 * published lesson, read-only, without any model call. The fixture reproduces the 2dc12886 case: a geometry map, a lesson
 * that teaches place value and still carries the geometry labels.
 */

const GEOMETRY_MAP = [
  { localId: "C01", examWeight: "core" as const, term: "Háromszög területe" },
  { localId: "C02", examWeight: "core" as const, term: "Kör kerülete" },
];

function explain(text: string, ids: string[]) {
  return { kind: "explain", text, depth: "core", readAloud: true, coversConceptIds: ids };
}

function check(question: string, ids: string[]) {
  return { kind: "check", question, options: ["1", "2", "3"], correctIndex: 0, explanation: "Mert.", coversConceptIds: ids };
}

function input(over: Partial<LessonAuditInput> & { json: unknown }): LessonAuditInput {
  return {
    lessonId: "lesson-1",
    htmlFileId: "file-1",
    fileTitle: "Teszt lecke",
    fileClassroom: 7,
    mapId: "map-1",
    mapTitle: "Térkép",
    mapClassroom: 7,
    mapSubject: "Matematika",
    publishedAt: "2026-09-06T09:22:00.000Z",
    views: 0,
    attempts: 0,
    concepts: GEOMETRY_MAP,
    ...over,
  };
}

const KRISTOF_LIKE = {
  title: "Kristóf Matek – Összefoglaló lecke",
  subject: "Matematika",
  classroom: 4,
  mapId: "map-1",
  sourceOnly: true,
  misconceptions: [],
  sections: [
    { heading: "Természetes számok és helyiérték", probaEnabled: true, blocks: [
      explain("A helyiérték megmutatja, hogy egy számjegy hányszor ér egyest, tízest vagy százast.", ["C01"]),
      check("Mennyit ér a 3 a 352-ben?", ["C01"]),
    ] },
    { heading: "Összeadás írásban", probaEnabled: true, blocks: [
      explain("Írásbeli összeadásnál az egyesekkel kezdünk, és átvisszük a maradékot.", ["C02"]),
    ] },
  ],
};

const CLEAN = {
  title: "Síkidomok",
  subject: "Matematika",
  classroom: 7,
  mapId: "map-1",
  sourceOnly: true,
  misconceptions: [],
  sections: [
    { heading: "Háromszög", probaEnabled: false, blocks: [
      explain("A háromszög területe az alap és a hozzá tartozó magasság szorzatának a fele.", ["C01"]),
    ] },
    { heading: "Kör", probaEnabled: false, blocks: [
      explain("A kör kerülete az átmérő és a pí szorzata: K = d·π.", ["C02"]),
    ] },
  ],
};

test("a Kristóf-type lesson (labels not backed by the block text) fails as CIMKE_HAMIS with a grade mismatch", () => {
  const row = auditLesson(input({ json: KRISTOF_LIKE, fileClassroom: 4 }));
  assert.equal(row.verdict, "fail");
  assert.ok(row.categories.includes("CIMKE_HAMIS"), row.categories.join(","));
  assert.ok(row.categories.includes("EVFOLYAM_ELTERES"));
  assert.equal(row.gate.ok, false);
  assert.equal(row.grounding.measurable, 3);
  assert.equal(row.grounding.ungrounded, 3);
  assert.equal(row.grounding.ratio, 0);
  assert.equal(row.lessonClassroom, 4);
  assert.equal(row.mapClassroom, 7);
});

test("a lesson whose labels are backed by its text passes the gate and is never a label failure", () => {
  const row = auditLesson(input({ json: CLEAN }));
  assert.equal(row.gate.ok, true, row.gate.reasons.join(" | "));
  assert.equal(row.grounding.ratio, 1);
  assert.ok(!row.categories.includes("CIMKE_HAMIS"));
  assert.ok(!row.categories.includes("CIMKE_RESZBEN"));
  assert.ok(!row.categories.includes("EVFOLYAM_ELTERES"));
  assert.equal(row.hasBank, false);
  assert.ok(row.categories.includes("NINCS_BANK"));
  assert.notEqual(row.verdict, "fail");
});

test("per-chapter question counts flag Próba sections with fewer than 5 checks", () => {
  const row = auditLesson(input({ json: KRISTOF_LIKE }));
  assert.deepEqual(row.sectionQuestions.map((s) => [s.checks, s.bankQuiz, s.low]), [[1, 0, true], [0, 0, true]]);
  assert.ok(row.categories.includes("PROBA_KEVES_KERDES"));
});

test("partially grounded labels are CIMKE_RESZBEN, an empty map is FEDETTSEG", () => {
  const mixed = { ...CLEAN, sections: [CLEAN.sections[0], KRISTOF_LIKE.sections[1], { ...CLEAN.sections[1] }] };
  const partial = auditLesson(input({ json: mixed }));
  assert.ok(partial.categories.includes("CIMKE_RESZBEN"), partial.categories.join(","));
  const ratio = partial.grounding.ratio ?? -1;
  assert.ok(ratio > 0.5 && ratio < 1, String(ratio));
  const empty = auditLesson(input({ json: CLEAN, concepts: [] }));
  assert.ok(empty.categories.includes("FEDETTSEG"));
  assert.equal(empty.verdict, "fail");
});

test("a card-only grade difference is KARTYA_EVFOLYAM (report), not a lesson-vs-map failure", () => {
  const row = auditLesson(input({ json: CLEAN, fileClassroom: 0 }));
  assert.ok(row.categories.includes("KARTYA_EVFOLYAM"));
  assert.ok(!row.categories.includes("EVFOLYAM_ELTERES"));
  assert.notEqual(row.verdict, "fail");
});

test("an unparseable lesson JSON is reported, not thrown", () => {
  const row = auditLesson(input({ json: { title: "x" } }));
  assert.equal(row.verdict, "fail");
  assert.ok(row.categories.includes("SEMA_HIBA"));
});

test("loadPublishedLessons runs inside a READ ONLY transaction, rolls back and never writes", async () => {
  const calls: string[] = [];
  const query: AuditQuery = async (text) => {
    calls.push(text);
    if (/from\s+lessons/i.test(text)) {
      return { rows: [{ lesson_id: "lesson-1", html_file_id: "file-1", file_title: "T", file_classroom: 4, map_id: "map-1",
        map_title: "M", map_classroom: 7, map_subject: "Matematika", published_at: new Date("2026-09-06T09:22:00Z"),
        json: KRISTOF_LIKE, views: "12", attempts: "3", coverage: { core: { total: 2, covered: 2, ratio: 1 }, supporting: { total: 0, covered: 0, ratio: 1 } } }] };
    }
    if (/from\s+km_concepts/i.test(text)) {
      return { rows: [{ map_id: "map-1", local_id: "C02", exam_weight: "core", term: "Kör kerülete", definition: "d", quote: "q", id: "u2", created_at: new Date("2026-09-06T09:00:00Z"), updated_at: new Date("2026-10-01T00:00:00Z") },
        { map_id: "map-1", local_id: "C01", exam_weight: "core", term: "Háromszög területe", definition: "d", quote: "q", id: "u1", created_at: new Date("2026-09-06T09:00:00Z"), updated_at: new Date("2026-09-06T09:00:00Z") }] };
    }
    return { rows: [] };
  };
  const rows = await loadPublishedLessons(query);
  assert.match(calls[0], /^begin\s+(transaction\s+)?read\s+only/i);
  assert.match(calls.at(-1)!, /^rollback/i);
  assert.ok(calls.every((c) => !/\b(insert|update|delete|alter|drop|truncate)\b/i.test(c)), calls.join("\n"));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].views, 12);
  assert.equal(rows[0].attempts, 3);
  assert.deepEqual(rows[0].concepts.map((c) => c.localId), ["C01", "C02"]);
  assert.equal(rows[0].publishedAt, "2026-09-06T09:22:00.000Z");
  assert.equal(rows[0].conceptsChangedAfterPublish, 1);
  const audited = auditLesson(rows[0]);
  assert.deepEqual(audited.storedCoverage, { core: 1, supporting: 1 });
  assert.equal(audited.conceptsChangedAfterPublish, 1);
});

test("loadPublishedLessons rolls back even when a query fails", async () => {
  const calls: string[] = [];
  const query: AuditQuery = async (text) => {
    calls.push(text);
    if (/from\s+lessons/i.test(text)) throw new Error("boom");
    return { rows: [] };
  };
  await assert.rejects(loadPublishedLessons(query), /boom/);
  assert.match(calls.at(-1)!, /^rollback/i);
});

test("the summary counts verdicts and categories, ranks the worst first and stays under 10 KB", () => {
  const rows = [
    auditLesson(input({ json: KRISTOF_LIKE, lessonId: "bad", views: 40 })),
    auditLesson(input({ json: CLEAN, lessonId: "ok" })),
  ];
  const many = Array.from({ length: 300 }, (_, i) => auditLesson(input({ json: KRISTOF_LIKE, lessonId: `l${i}`, fileTitle: `Lecke ${i} `.repeat(8) })));
  const summary = summarizeAudit(rows);
  assert.equal(summary.total, 2);
  assert.equal(summary.verdicts.fail, 1);
  assert.equal(summary.categories.CIMKE_HAMIS, 1);
  assert.equal(summary.worst[0].lessonId, "bad");
  const md = renderSummaryMd(summarizeAudit(many), { generatedAt: "2026-12-05T12:00:00Z" });
  assert.ok(Buffer.byteLength(md, "utf8") <= 10 * 1024, `${Buffer.byteLength(md, "utf8")} bytes`);
  assert.match(md, /CIMKE_HAMIS/);
});

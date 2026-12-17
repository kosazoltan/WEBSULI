import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { summarizeResult, summaryCounts } from "../client/src/lesson-runtime/resultSummary";
import { LESSON_LIST_HREF, materialHref, pickNextLesson } from "../client/src/lib/next-lesson";

/* MOBIL-EREDMENY-UTJA (docs/specs/2026-12-06-mobil-eredmeny-utja.md): readable result summary + next-lesson choice. */

test("the summary counts right / partial / wrong answers and lists the mistakes in round order", () => {
  const summary = summarizeResult([
    { id: "q1", sectionIndex: 0, state: "right" },
    { id: "q2", sectionIndex: 0, state: "wrong" },
    { id: "q3", sectionIndex: 1, state: "partial" },
    { id: "q4", sectionIndex: 1, state: "right" },
    { id: "q5", sectionIndex: 1, state: "wrong" },
  ], ["Az alap", "A magasság"]);
  assert.equal(summary.total, 5);
  assert.equal(summary.right, 2);
  assert.equal(summary.partial, 1);
  assert.equal(summary.wrong, 2);
  assert.deepEqual(summary.mistakeIds, ["q2", "q3", "q5"]);
});

test("the summary breaks the result down per chapter, in chapter order, skipping chapters without questions", () => {
  const summary = summarizeResult([
    { id: "a", sectionIndex: 2, state: "right" },
    { id: "b", sectionIndex: 0, state: "wrong" },
    { id: "c", sectionIndex: 2, state: "partial" },
    { id: "d", sectionIndex: 0, state: "right" },
  ], ["Első fejezet", "Második fejezet", "Harmadik fejezet"]);
  assert.deepEqual(summary.chapters, [
    { index: 0, heading: "Első fejezet", right: 1, total: 2 },
    { index: 2, heading: "Harmadik fejezet", right: 1, total: 2 },
  ]);
});

test("a chapter index without a heading still gets a readable name", () => {
  const summary = summarizeResult([{ id: "a", sectionIndex: 3, state: "right" }], ["Egy"]);
  assert.deepEqual(summary.chapters, [{ index: 3, heading: "4. fejezet", right: 1, total: 1 }]);
});

test("the count line is plain Hungarian and leaves out empty buckets", () => {
  assert.equal(summaryCounts({ right: 3, partial: 0, wrong: 2 }), "3 jó · 2 rossz válasz");
  assert.equal(summaryCounts({ right: 3, partial: 1, wrong: 0 }), "3 jó · 1 részben jó válasz");
  assert.equal(summaryCounts({ right: 4, partial: 0, wrong: 0 }), "4 jó válasz");
  assert.equal(summaryCounts({ right: 0, partial: 0, wrong: 2 }), "0 jó · 2 rossz válasz");
});

const files = [
  { id: "m3-old", classroom: 3, subject: "matematika", createdAt: "2026-01-01" },
  { id: "m3-a", classroom: 3, subject: "matematika", createdAt: "2026-02-01", curriculum: { pos: 0.30, label: "a" } },
  { id: "h3-a", classroom: 3, subject: "magyar-nyelvtan", createdAt: "2026-02-01", curriculum: { pos: 0.31, label: "h" } },
  { id: "m4-a", classroom: 4, subject: "matematika", createdAt: "2026-02-01", curriculum: { pos: 0.32, label: "m4" } },
  { id: "m3-b", classroom: 3, subject: "matematika", contentType: "pdf", createdAt: "2026-02-01", curriculum: { pos: 0.35, label: "b" } },
  { id: "x3-a", classroom: 3, subject: null, createdAt: "2026-02-02" },
  { id: "x3-b", classroom: 3, subject: "ismeretlen-kulcs", createdAt: "2026-02-01" },
];

test("the next lesson is the next material of the same grade AND subject in the curriculum order", () => {
  assert.equal(pickNextLesson(files, "m3-a", 0.3)?.id, "m3-b");
  assert.equal(pickNextLesson(files, "m3-b", 0.3)?.id, "m3-old");
});

test("the last material of a grade + subject has no next lesson; an unknown id neither", () => {
  assert.equal(pickNextLesson(files, "m3-old", 0.3), null);
  assert.equal(pickNextLesson(files, "h3-a", 0.3), null);
  assert.equal(pickNextLesson(files, "nincs", 0.3), null);
});

test("materials without a known subject form one group (the home page's \"Egyéb\")", () => {
  assert.equal(pickNextLesson(files, "x3-a", 0.3)?.id, "x3-b");
});

test("the link opens a lesson in the player and a PDF in the PDF viewer; the fallback is the lesson list", () => {
  assert.equal(materialHref({ id: "m3-a" }), "/preview/m3-a");
  assert.equal(materialHref({ id: "m3-b", contentType: "pdf" }), "/materials/pdf/m3-b");
  assert.equal(LESSON_LIST_HREF, "/");
});

test("the guest sign-in line hides for a signed-in player (the /belepes session sets no req.user, so /api/auth/user stays null)", () => {
  const src = readFileSync(new URL("../client/src/lesson-runtime/LessonExperienceView.tsx", import.meta.url), "utf8");
  assert.match(src, /usePlayer\(\)/);
  assert.match(src, /\{guest && !player && !playerLoading && <p className="fusion-result-login">/);
});

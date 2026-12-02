import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { buildLessonExperience } from "../server/studio/experience-builder";
import { glossaryEntrySchema, LESSON_GLOSSARY_MAX, mergeLessonGlossary, normalizeGlossaryTerm } from "../shared/lesson-experience";
import { lessonSchema } from "../shared/lesson-schema";
import { standardFusionFixture } from "../shared/fixtures/lesson-fusion";
import { describeWorkflowError } from "../shared/workflow-error";
import { workflowDefinition, type WorkflowView } from "../shared/lesson-workflow";
import { WorkflowGraph } from "../client/src/components/studio/WorkflowGraph";

// Spec docs/specs/2026-12-01-gyartas-glosszarium-100.md: run 98f6fe19 / 0118bf2f stopped at the bank step — 15 packets,
// 126 glossary entries (109 after the exact-pair filter) > max(100), raw Zod JSON on the owner's phone.

(globalThis as { React?: typeof React }).React = React;

const entry = (word: string, translation = `${word} (hu)`) => ({ word, translation, partOfSpeech: "főnév", example: `This is ${word}.`, exampleTranslation: `Ez ${translation}.` });

/** The exact error text stored in the live run snapshot (visit.error and run.error). */
const LIVE_ERROR = JSON.stringify([{ code: "too_big", maximum: 100, type: "array", inclusive: true, exact: false,
  message: "Array must contain at most 100 element(s)", path: ["glossary"] }], null, 2);

test("normalizeGlossaryTerm folds case, spacing and trailing punctuation", () => {
  assert.equal(normalizeGlossaryTerm("  Hello!  "), "hello");
  assert.equal(normalizeGlossaryTerm("HELLO"), "hello");
  assert.equal(normalizeGlossaryTerm("ice   cream."), "ice cream");
  assert.notEqual(normalizeGlossaryTerm("ice cream"), normalizeGlossaryTerm("icecream"));
});

test("mergeLessonGlossary dedupes by normalized term and caps deterministically, every chapter represented", () => {
  const packets = Array.from({ length: 15 }, (_, s) => [
    ...Array.from({ length: 8 }, (_, k) => entry(`s${s}w${k}`)),
    entry(s % 2 ? "Hello" : "hello!"),
  ]);
  const total = packets.flat().length; // 135
  const merged = mergeLessonGlossary(packets);
  assert.equal(total, 135);
  assert.equal(merged.duplicates, 14, "one shared word, 15 occurrences → 14 duplicates");
  assert.equal(merged.glossary.length, LESSON_GLOSSARY_MAX);
  assert.equal(merged.dropped, 121 - LESSON_GLOSSARY_MAX);
  const keys = merged.glossary.map(g => normalizeGlossaryTerm(g.word));
  assert.equal(new Set(keys).size, keys.length, "no normalized duplicate");
  for (let s = 0; s < 15; s++) assert.ok(keys.some(k => k.startsWith(`s${s}w`)), `chapter ${s + 1} kept`);
  // order: chapter order, then occurrence order inside the chapter
  const chapterOf = (w: string) => /^s(\d+)w/.exec(w) ? Number(/^s(\d+)w/.exec(w)![1]) : 0;
  const chapters = merged.glossary.map(g => chapterOf(g.word));
  assert.deepEqual(chapters, [...chapters].sort((a, b) => a - b));
  assert.deepEqual(mergeLessonGlossary(packets), merged, "deterministic");
  assert.ok(merged.glossary.every(g => glossaryEntrySchema.safeParse(g).success));
});

test("mergeLessonGlossary leaves a short glossary untouched", () => {
  const packets = [[entry("water"), entry("light")], [entry("Water"), entry("leaf")]];
  const merged = mergeLessonGlossary(packets);
  assert.deepEqual(merged.glossary.map(g => g.word), ["water", "light", "leaf"]);
  assert.equal(merged.dropped, 0); assert.equal(merged.duplicates, 1);
});

test("a five-chapter language lesson with 150 glossary entries builds (≤ 100, no duplicates) instead of a ZodError", async () => {
  const base = standardFusionFixture(), e = base.experience!;
  const lesson = lessonSchema.parse({ ...base, subject: "angol", experience: undefined,
    sections: Array.from({ length: 5 }, (_, s) => ({ ...base.sections[0], heading: `${s + 1}. fejezet ugyanarról` })) });
  const result = await buildLessonExperience(lesson, [], { concurrency: 1, call: async (_s, user) => {
    const sectionIndex = Number(/sectionIndex=(\d+)/.exec(user)![1]);
    const sfx = ` (${sectionIndex + 1}. fejezet)`;
    return { methods: e.methods.map((m) => ({ ...m, sectionIndex, title: m.title + sfx, prompt: m.prompt + sfx })),
      tasks: e.tasks.map((t) => ({ ...t, sectionIndex, q: t.q + sfx })),
      quiz: e.quiz.map((q) => ({ ...q, sectionIndex, question: q.question + sfx })),
      glossary: [...Array.from({ length: 27 }, (_, k) => entry(`c${sectionIndex}word${k}`)), entry("Hello"), entry("hello!"), entry(" HELLO ")] };
  } });
  assert.equal(result.language, "en-GB");
  assert.ok(result.glossary.length <= LESSON_GLOSSARY_MAX, `glossary ${result.glossary.length}`);
  assert.equal(result.glossary.length, LESSON_GLOSSARY_MAX);
  const keys = result.glossary.map(g => normalizeGlossaryTerm(g.word));
  assert.equal(new Set(keys).size, keys.length);
  for (let s = 0; s < 5; s++) assert.ok(keys.some(k => k.startsWith(`c${s}word`)), `chapter ${s + 1} kept`);
});

test("review #751: a rebuild from the stored lesson reuses a packet whose glossary the merge shortened (no paid call)", async () => {
  const base = standardFusionFixture(), e = base.experience!;
  const lesson = lessonSchema.parse({ ...base, subject: "angol", experience: undefined,
    sections: Array.from({ length: 2 }, (_, s) => ({ ...base.sections[0], heading: `${s + 1}. fejezet ugyanarról` })) });
  const words = [["water", "light", "leaf", "root"], ["Water", "Light!", "LEAF", "tree"]];
  const packetFor = (sectionIndex: number) => {
    const sfx = ` (${sectionIndex + 1}. fejezet)`;
    return { methods: e.methods.map((m) => ({ ...m, sectionIndex, title: m.title + sfx, prompt: m.prompt + sfx })),
      tasks: e.tasks.map((t) => ({ ...t, sectionIndex, q: t.q + sfx })),
      quiz: e.quiz.map((q) => ({ ...q, sectionIndex, question: q.question + sfx })), glossary: words[sectionIndex].map(w => entry(w)) };
  };
  const first = await buildLessonExperience(lesson, [], { concurrency: 1, call: async (_s, user) => packetFor(Number(/sectionIndex=(\d+)/.exec(user)![1])) });
  assert.deepEqual(first.glossary.map(g => g.word), ["water", "light", "leaf", "root", "tree"], "the second packet keeps 1 of its 4 words");
  let calls = 0;
  const second = await buildLessonExperience(lesson, [], { concurrency: 1, previous: first, previousSections: lesson.sections,
    call: async (_s, user) => { calls++; return packetFor(Number(/sectionIndex=(\d+)/.exec(user)![1])); } });
  assert.equal(calls, 0, "both packets come from the stored lesson");
  assert.deepEqual(second.glossary, first.glossary);
});

test("describeWorkflowError turns the live Zod JSON into a Hungarian sentence and keeps the raw text as detail", () => {
  const d = describeWorkflowError(LIVE_ERROR);
  assert.equal(d.summary, "A szójegyzék túl hosszú: legfeljebb 100 elem lehet.");
  assert.equal(d.details, LIVE_ERROR);
  const plain = describeWorkflowError("A végrehajtó megszakadt; a lépés befejezése nem igazolt.");
  assert.deepEqual(plain, { summary: "A végrehajtó megszakadt; a lépés befejezése nem igazolt." });
  const two = describeWorkflowError(JSON.stringify([
    { code: "too_small", minimum: 1, type: "array", inclusive: true, message: "x", path: ["tasks"] },
    { code: "invalid_type", expected: "string", received: "undefined", message: "Required", path: ["quiz", 3, "question"] }]));
  assert.match(two.summary, /feladatok/); assert.match(two.summary, /kvíz/);
  // review #751: the index belongs to the labelled inner list
  const nested = describeWorkflowError(JSON.stringify([{ code: "too_big", maximum: 400, type: "string", message: "x", path: ["sections", 2, "blocks", 5, "text"] }]));
  assert.equal(nested.summary, "A blokkok listája 6. elemének „text” mezője túl hosszú: legfeljebb 400 karakter lehet.");
  assert.ok(two.details);
});

test("WorkflowGraph shows the readable message; the raw Zod JSON only inside a collapsed details element", () => {
  const run: WorkflowView = { id: "r1", definition: workflowDefinition("upload"), state: "error", createdAt: 0, updatedAt: 0, revision: 1,
    visits: [{ step: "animator", attempt: 1, startedAt: 0, finishedAt: 1739, state: "error", error: LIVE_ERROR, cacheHits: 0 }], error: LIVE_ERROR };
  const html = renderToStaticMarkup(React.createElement(WorkflowGraph, { run }));
  assert.equal((html.match(/A szójegyzék túl hosszú: legfeljebb 100 elem lehet\./g) ?? []).length, 2, "step card + alert card");
  const visible = html.replace(/<details[\s\S]*?<\/details>/g, "");
  assert.doesNotMatch(visible, /too_big/, "no raw Zod JSON outside <details>");
  assert.match(html, /<details[^>]*>[\s\S]*too_big[\s\S]*<\/details>/);
  // review #751: an earlier execution keeps the raw detail too (collapsed)
  const later = renderToStaticMarkup(React.createElement(WorkflowGraph, { run: { ...run, state: "running", error: undefined, visits: [],
    history: [{ state: "error", visits: run.visits, error: LIVE_ERROR }] } }));
  assert.match(later, /Korábbi végrehajtás 1[\s\S]*A szójegyzék túl hosszú[\s\S]*<details[^>]*>[\s\S]*too_big/);
});

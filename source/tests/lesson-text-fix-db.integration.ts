/** Lecke-szövegjavítás (docs/specs/2026-12-27-lecke-szovegjavitas.md) X4, X5: eldobható PostgreSQL – ellenőrzés, írás mentéssel, ismétlés, visszaállítás, kisfilmek. */
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { dbPool } from "./support/authz-db-harness";
import { fusionFixture } from "../shared/fixtures/lesson-fusion";

const { runLessonTextFix } = await import("../server/studio/lesson-text-fix");
const { eligibleSections } = await import("../server/lesson-clips");
const { restoreStructuredImprovement } = await import("../server/studio/structured-improvement");
const lesson = { ...fusionFixture(), mapId: "xf-map" }, quiz = lesson.experience!.quiz;
// X5: három kisfilmre alkalmas fejezet kell.
const chapter = lesson.sections[eligibleSections(lesson)[0]!.sectionIndex]!;
lesson.sections.push(...["Második", "Harmadik"].map((n) => ({ ...structuredClone(chapter), heading: `${n} fejezet: ${chapter.heading}` })));
const q = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) => (await dbPool.query(text, params)).rows as T[];
const state = async () => (await q<{ version: number; json: typeof lesson; title: string }>(`SELECT l.version, l.json, h.title FROM lessons l JOIN html_files h ON h.id = l.html_file_id WHERE l.id = 'xf-lesson'`))[0]!;
const fix = {
  lessonId: "xf-lesson", title: lesson.title, keepClips: [], removeQuiz: [],
  changes: [{ at: "title", from: lesson.title, to: "Háromszögek: mekkora a területe?" }, { at: `quiz#${quiz[0]!.id}.question`, from: quiz[0]!.question, to: "Hogyan számolod ki a háromszög területét?" }],
};

before(async () => {
  await q(`INSERT INTO users (id, email, is_admin) VALUES ('xf-admin', 'xf@example.com', true)`);
  await q(`INSERT INTO knowledge_maps (id, title, subject, classroom, source_files, input_hash) VALUES ('xf-map', 'Háromszög', 'matematika', 7, '[]', 'xf-only')`);
  await q(`INSERT INTO km_concepts (map_id, local_id, term, definition, quote, source_ref, type, exam_weight, review_state) VALUES ('xf-map', 'area', 'terület', 'Az alap és a magasság szorzatának fele.', 'a terület', '{"file":"x"}', 'definition', 'core', 'kept')`);
  await q(`INSERT INTO html_files (id, title, content, classroom, content_type) VALUES ('xf-file', $1, '', 7, 'lesson')`, [lesson.title]);
  await q(`INSERT INTO lessons (id, map_id, json, version, html_file_id, published_at) VALUES ('xf-lesson', 'xf-map', $1, 2, 'xf-file', now())`, [JSON.stringify(lesson)]);
});
after(() => dbPool.end());

it("X4: az ellenőrzés nem ír; az írás ment, verziót léptet, a címet is átírja; másodszorra nincs teendő; a mentés visszaállítható", async () => {
  assert.equal((await runLessonTextFix(fix)).status, "ellenőrizve");
  assert.equal((await state()).version, 2);
  assert.equal((await q(`SELECT 1 FROM improved_html_files WHERE original_file_id = 'xf-file'`)).length, 0);
  await assert.rejects(runLessonTextFix({ ...fix, changes: [{ at: "title", from: "régebbi cím", to: "x" }] }, "xf-admin"), /eltér a listától/);
  assert.equal((await state()).version, 2);

  const applied = await runLessonTextFix(fix, "xf-admin");
  assert.equal(applied.status, "alkalmazva");
  const now = await state();
  assert.deepEqual([now.version, now.title, now.json.title, now.json.experience!.quiz.length], [3, "Háromszögek: mekkora a területe?", "Háromszögek: mekkora a területe?", quiz.length]);
  assert.equal(now.json.experience!.quiz[0]!.question, "Hogyan számolod ki a háromszög területét?");
  assert.equal((await runLessonTextFix(fix, "xf-admin")).status, "már javítva");
  assert.equal((await state()).version, 3);

  await restoreStructuredImprovement(applied.backupId!, "xf-admin");
  const back = await state();
  assert.deepEqual([back.title, back.json.title, back.json.experience!.quiz.length], [lesson.title, lesson.title, quiz.length]);
});

it("X5: a megtartott fejezet kisfilmje az új szöveghez kötődik, a többi módosulté nem; megszakadt futás után pótolható; más állapotú sor érintetlen", async () => {
  const current = (await state()).json, sections = eligibleSections(current).slice(0, 3);
  assert.equal(sections.length, 3);
  const at = (i: number) => { const j = current.sections[i]!.blocks.findIndex((b) => "text" in b); assert.ok(j >= 0); return { at: `sections[${i}].blocks[${j}].text`, text: (current.sections[i]!.blocks[j] as { text: string }).text }; };
  const changes = sections.map((s) => { const { at: place, text } = at(s.sectionIndex); return { at: place, from: text, to: `${text} Kiegészítés.` }; });
  const films = { lessonId: "xf-lesson", title: current.title, removeQuiz: [], changes, keepClips: [sections[0]!.sectionIndex, sections[2]!.sectionIndex] };
  for (const [i, s] of sections.entries()) await q(`INSERT INTO lesson_clips (lesson_id, section_index, heading, source_hash, status, origin) VALUES ('xf-lesson', $1, $2, $3, $4, 'auto')`, [s.sectionIndex, s.heading, s.hash, i === 2 ? "failed" : "ready"]);
  const hashes = async () => (await q<{ h: string }>(`SELECT source_hash AS h FROM lesson_clips WHERE lesson_id = 'xf-lesson' ORDER BY section_index`)).map((r) => r.h);
  const old = await hashes();
  await runLessonTextFix(films);
  assert.deepEqual(await hashes(), old, "az ellenőrzés nem ír");
  assert.equal((await runLessonTextFix(films, "xf-admin")).clipsKept, 1);
  const fresh = eligibleSections((await state()).json).slice(0, 3).map((s) => s.hash);
  assert.ok(fresh.every((h, i) => h !== old[i]));
  assert.deepEqual(await hashes(), [fresh[0], old[1], old[2]]);
  await q(`UPDATE lesson_clips SET source_hash = $1 WHERE lesson_id = 'xf-lesson' AND section_index = $2`, [old[0], sections[0]!.sectionIndex]);
  const again = await runLessonTextFix(films, "xf-admin");
  assert.deepEqual([again.status, again.clipsKept], ["már javítva", 1]);
  assert.deepEqual(await hashes(), [fresh[0], old[1], old[2]]);
  assert.equal((await runLessonTextFix(films, "xf-admin")).clipsKept, 0);
});

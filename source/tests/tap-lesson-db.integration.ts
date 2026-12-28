/** Koppintós lecke (docs/specs/2026-12-28-tananyag-f18-kezdo-kor.md) K6: eldobható PostgreSQL – próba, feltöltés, ismétlés, láthatóság, zárolás. */
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { dbPool } from "./support/authz-db-harness";
import { tapLessonFixture } from "../shared/fixtures/tap-lesson";
import { parseTapLesson } from "../shared/tap-lesson";

const { publishTapLesson } = await import("../server/tap-lessons");
const { storage } = await import("../server/storage");
const lesson = tapLessonFixture();
const count = async () => Number((await dbPool.query(`SELECT count(*) AS n FROM html_files WHERE content_type = 'kezdo'`)).rows[0].n);

before(() => dbPool.query(`INSERT INTO users (id, email, is_admin) VALUES ('tap-admin', 'tap@example.com', true)`));
after(() => dbPool.end());

it("K6: a próba nem ír; hibás lecke és ismeretlen tantárgy nem jut be; a feltöltés egy sor, másodszor nincs", async () => {
  assert.deepEqual(await publishTapLesson(lesson), { status: "ellenőrizve", title: lesson.title, rounds: 2, tasks: 16 });
  const broken = structuredClone(lesson); broken.rounds[0]!.tasks[0]!.correct = 1;
  await assert.rejects(publishTapLesson(broken, "tap-admin"), /harmas\/harmas-2x3: a helyes gomb 9/);
  await assert.rejects(publishTapLesson({ ...lesson, subject: "varázslat" }, "tap-admin"), /ismeretlen tantárgy/);
  assert.equal(await count(), 0);

  const done = await publishTapLesson(lesson, "tap-admin");
  assert.equal(done.status, "feltöltve");
  await assert.rejects(publishTapLesson(lesson, "tap-admin"), /már van ilyen című/);
  assert.equal(await count(), 1);
  const listed = (await storage.getAllHtmlFiles()).find((f) => f.id === done.id)!;
  assert.deepEqual([listed.contentType, listed.classroom, listed.content, listed.description, listed.subjectOverride], ["kezdo", 2, "", lesson.description, "matematika"]);
  assert.deepEqual(parseTapLesson((await storage.getHtmlFile(done.id!))!.content), lesson);
});

it("ha már van fizetős anyag, az új koppintós lecke is az", async () => {
  await dbPool.query(`INSERT INTO html_files (title, content, classroom, access_level) VALUES ('Fizetős', '<p>x</p>', 5, 'paid')`);
  const { id } = await publishTapLesson({ ...lesson, title: "Másik próbalecke" }, "tap-admin");
  assert.equal((await dbPool.query(`SELECT access_level FROM html_files WHERE id = $1`, [id])).rows[0].access_level, "paid");
});

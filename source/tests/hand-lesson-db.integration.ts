/** Kézzel írt lecke (docs/specs/2026-12-28-tananyag-f19-kezi-lecke.md) H1–H3: eldobható PostgreSQL. */
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { dbPool } from "./support/authz-db-harness";
import { fusionFixture } from "../shared/fixtures/lesson-fusion";

const { publishHandLesson, HAND_LESSON_ORIGIN } = await import("../server/studio/hand-lesson");
const { createDrizzlePipelineStore } = await import("../server/studio/pipeline-store");
const { storage } = await import("../server/storage");
const lesson = fusionFixture(), concepts = [{ id: "area", term: "háromszög területe", definition: "Az alap és a hozzá tartozó magasság szorzatának fele." }];
const counts = async () => (await dbPool.query(`SELECT (SELECT count(*)::int FROM knowledge_maps) AS maps, (SELECT count(*)::int FROM km_concepts) AS concepts, (SELECT count(*)::int FROM lessons) AS lessons, (SELECT count(*)::int FROM html_files) AS files`)).rows[0];
const none = { maps: 0, concepts: 0, lessons: 0, files: 0 };

before(() => dbPool.query(`INSERT INTO users (id, email, is_admin) VALUES ('hl-admin', 'hl@example.com', true)`));
after(() => dbPool.end());

it("H1: a próba nem ír; hibás lecke és hibás fogalomlista a hiba nevével elutasítva", async () => {
  assert.equal((await publishHandLesson(lesson, concepts)).status, "ellenőrizve");
  const broken = structuredClone(lesson); broken.experience!.quiz.length = 10;
  await assert.rejects(publishHandLesson(broken, concepts, "hl-admin"), /75 háromválaszos kvíz|75 kvízkérdés/);
  await assert.rejects(publishHandLesson(lesson, [...concepts, { id: "x9", term: "kör", definition: "Kerek." }], "hl-admin"), /x9: a tanításban nem szerepel/);
  await assert.rejects(publishHandLesson(lesson, [{ ...concepts[0]!, id: "mas" }], "hl-admin"), /area: nincs a fogalmak listáján/);
  await assert.rejects(publishHandLesson({ ...lesson, experience: undefined }, concepts, "hl-admin"), /hiányzik a feladatbank/);
  assert.deepEqual(await counts(), none);
});

it("H3: elakadt közzététel után nem marad árva térkép és lecke", async () => {
  const store = await createDrizzlePipelineStore();
  await assert.rejects(publishHandLesson(lesson, concepts, "hl-admin", { ...store, publishLesson: () => Promise.reject(new Error("megszakadt")) }), /megszakadt/);
  assert.deepEqual(await counts(), none);
});

it("H2: a feltöltött lecke látszik és megnyílik, a térkép jóváhagyott; másodszor nem megy be", async () => {
  const done = await publishHandLesson(lesson, concepts, "hl-admin");
  assert.equal(done.status, "feltöltve");
  assert.deepEqual(await counts(), { maps: 1, concepts: 1, lessons: 1, files: 1 });
  const row = (await dbPool.query(`SELECT m.status, m.source_files->0->>'name' AS origin, l.published_at IS NOT NULL AS live, l.json->>'mapId' = m.id AS linked, l.coverage->'core'->>'ratio' AS ratio FROM lessons l JOIN knowledge_maps m ON m.id = l.map_id`)).rows[0];
  assert.deepEqual(row, { status: "approved", origin: HAND_LESSON_ORIGIN, live: true, linked: true, ratio: "1" });
  const listed = (await storage.getAllHtmlFiles()).find((f) => f.title === lesson.title)!;
  assert.deepEqual([listed.contentType, listed.classroom], ["lesson", 7]);
  await assert.rejects(publishHandLesson(lesson, concepts, "hl-admin"), /már van ilyen lecke/);
});

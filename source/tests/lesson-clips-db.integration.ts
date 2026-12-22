import { after, test } from "node:test";
import assert from "node:assert/strict";
import { sql } from "drizzle-orm";
import { fusionFixture } from "../shared/fixtures/lesson-fusion";
import { knowledgeMaps, lessons } from "../shared/schema";
import type { ClipProducer } from "../server/lesson-clips";

// 2. vak kör L6 (docs/specs/2026-11-10-kisfilm-memoria-vegrehajtas.md): a megszakított / sikertelen fejezet árva médiája a türelmi idő
// után törlődik, a hivatkozott és a friss (esetleg épp készülő fejezethez tartozó) média marad. Eldobható Postgres
// (scripts/run-learning-db-tests.ts). Guard BEFORE importing modules with a database connection.
const url = new URL(process.env.DATABASE_URL ?? "http://invalid");
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.pathname, "/websuli_test");
assert.match(process.env.WEBSULI_DISPOSABLE_DB ?? "", /^websuli-learning-test-[a-f0-9]{12}$/);
const { db, dbPool } = await import("../server/db");
const { dbClipStore } = await import("../server/lesson-clips-db");

after(async () => { await dbPool.end(); });

test("árva kisfilm-média: előbb árvának jelölődik, és csak az árvaság türelmi ideje után törlődik; a tárkeretből is kikerül (2. vak kör L6; Copilot 4655721873)", async () => {
  await db.insert(knowledgeMaps).values({ id: "clipgc-map", title: "Kisfilm-takarítás", subject: "matematika", classroom: 7, sourceFiles: [], inputHash: "clipgc-integration-only" });
  await db.insert(lessons).values({ id: "clipgc-lesson", mapId: "clipgc-map", json: fusionFixture(), version: 1, publishedAt: new Date() });
  const referenced = await dbClipStore.putMedia("image", "image/webp", Buffer.from("hivatkozott kép"));
  const replaced = await dbClipStore.putMedia("image", "image/webp", Buffer.from("lecserélt kép"));
  const orphanBytes = Buffer.from("megszakított fejezet hangja");
  const orphan = await dbClipStore.putMedia("audio", "audio/mpeg", orphanBytes);
  const fresh = await dbClipStore.putMedia("video", "video/mp4", Buffer.from("épp készülő fejezet mozgóképe"));
  const row = (clip: unknown, sectionIndex = 0) => dbClipStore.upsert({ lessonId: "clipgc-lesson", sectionIndex, heading: "Első", sourceHash: "a".repeat(64), status: "ready", clip, attempts: 1, model: "teszt", producer: "server" });
  await row({ v: 2, shots: [{ image: referenced }, { image: replaced }] });
  // Minden média régen készült: a régi (created_at-alapú) türelmi idő mindet törölhetőnek látná.
  await db.execute(sql`UPDATE lesson_clip_media SET created_at = now() - interval '3 days' WHERE id IN (${referenced}, ${replaced}, ${orphan}, ${fresh})`);
  // A fejezet újragyártva: a lecserélt kép ettől a pillanattól árva — a még nyitott kliens viszont a türelmi időn belül eléri.
  await row({ v: 2, shots: [{ image: referenced }] });
  const before = await dbClipStore.mediaBytes();
  assert.deepEqual(await dbClipStore.pruneOrphanMedia(24 * 3_600_000), { rows: 0, bytes: 0 }, "első söprés: csak jelöl, nem töröl");
  const marked = async () => (await db.execute(sql`SELECT id FROM lesson_clip_media WHERE orphaned_at IS NOT NULL ORDER BY id`)).rows.map((r) => (r as { id: string }).id.trim());
  assert.deepEqual(await marked(), [replaced, orphan, fresh].sort());
  // Újrahivatkozás (ugyanaz a tartalom újra beíródik) törli a jelölést.
  await dbClipStore.putMedia("video", "video/mp4", Buffer.from("épp készülő fejezet mozgóképe"));
  assert.deepEqual(await marked(), [replaced, orphan].sort(), "az újra beírt média nem árva");
  // Az árvaság türelmi ideje letelik.
  await db.execute(sql`UPDATE lesson_clip_media SET orphaned_at = now() - interval '2 days' WHERE orphaned_at IS NOT NULL`);
  const pruned = await dbClipStore.pruneOrphanMedia(24 * 3_600_000);
  assert.deepEqual(pruned, { rows: 2, bytes: orphanBytes.length + Buffer.from("lecserélt kép").length });
  const left = (await db.execute(sql`SELECT id FROM lesson_clip_media WHERE id IN (${referenced}, ${replaced}, ${orphan}, ${fresh}) ORDER BY id`)).rows.map((r) => (r as { id: string }).id.trim());
  assert.deepEqual(left, [referenced, fresh].sort(), "a hivatkozott és az újra beírt média marad");
  assert.equal(await dbClipStore.mediaBytes(), before - pruned.bytes, "a tárkeret felszabadul");
  assert.deepEqual(await dbClipStore.pruneOrphanMedia(24 * 3_600_000), { rows: 0, bytes: 0 }, "ismételt futás: nincs több törlendő");
});

test("árva kisfilm-média: sok árva sor korlátos adagokban, egyetlen söprésben törlődik; a hivatkozott marad (Copilot 4655721897)", async () => {
  const keep = await dbClipStore.putMedia("image", "image/webp", Buffer.from("adagos próba: hivatkozott"));
  await dbClipStore.upsert({ lessonId: "clipgc-lesson", sectionIndex: 1, heading: "Második", sourceHash: "b".repeat(64), status: "ready", clip: { v: 2, shots: [{ image: keep }] }, attempts: 1, model: "teszt", producer: "server" });
  const ids: string[] = [];
  for (let i = 0; i < 450; i++) ids.push(await dbClipStore.putMedia("audio", "audio/mpeg", Buffer.from(`adagos árva ${i}`)));
  await db.execute(sql`UPDATE lesson_clip_media SET orphaned_at = now() - interval '2 days' WHERE id IN (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})`);
  const pruned = await dbClipStore.pruneOrphanMedia(24 * 3_600_000);
  assert.equal(pruned.rows, 450);
  const remaining = Number((await db.execute(sql`SELECT count(*)::int AS n FROM lesson_clip_media WHERE id IN (${sql.join([keep, ...ids].map((id) => sql`${id}`), sql`, `)})`)).rows[0]?.n);
  assert.equal(remaining, 1, "csak a hivatkozott marad");
});

test("a 0044-es migráció és a Drizzle-séma egyezik: lesson_clip_media.orphaned_at", async () => {
  const { rows } = await db.execute(sql`SELECT data_type, is_nullable FROM information_schema.columns WHERE table_name = 'lesson_clip_media' AND column_name = 'orphaned_at'`);
  assert.deepEqual(rows, [{ data_type: "timestamp with time zone", is_nullable: "YES" }]);
});

test("KISFILM-NAPI-KERET-EHEZES: a napi keret csak a szerver saját mai gyártását számolja (pótló / újrahangosító / régi sor nem)", async () => {
  await db.insert(knowledgeMaps).values({ id: "clipday-map", title: "Napi keret", subject: "matematika", classroom: 7, sourceFiles: [], inputHash: "clipday-integration-only" });
  const ids = ["clipday-server", "clipday-backfill", "clipday-revoice", "clipday-legacy"];
  for (const id of ids) await db.insert(lessons).values({ id, mapId: "clipday-map", json: fusionFixture(), version: 1, publishedAt: new Date() });
  const write = (lessonId: string, producer: ClipProducer) => dbClipStore.upsert({ lessonId, sectionIndex: 0, heading: "Első", sourceHash: "c".repeat(64), status: "ready", clip: null, attempts: 1, model: "teszt", producer });
  await write("clipday-server", "server");
  await write("clipday-backfill", "backfill");
  await write("clipday-revoice", "revoice");
  // A row written before the producer column existed (NULL) does not count either.
  await db.execute(sql`INSERT INTO lesson_clips (lesson_id, section_index, heading, source_hash, status, clip, origin, model, attempts) VALUES ('clipday-legacy', 0, 'Első', ${"d".repeat(64)}, 'ready', NULL, 'auto', 'teszt', 1)`);
  const today = (await dbClipStore.lessonsToday()).filter((id) => id.startsWith("clipday-"));
  assert.deepEqual(today, ["clipday-server"]);
  // A backfill rewrite of a server row moves it out of the server's budget (the row is now the backfill's work).
  await write("clipday-server", "backfill");
  assert.deepEqual((await dbClipStore.lessonsToday()).filter((id) => id.startsWith("clipday-")), []);
});

test("a 0051-es migráció és a Drizzle-séma egyezik: lesson_clips.producer", async () => {
  const { rows } = await db.execute(sql`SELECT data_type, character_maximum_length, is_nullable FROM information_schema.columns WHERE table_name = 'lesson_clips' AND column_name = 'producer'`);
  assert.deepEqual(rows, [{ data_type: "character varying", character_maximum_length: 8, is_nullable: "YES" }]);
});

test("I/O-leltár: a kisfilm-adatréteg minden lekérdezése időkorlátos (statement_timeout) — az elakadt lekérdezés megszakad", async () => {
  const { withClipStatementTimeout } = await import("../server/lesson-clips-db");
  const started = Date.now();
  // A Drizzle a Postgres-hibát `cause`-ként csomagolja: az ok a statement_timeout.
  await assert.rejects(withClipStatementTimeout((tx) => tx.execute(sql`SELECT pg_sleep(5)`), 200), (error: unknown) => /statement timeout/i.test(String((error as { cause?: unknown }).cause ?? error)));
  assert.ok(Date.now() - started < 3000, `az elakadt lekérdezés nem tartja fel (${Date.now() - started} ms)`);
  assert.deepEqual((await withClipStatementTimeout((tx) => tx.execute(sql`SELECT 1 AS ok`), 200)).rows, [{ ok: 1 }]);
});

test("I/O-leltár: a példányok közötti zár nem blokkol — foglalt zárnál a második kör azonnal kimarad, a zár a kör végén felszabadul", async () => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  const first = dbClipStore.exclusive(async () => { await held; return "első"; });
  await new Promise((r) => setTimeout(r, 50));
  const started = Date.now();
  assert.equal(await dbClipStore.exclusive(async () => "második"), null, "foglalt zárnál nincs várakozás, a kör kimarad");
  assert.ok(Date.now() - started < 2000);
  release();
  assert.equal(await first, "első");
  assert.equal(await dbClipStore.exclusive(async () => "harmadik"), "harmadik", "a zár felszabadult");
});

test("A videójelölést csak az első változaton látja a kisfilmvégpont és a gyártási sor", async () => {
  const mapId = "studio-video-map";
  await db.insert(knowledgeMaps).values({ id: mapId, title: "Videójelölés", subject: "matematika", classroom: 7, sourceFiles: [], inputHash: "studio-video-integration-only" });
  for (const [id, version, coverage] of [
    ["studio-video-new", 1, { studioVideo: true }],
    ["studio-code-new", 1, { studioCode: true }],
    ["studio-code-repaired", 2, { studioCode: true }],
    ["studio-code-invalid", 1, { studioCode: "true" }],
    ["studio-video-repaired", 2, { studioVideo: true }],
    ["studio-video-old", 1, null],
    ["studio-video-invalid", 1, { studioVideo: "true" }],
  ] as const) {
    await db.insert(lessons).values({ id, mapId, json: fusionFixture(), version, coverage, publishedAt: new Date() });
    const direct = await dbClipStore.lesson(id);
    const queued = (await dbClipStore.freshLessons(3)).find(l => l.id === id);
    assert.ok(direct && queued);
    assert.equal(direct.studioVideo === true, id === "studio-video-new");
    assert.equal(queued.studioVideo, direct.studioVideo);
    assert.equal(direct.studioCode === true, id === "studio-code-new");
    assert.equal(queued.studioCode, direct.studioCode);
  }
});

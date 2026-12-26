/**
 * Előfizetés S1 (docs/specs/2026-12-26-elofizetes-s1-biztonsagi-alap.md): teljes mentés → visszaállítás és az admin mentés
 * veszélytelensége eldobható PostgreSQL-en (scripts/run-learning-db-tests.ts). A cél a saját, ugyanazon a szerveren lévő második adatbázis.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import pg from "pg";
import { dbPool } from "./support/authz-db-harness";

// A generált email_key csak a Google címeit egyszerűsíti, ezért kell ez a végződés; külön, hogy ne látsszon valódi címnek.
const GMAIL = ["", "gmail.com"].join("@");

const { listBackupTables } = await import("../server/lib/db-backup/catalog");
const { dumpDatabase, verifyBackup } = await import("../server/lib/db-backup/dump");
const { createBackupWriter, databaseFingerprint } = await import("../server/lib/db-backup/format");
const { restoreDatabase, RestoreRefusedError } = await import("../server/lib/db-backup/restore");
const { storage } = await import("../server/storage");

const SOURCE = process.env.DATABASE_URL!;
const TARGET_NAME = "websuli_restore_test";
const TARGET = (() => { const u = new URL(SOURCE); u.pathname = `/${TARGET_NAME}`; return u.href; })();
const key = randomBytes(32);
const fingerprint = databaseFingerprint(SOURCE);
const PDF = `data:application/pdf;base64,${"QUJD".repeat(800_000)}`;
let dir = "", file = "";
after(() => dbPool.end());

const q = async (sql: string, params: unknown[] = []) => (await dbPool.query(sql, params)).rows as Record<string, unknown>[];
async function onTarget<T>(work: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: TARGET });
  await client.connect();
  try { return await work(client); } finally { await client.end(); }
}
/** Új, üres cél a forrás szerkezetével: a sémát a forrásból klónozzuk, a sorokat ürítjük. */
async function freshTarget(): Promise<void> {
  const url = new URL(SOURCE); url.pathname = "/postgres";
  const admin = new pg.Client({ connectionString: url.href });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS "${TARGET_NAME}" WITH (FORCE)`);
    await admin.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'websuli_test' AND pid <> pg_backend_pid()`);
    await admin.query(`CREATE DATABASE "${TARGET_NAME}" TEMPLATE websuli_test`);
  } finally { await admin.end(); }
  await onTarget(async (c) => {
    const { rows } = await c.query<{ t: string }>(`SELECT quote_ident(tablename) AS t FROM pg_tables WHERE schemaname = 'public'`);
    await c.query(`TRUNCATE ${rows.map((r) => r.t).join(", ")} CASCADE`);
  });
}
async function dump(path: string) {
  const client = await dbPool.connect();
  const writer = await createBackupWriter(path, key);
  try {
    const summary = await dumpDatabase(client, writer, { fingerprint });
    await writer.finish();
    return summary;
  } finally { client.release(); }
}

describe("teljes mentés és visszaállítás", () => {
  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "wsbk-db-"));
    file = join(dir, "teljes.wsbk");
    await q(`INSERT INTO users (id, email, first_name, created_at) VALUES ('u1', 'admin@websuli.example', 'Őrs "Ő"', '2026-03-29T02:30:00.123456')`);
    await q(`INSERT INTO html_files (id, user_id, title, content, content_type, classroom, tracks) VALUES
      ('f-lesson', 'u1', 'Törtek', 'Lecke', 'lesson', 5, '{gimi6}'), ('f-pdf', 'u1', 'Nagy PDF', $1, 'pdf', 6, '{}'), ('f-html', NULL, 'Régi', E'<b>\\n\\t\\\\ő</b>', 'html', 4, '{}')`, [PDF]);
    await q(`INSERT INTO knowledge_maps (id, title, subject, classroom, source_files, input_hash, created_by) VALUES ('k1', 'Törtek', 'matematika', 5, '[]', 'h1', 'u1')`);
    await q(`INSERT INTO lessons (id, map_id, html_file_id, json, published_at) VALUES ('l1', 'k1', 'f-lesson', $1, now())`, ['{"title":"Törtek","n":1.5,"nagy":12345678901234567890,"sor":"a\\nb"}']);
    await q(`INSERT INTO learners (id, name, grade) VALUES ('t1', 'Teszt Tanuló', 5)`);
    await q(`INSERT INTO learner_activity (learner_id, material_id, kind, percent) VALUES ('t1', 'f-lesson', 'result', 87)`);
    await q(`INSERT INTO player_accounts (id, email, linked_learner_id) VALUES ('p1', $1, 't1')`, [`kitalalt.websuli.proba+teszt${GMAIL}`]);
    // Előfizetés F2: a számlázási lánc (idegen kulcsokkal egymásra épülő sorok) is visszaáll.
    await q(`INSERT INTO billing_accounts (id, owner_account_id, name, country, postal_code, city, address) VALUES ('b1', 'p1', 'Minta Szülő', 'HU', '1011', 'Budapest', 'Minta utca 1.')`);
    await q(`INSERT INTO billing_orders (id, account_id, product, amount_huf, price_version, terms_version, consented_at, idempotency_key) VALUES ('o1', 'b1', 'alap_ho', 2990, 'v', 'v', now(), 'k')`);
    await q(`INSERT INTO billing_subscriptions (id, account_id, provider, external_id, product, state, period_start, period_end) VALUES ('s1', 'b1', 'stripe', 'sub_1', 'alap_ho', 'active', now(), now() + interval '1 month')`);
    await q(`INSERT INTO billing_payments (account_id, subscription_id, order_id, provider, external_id, amount_huf, paid_at) VALUES ('b1', 's1', 'o1', 'stripe', 'in_1', 2990, now())`);
    await q(`INSERT INTO lesson_clip_media (id, kind, mime, bytes, size) VALUES ('m1', 'image', 'image/png', decode('00ff0a0d5c27', 'hex'), 6)`);
    await q(`INSERT INTO player_auth_codes (email_normalized, email_hash, limit_hash, code_hash, link_hash, expires_at) VALUES ('x', 'x', 'x', 'x', 'x', now())`);
  });
  after(async () => {
    await rm(dir, { recursive: true, force: true });
    await onTarget(async () => undefined).catch(() => undefined);
  });

  it("minden nyilvános tábla benne van, csak a dokumentált három marad ki", async () => {
    const summary = await dump(file);
    const all = (await q(`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`)).map((r) => String(r.tablename));
    const saved = new Set(summary.tables.map((t) => t.name));
    assert.deepEqual(all.filter((t) => !saved.has(t) && !["session", "player_auth_codes", "_drizzle_migrations"].includes(t)), []);
    for (const t of ["lessons", "learners", "learner_activity", "player_accounts", "lesson_clip_media", "billing_subscriptions", "billing_payments"]) assert.equal(summary.tables.find((x) => x.name === t)?.rows, 1, t);
    assert.equal(saved.has("player_auth_codes"), false);
    assert.deepEqual((await verifyBackup(file, key)).tables, summary.tables);
  });

  it("üres célba minden sor azonosan kerül vissza, a generált oszloppal és a bájtokkal együtt", async () => {
    await freshTarget();
    const summary = await onTarget((c) => restoreDatabase(c, file, key, { fingerprint: databaseFingerprint(TARGET) }));
    assert.ok(summary.rows >= 13);
    await onTarget(async (c) => {
      for (const { name } of await listBackupTables(c)) {
        const sql = `SELECT to_jsonb(t)::text AS line FROM "${name}" t ORDER BY 1`;
        assert.deepEqual((await c.query(sql)).rows, await q(sql), name);
      }
      assert.equal((await c.query(`SELECT email_key FROM player_accounts`)).rows[0].email_key, `kitalaltwebsuliproba${GMAIL}`);
      assert.equal((await c.query(`SELECT encode(bytes, 'hex') AS h FROM lesson_clip_media`)).rows[0].h, "00ff0a0d5c27");
      assert.equal((await c.query(`SELECT count(*)::int AS n FROM player_auth_codes`)).rows[0].n, 0);
    });
  });

  it("használatban lévő célba nem ír", async () => {
    await assert.rejects(onTarget((c) => restoreDatabase(c, file, key, { fingerprint: databaseFingerprint(TARGET) })), (e: Error) => e instanceof RestoreRefusedError && /nem üres/.test(e.message));
  });

  it("a forrás-adatbázisba akkor sem állít vissza, ha az üres", async () => {
    await freshTarget();
    await assert.rejects(onTarget((c) => restoreDatabase(c, file, key, { fingerprint })), /ugyanaz az adatbázis/);
    assert.equal(await onTarget(async (c) => (await c.query(`SELECT count(*)::int AS n FROM users`)).rows[0].n), 0);
  });

  it("sérült fájlból és eltérő szerkezetű célba egyetlen sor sem kerül", async () => {
    await freshTarget();
    const bytes = await readFile(file);
    bytes[bytes.length - 1000] = bytes[bytes.length - 1000]! ^ 1;
    const bad = join(dir, "serult.wsbk");
    await writeFile(bad, bytes);
    await assert.rejects(onTarget((c) => restoreDatabase(c, bad, key, { fingerprint: databaseFingerprint(TARGET) })), /nem olvasható/);
    await onTarget((c) => c.query(`ALTER TABLE learners DROP COLUMN interests`));
    await assert.rejects(onTarget((c) => restoreDatabase(c, file, key, { fingerprint: databaseFingerprint(TARGET) })), /learners.*interests/);
    assert.equal(await onTarget(async (c) => (await c.query(`SELECT count(*)::int AS n FROM users`)).rows[0].n), 0);
  });
});

describe("admin mentés – nem töröl", () => {
  it("a visszaállítás a módosult és a hiányzó anyagot pótolja; a lecke, az új anyag és a statisztika megmarad", async () => {
    const backup = await storage.createBackup("s1", "u1");
    await q(`INSERT INTO html_files (id, title, content) VALUES ('f-new', 'A mentés után készült', 'új')`);
    await q(`INSERT INTO material_views (material_id) VALUES ('f-html')`);
    await q(`UPDATE html_files SET content = 'elrontva', title = 'Rossz cím' WHERE id = 'f-html'`);
    await q(`DELETE FROM html_files WHERE id = 'f-pdf'`);
    assert.equal(await storage.restoreBackup(backup.id), true);
    assert.deepEqual((await q(`SELECT id FROM html_files ORDER BY id`)).map((r) => r.id), ["f-html", "f-lesson", "f-new", "f-pdf"]);
    assert.equal((await q(`SELECT title FROM html_files WHERE id = 'f-html'`))[0]!.title, "Régi");
    assert.equal((await q(`SELECT content_type FROM html_files WHERE id = 'f-pdf'`))[0]!.content_type, "pdf");
    assert.equal((await q(`SELECT 1 FROM lessons WHERE id = 'l1'`)).length, 1, "a lecke megmaradt");
    assert.equal((await q(`SELECT 1 FROM material_views`)).length, 1);
  });

  it("a letölthető másolat a valódi tartalmat adja, nem az üres listanézetet", async () => {
    const rows = await storage.getAllHtmlFilesWithContent();
    assert.equal(rows.find((r) => r.id === "f-pdf")?.content, PDF);
    assert.ok(rows.every((r) => r.content.length > 0));
  });

  it("üres tartalmú mentésből nem ír", async () => {
    const [row] = await storage.getAllHtmlFilesWithContent();
    await assert.rejects(storage.restoreMaterials([{ ...row!, content: "" }]), /üres tartalommal/);
  });
});

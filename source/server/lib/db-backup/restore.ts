import { listBackupTables, normalizeSession, quoteIdent, type BackupClient } from "./catalog";
import { tableRows, verifyBackup, walkBackup, type BackupSummary } from "./dump";
import { RowDigest } from "./format";

export class RestoreRefusedError extends Error {
  constructor(message: string) { super(message); this.name = "RestoreRefusedError"; }
}

/** Ha ezek bármelyikében van sor, a cél használatban lévő adatbázis. (A migrációk csak katalógus-táblákba írnak kezdő sorokat.) */
const IN_USE_TABLES = ["users", "html_files", "lessons", "learners", "player_accounts", "extra_email_addresses", "email_subscriptions"];
const BATCH_BYTES = 8 * 1024 * 1024;
const BATCH_ROWS = 500;

/**
 * Teljes visszaállítás ÜRES, migrált adatbázisba, egyetlen tranzakcióban. Sorrend: teljes fájlellenőrzés → a cél ellenőrzése → betöltés →
 * a célból újraszámolt lenyomat → COMMIT. Bármely eltérésnél ROLLBACK: a cél változatlan marad.
 */
export async function restoreDatabase(client: BackupClient, path: string, key: Buffer, target: { fingerprint: string }): Promise<BackupSummary> {
  const expected = await verifyBackup(path, key);
  if (expected.header.fingerprint === target.fingerprint) {
    throw new RestoreRefusedError("A cél ugyanaz az adatbázis, amelyikből a mentés készült. Hozz létre új, üres adatbázist, és oda állítsd vissza.");
  }
  await client.query("BEGIN");
  try {
    await normalizeSession(client);
    const existing = new Map((await listBackupTables(client)).map((t) => [t.name, t]));
    const restored = expected.tables.filter((summary) => {
      if (existing.has(summary.name)) return true;
      if (summary.rows > 0) throw new RestoreRefusedError(`A célból hiányzik a(z) ${summary.name} tábla. Futtasd le rajta a migrációkat (npm run db:migrate).`);
      return false;
    });
    for (const { name } of restored) {
      const from = expected.header.tables.find((t) => t.name === name)!.columns;
      const to = existing.get(name)!.columns;
      const missing = from.filter((c) => !to.includes(c)), extra = to.filter((c) => !from.includes(c));
      if (missing.length || extra.length) {
        throw new RestoreRefusedError(`Eltérő szerkezet a(z) ${name} táblában (a célból hiányzik: ${missing.join(", ") || "–"}; a célon többlet: ${extra.join(", ") || "–"}). A mentéssel azonos programváltozat migrációit futtasd le.`);
      }
    }
    for (const name of IN_USE_TABLES.filter((n) => existing.has(n))) {
      if ((await client.query(`SELECT 1 FROM ${quoteIdent(name)} LIMIT 1`)).rows.length) {
        throw new RestoreRefusedError(`A céladatbázis nem üres (${name}). Visszaállítani csak új, üres adatbázisba lehet.`);
      }
    }
    if (existing.size) await client.query(`TRUNCATE ${[...existing.keys()].map(quoteIdent).join(", ")}`);

    let batch: string[] = [];
    let bytes = 0;
    const flush = async (name: string) => {
      if (!batch.length) return;
      const table = existing.get(name)!;
      const columns = table.columns.filter((c) => !table.generated.includes(c)).map(quoteIdent).join(", ");
      await client.query(`INSERT INTO ${quoteIdent(name)} (${columns}) OVERRIDING SYSTEM VALUE SELECT ${columns} FROM jsonb_populate_recordset(NULL::${quoteIdent(name)}, $1::jsonb)`, [`[${batch.join(",")}]`]);
      batch = [];
      bytes = 0;
    };
    await walkBackup(path, key, {
      async row(name, line) {
        if (batch.length && (batch.length >= BATCH_ROWS || bytes + line.length > BATCH_BYTES)) await flush(name);
        batch.push(line);
        bytes += line.length;
      },
      tableEnd: ({ name }) => flush(name),
    });

    for (const { name, rows, digest } of restored) {
      const actual = new RowDigest();
      let count = 0;
      for await (const line of tableRows(client, name)) { actual.add(line); count++; }
      if (count !== rows || actual.value() !== digest) throw new Error(`A visszaállított ${name} tábla tartalma eltér a mentéstől — a visszaállítás visszavonva.`);
    }
    await resetSequences(client, restored.map((t) => t.name));
    await client.query("COMMIT");
    return expected;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  }
}

/** Sorszámozó oszlopok: a következő érték a legnagyobb visszaállított utáni legyen. */
async function resetSequences(client: BackupClient, tables: readonly string[]): Promise<void> {
  const { rows } = await client.query<{ table: string; column: string; sequence: string }>(`
    SELECT c.relname AS "table", a.attname AS "column", pg_get_serial_sequence(quote_ident(c.relname), a.attname) AS sequence
    FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname = ANY($1::text[])
      AND pg_get_serial_sequence(quote_ident(c.relname), a.attname) IS NOT NULL`, [tables]);
  for (const r of rows) {
    await client.query(`SELECT setval($1::regclass, coalesce((SELECT max(${quoteIdent(r.column)}) FROM ${quoteIdent(r.table)}), 0) + 1, false)`, [r.sequence]);
  }
}

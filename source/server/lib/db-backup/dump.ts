import { listBackupTables, normalizeSession, quoteIdent, sortByDependency, type BackupClient, type BackupTable } from "./catalog";
import { BackupFormatError, readBackupLines, RowDigest, type BackupWriter } from "./format";

export interface BackupHeader { version: 1; createdAt: string; fingerprint: string; tables: BackupTable[] }
export interface TableSummary { name: string; rows: number; digest: string }
export interface BackupSummary { header: BackupHeader; tables: TableSummary[]; rows: number }

const FETCH_TARGET_BYTES = 4 * 1024 * 1024;
const FETCH_MAX_ROWS = 1000;

/** A tábla minden sora `jsonb` szövegként, kurzorral; a lépésköz a tábla mért átlagos sorméretéhez igazodik (nagy PDF / média). */
export async function* tableRows(client: BackupClient, name: string): AsyncGenerator<string> {
  const table = quoteIdent(name);
  const { rows: [size] } = await client.query<{ bytes: string; rows: string }>(`SELECT pg_total_relation_size($1::regclass)::text AS bytes, (SELECT count(*) FROM ${table})::text AS rows`, [table]);
  const average = Number(size!.bytes) / Math.max(1, Number(size!.rows));
  const step = Math.max(1, Math.min(FETCH_MAX_ROWS, Math.floor(FETCH_TARGET_BYTES / Math.max(1, average))));
  await client.query(`DECLARE backup_rows NO SCROLL CURSOR FOR SELECT to_jsonb(t)::text AS line FROM ${table} t`);
  try {
    for (;;) {
      const { rows } = await client.query<{ line: string }>(`FETCH ${step} FROM backup_rows`);
      if (!rows.length) return;
      for (const row of rows) yield row.line;
    }
  } finally {
    // Hibás tranzakcióban a CLOSE is hibát adna; a tranzakció vége a kurzort úgyis lezárja.
    await client.query("CLOSE backup_rows").catch(() => undefined);
  }
}

/** Minden tábla egyetlen, egységes pillanatképből. A kapcsolatot a hívó adja és zárja. */
export async function dumpDatabase(client: BackupClient, writer: BackupWriter, options: { fingerprint: string; now?: Date }): Promise<BackupSummary> {
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  try {
    await normalizeSession(client);
    const header: BackupHeader = {
      version: 1, createdAt: (options.now ?? new Date()).toISOString(), fingerprint: options.fingerprint,
      tables: sortByDependency(await listBackupTables(client)),
    };
    await writer.line(`H${JSON.stringify(header)}`);
    const tables: TableSummary[] = [];
    for (const { name } of header.tables) {
      await writer.line(`T${JSON.stringify({ name })}`);
      const digest = new RowDigest();
      let rows = 0;
      for await (const line of tableRows(client, name)) {
        digest.add(line);
        rows++;
        await writer.line(`R${line}`);
      }
      const summary: TableSummary = { name, rows, digest: digest.value() };
      tables.push(summary);
      await writer.line(`E${JSON.stringify(summary)}`);
    }
    const total = tables.reduce((sum, t) => sum + t.rows, 0);
    await writer.line(`F${JSON.stringify({ tables: tables.length, rows: total })}`);
    return { header, tables, rows: total };
  } finally { await client.query("ROLLBACK").catch(() => undefined); }
}

export type BackupHandlers = {
  header?(header: BackupHeader): Promise<void> | void;
  row?(table: string, line: string): Promise<void> | void;
  tableEnd?(table: TableSummary): Promise<void> | void;
};

/** Végigolvassa a fájlt, és minden szerkezeti elemet, sorszámot és lenyomatot újraszámol. Eltérésnél hiba. */
export async function walkBackup(path: string, key: Buffer, handlers: BackupHandlers = {}): Promise<BackupSummary> {
  let header: BackupHeader | undefined;
  let current: { name: string; rows: number; digest: RowDigest } | undefined;
  let ended = false;
  const tables: TableSummary[] = [];
  const bad = (what: string) => new BackupFormatError(`A mentésfájl szerkezete hibás: ${what}.`);
  for await (const text of readBackupLines(path, key)) {
    if (ended) throw bad("adat a záró sor után");
    const kind = text[0];
    const body = text.slice(1);
    if (kind === "H") {
      if (header) throw bad("második fejléc");
      header = JSON.parse(body) as BackupHeader;
      if (header.version !== 1) throw new BackupFormatError("A mentés újabb formátumú, ezzel a változattal nem olvasható.");
      await handlers.header?.(header);
    } else if (!header) { throw bad("hiányzó fejléc");
    } else if (kind === "T") {
      const { name } = JSON.parse(body) as { name: string };
      if (current || header.tables[tables.length]?.name !== name) throw bad("váratlan tábla");
      current = { name, rows: 0, digest: new RowDigest() };
    } else if (kind === "R" && current) {
      current.rows++;
      current.digest.add(body);
      await handlers.row?.(current.name, body);
    } else if (kind === "E" && current) {
      const stated = JSON.parse(body) as TableSummary;
      if (stated.name !== current.name || stated.rows !== current.rows || stated.digest !== current.digest.value()) throw bad(`eltérő tartalom (${current.name})`);
      tables.push(stated);
      await handlers.tableEnd?.(stated);
      current = undefined;
    } else if (kind === "F" && !current) { ended = true;
    } else { throw bad("ismeretlen sor"); }
  }
  if (!header || !ended || tables.length !== header.tables.length) throw bad("hiányzó befejezés");
  return { header, tables, rows: tables.reduce((sum, t) => sum + t.rows, 0) };
}

export const verifyBackup = (path: string, key: Buffer): Promise<BackupSummary> => walkBackup(path, key);

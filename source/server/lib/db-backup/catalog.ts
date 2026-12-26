import type pg from "pg";

/** Csak olvasó / író lekérdezés; a tesztben és a parancsban is egyetlen, kizárólagos kapcsolat. */
export type BackupClient = Pick<pg.ClientBase, "query">;

export interface BackupTable {
  name: string;
  columns: string[];
  /** Generált oszlopok: olvasáskor benne vannak a sorban, visszaíráskor a cél számolja újra. */
  generated: string[];
  dependsOn: string[];
}

/**
 * Nem mentett táblák: élő belépési titkok (`session`, `player_auth_codes`) és a migrációs napló, amelyet a cél saját migrációja tölt.
 */
export const EXCLUDED_TABLES: readonly string[] = ["session", "player_auth_codes", "_drizzle_migrations"];

export const quoteIdent = (name: string): string => `"${name.replaceAll('"', '""')}"`;

/**
 * Azonos szöveges alak minden szerveren: időzóna, lebegőpontos pontosság, bájtsor-forma. Tranzakción belül hívandó: a `SET LOCAL` a végén
 * megszűnik, így a Neon poolerén megosztott kapcsolat beállítása nem marad átállítva más kérésnek.
 */
export async function normalizeSession(client: BackupClient): Promise<void> {
  await client.query("SET LOCAL TIME ZONE 'UTC'; SET LOCAL extra_float_digits = 1; SET LOCAL bytea_output = 'hex'; SET LOCAL IntervalStyle = 'postgres'; SET LOCAL search_path = public");
}

export async function listBackupTables(client: BackupClient): Promise<BackupTable[]> {
  const { rows } = await client.query<BackupTable>(`
    SELECT c.relname AS name,
      (SELECT array_agg(a.attname::text ORDER BY a.attname) FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped) AS columns,
      (SELECT coalesce(array_agg(a.attname::text ORDER BY a.attname), '{}') FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated <> '') AS generated,
      (SELECT coalesce(array_agg(DISTINCT r.relname::text), '{}') FROM pg_constraint k JOIN pg_class r ON r.oid = k.confrelid WHERE k.conrelid = c.oid AND k.contype = 'f') AS "dependsOn"
    FROM pg_class c
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND NOT (c.relname = ANY($1::text[]))
    ORDER BY c.relname`, [EXCLUDED_TABLES]);
  return rows;
}

/** Hivatkozott tábla előbb. Kör vagy önhivatkozás esetén hiba: a soronkénti betöltés ott nem volna biztonságos. */
export function sortByDependency(tables: readonly BackupTable[]): BackupTable[] {
  const known = new Set(tables.map((t) => t.name));
  const done = new Set<string>();
  const sorted: BackupTable[] = [];
  let waiting = [...tables];
  while (waiting.length) {
    const ready = waiting.filter((t) => t.dependsOn.every((d) => !known.has(d) || done.has(d)));
    if (!ready.length) throw new Error(`Körkörös táblahivatkozás, a sorrend nem állapítható meg: ${waiting.map((t) => t.name).join(", ")}`);
    for (const t of ready) { sorted.push(t); done.add(t.name); }
    waiting = waiting.filter((t) => !done.has(t.name));
  }
  return sorted;
}

/**
 * Teljes, titkosított adatbázis-mentés (docs/teljes-mentes-uzemeltetes.md).
 *   npm run db:backup:key                         új titkosító kulcs
 *   npm run db:backup -- --out <mappa>            mentés a DATABASE_URL adatbázisból, utána ellenőrzés
 *   npm run db:backup:verify -- <fájl>            ellenőrzés adatbázis nélkül
 *   npm run db:backup:restore -- <fájl>           visszaállítás az ÜRES RESTORE_DATABASE_URL adatbázisba
 * A kimeneten kapcsolati cím, kulcs és sortartalom nem jelenik meg.
 */
import { randomBytes } from "node:crypto";
import { mkdir, stat } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import pg from "pg";
import { dumpDatabase, verifyBackup, type BackupSummary } from "../server/lib/db-backup/dump";
import { createBackupWriter, databaseFingerprint, parseBackupKey } from "../server/lib/db-backup/format";
import { restoreDatabase } from "../server/lib/db-backup/restore";

const sourceDir = fileURLToPath(new URL("../", import.meta.url));
const repoDir = resolve(sourceDir, "..");
const say = (text: string) => { process.stdout.write(`${text}\n`); };

class UsageError extends Error {}

/** Távoli kapcsolaton a tanúsítvány-ellenőrzés mindig kötelező — a címben lévő `sslmode` nem gyengítheti. */
async function connect(raw: string): Promise<pg.Client> {
  const url = new URL(raw);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  url.searchParams.delete("sslmode");
  const client = new pg.Client({ connectionString: url.href, connectionTimeoutMillis: 30_000, ...(local ? {} : { ssl: { rejectUnauthorized: true, ...(process.env.DATABASE_CA_CERT ? { ca: process.env.DATABASE_CA_CERT } : {}) } }) });
  await client.connect();
  return client;
}

function report(summary: BackupSummary): void {
  for (const t of summary.tables.filter((x) => x.rows > 0)) say(`  ${t.name}: ${t.rows} sor`);
  say(`Összesen: ${summary.tables.length} tábla, ${summary.rows} sor. A mentés ideje: ${summary.header.createdAt}`);
}

async function create(args: string[]): Promise<void> {
  const at = args.indexOf("--out");
  // A PowerShell elnyelheti a „--” jelet, ekkor az npm csak a mappát adja tovább: az önálló mappanév is érvényes.
  const out = at >= 0 ? args[at + 1] : args.find((a) => !a.startsWith("-"));
  if (!out) throw new UsageError("Add meg a célmappát: npm run db:backup -- --out D:\\websuli-mentesek");
  const dir = resolve(process.env.INIT_CWD ?? process.cwd(), out);
  const inside = relative(repoDir, dir);
  if (inside === "" || (!inside.startsWith("..") && !isAbsolute(inside))) throw new UsageError("A mentés nem kerülhet a repó mappájába. Válassz azon kívüli mappát.");
  const url = process.env.DATABASE_URL;
  if (!url) throw new UsageError("A DATABASE_URL nincs beállítva.");
  const key = parseBackupKey(process.env.BACKUP_ENCRYPTION_KEY);
  const fingerprint = databaseFingerprint(url);
  await mkdir(dir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 19).replace("T", "_").replaceAll(":", "");
  const path = join(dir, `websuli_${stamp}.wsbk`);
  const client = await connect(url);
  try {
    const writer = await createBackupWriter(path, key);
    try {
      await dumpDatabase(client, writer, { fingerprint });
      await writer.finish();
    } catch (error) { await writer.abort(); throw error; }
  } finally { await client.end(); }
  const summary = await verifyBackup(path, key);
  report(summary);
  say(`KÉSZ, ellenőrizve: ${path} (${Math.ceil((await stat(path)).size / 1024)} KB)`);
}

const fileArg = (args: string[]): string => {
  if (!args[0]) throw new UsageError("Add meg a mentésfájl útvonalát.");
  return resolve(process.env.INIT_CWD ?? process.cwd(), args[0]);
};

async function restore(args: string[]): Promise<void> {
  const path = fileArg(args);
  const url = process.env.RESTORE_DATABASE_URL;
  if (!url) throw new UsageError("A RESTORE_DATABASE_URL nincs beállítva: ide egy új, üres, migrált adatbázis címe kell.");
  // A mostani éles cím akkor is tiltott, ha a mentés régebbi, másik adatbázisból készült.
  if (process.env.DATABASE_URL && databaseFingerprint(process.env.DATABASE_URL) === databaseFingerprint(url)) throw new UsageError("A RESTORE_DATABASE_URL a jelenlegi DATABASE_URL adatbázisára mutat. Visszaállítani csak másik, üres adatbázisba lehet.");
  const client = await connect(url);
  try {
    report(await restoreDatabase(client, path, parseBackupKey(process.env.BACKUP_ENCRYPTION_KEY), { fingerprint: databaseFingerprint(url) }));
    say("KÉSZ: a visszaállított adat minden táblában megegyezik a mentéssel.");
  } finally { await client.end(); }
}

async function main(): Promise<void> {
  dotenv.config({ path: join(sourceDir, ".env"), quiet: true });
  const [command, ...args] = process.argv.slice(2);
  if (command === "create") return create(args);
  if (command === "restore") return restore(args);
  if (command === "verify") {
    report(await verifyBackup(fileArg(args), parseBackupKey(process.env.BACKUP_ENCRYPTION_KEY)));
    say("KÉSZ: a mentésfájl ép.");
    return;
  }
  if (command === "key") {
    say(`BACKUP_ENCRYPTION_KEY=${randomBytes(32).toString("hex")}`);
    say("Másold a source/.env fájlba, ÉS mentsd el a jelszókezelődbe. A kulcs nélkül a mentés nem nyitható meg.");
    return;
  }
  throw new UsageError("Ismeretlen parancs. Lehetséges: create, verify, restore, key.");
}

main().catch((error: unknown) => {
  process.stderr.write(`HIBA: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});

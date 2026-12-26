/**
 * Teljes adatbázis-mentés fájlformátuma (docs/specs/2026-12-26-elofizetes-s1-biztonsagi-alap.md, 4. pont).
 *
 * Fájl: `WSBK1\n` | 12 bájt IV | AES-256-GCM(gzip(sorok)) | 16 bájt hitelesítő címke.
 * Sorok: az első karakter a fajta — `H` fejléc, `T` tábla eleje, `R` adatsor, `E` tábla vége, `F` fájl vége. Az adatsor a PostgreSQL
 * `jsonb` szövege; a program nem értelmezi, így egyetlen típus sem veszít pontosságot.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { open, rename, rm } from "node:fs/promises";
import { Transform, type TransformCallback } from "node:stream";
import { finished, pipeline } from "node:stream/promises";
import { createGunzip, createGzip } from "node:zlib";

const MAGIC = Buffer.from("WSBK1\n", "ascii");
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEAD_BYTES = MAGIC.length + IV_BYTES;

export class BackupFormatError extends Error {
  constructor(message: string) { super(message); this.name = "BackupFormatError"; }
}

export function parseBackupKey(raw: string | undefined): Buffer {
  const text = raw?.trim() ?? "";
  if (!/^[0-9a-f]{64}$/i.test(text)) {
    throw new BackupFormatError("A BACKUP_ENCRYPTION_KEY hiányzik vagy hibás: pontosan 64 hexa karakter kell. Új kulcs: npm run db:backup:key");
  }
  return Buffer.from(text, "hex");
}

/** Ugyanaz az adatbázis → ugyanaz az érték, név és jelszó nélkül. A Neon közvetlen és `-pooler` címe azonosnak számít. */
export function databaseFingerprint(url: string): string {
  let parsed: URL;
  try { parsed = new URL(url); } catch { throw new BackupFormatError("Az adatbázis címe nem érvényes URL."); }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") throw new BackupFormatError("Az adatbázis címe nem PostgreSQL-cím.");
  // A pg a ?host= paramétert a cím elé helyezi: ilyen címről nem állapítható meg megbízhatóan, hová kapcsolódik.
  if (parsed.searchParams.has("host") || parsed.searchParams.has("hostaddr")) throw new BackupFormatError("A ?host= paraméteres adatbázis-cím nem használható.");
  const [first = "", ...rest] = parsed.hostname.toLowerCase().split(".");
  const host = [first.replace(/-pooler$/, ""), ...rest].join(".");
  const name = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  return createHash("sha256").update(`${host}:${parsed.port || "5432"}/${name}`).digest("hex");
}

const DIGEST_MODULUS = 1n << 256n;
/** Sorrendfüggetlen tartalmi lenyomat: a sorok sha256-értékeinek összege (az ismétlődő sor is számít). */
export class RowDigest {
  private sum = 0n;
  add(line: string): void {
    this.sum = (this.sum + BigInt(`0x${createHash("sha256").update(line, "utf8").digest("hex")}`)) % DIGEST_MODULUS;
  }
  value(): string { return this.sum.toString(16).padStart(64, "0"); }
}

export interface BackupWriter {
  line(text: string): Promise<void>;
  /** Lezárja a fájlt, és a `.part` nevet a véglegesre cseréli. */
  finish(): Promise<void>;
  /** Hiba esetén: a félkész fájl törlése. */
  abort(): Promise<void>;
}

export async function createBackupWriter(path: string, key: Buffer): Promise<BackupWriter> {
  const partial = `${path}.part`;
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const gzip = createGzip({ level: 6 });
  // A fájlban gyermekek adatai vannak: csak a futtató felhasználó olvashatja (Windowson a mappa jogosultsága dönt).
  const file = createWriteStream(partial, { flags: "wx", mode: 0o600 });
  file.write(Buffer.concat([MAGIC, iv]));
  const withTag = new Transform({
    transform(chunk: Buffer, _enc, done: TransformCallback) { done(null, chunk); },
    flush(done: TransformCallback) { done(null, cipher.getAuthTag()); },
  });
  const written = pipeline(gzip, cipher, withTag, file);
  // A hibát a line() / finish() adja vissza; enélkül a korai hiba kezeletlen elutasítás volna.
  let failure: unknown;
  written.catch((error: unknown) => { failure = error; });
  return {
    async line(text) {
      if (failure) throw failure;
      if (gzip.write(`${text}\n`, "utf8")) return;
      await Promise.race([new Promise<void>((resolve) => gzip.once("drain", resolve)), written]);
      if (failure) throw failure;
    },
    async finish() {
      gzip.end();
      await written;
      const handle = await open(partial, "r+");
      try { await handle.sync(); } finally { await handle.close(); }
      await rename(partial, path);
    },
    async abort() {
      gzip.destroy();
      await finished(file).catch(() => undefined);
      await rm(partial, { force: true });
    },
  };
}

async function readEnvelope(path: string): Promise<{ iv: Buffer; tag: Buffer; end: number }> {
  const handle = await open(path, "r");
  try {
    const { size } = await handle.stat();
    if (size <= HEAD_BYTES + TAG_BYTES) throw new BackupFormatError("A mentésfájl csonka vagy üres.");
    const head = Buffer.alloc(HEAD_BYTES);
    await handle.read(head, 0, HEAD_BYTES, 0);
    if (!head.subarray(0, MAGIC.length).equals(MAGIC)) throw new BackupFormatError("Ez nem WebSuli-mentésfájl.");
    const tag = Buffer.alloc(TAG_BYTES);
    await handle.read(tag, 0, TAG_BYTES, size - TAG_BYTES);
    return { iv: head.subarray(MAGIC.length), tag, end: size - TAG_BYTES - 1 };
  } finally { await handle.close(); }
}

/**
 * A mentés sorai. A hitelesítő címke csak a fájl végén ellenőrizhető, ezért a hívó a sorokból SEMMIT nem véglegesíthet, amíg a bejárás
 * hiba nélkül végig nem ért.
 */
export async function* readBackupLines(path: string, key: Buffer): AsyncGenerator<string> {
  const { iv, tag, end } = await readEnvelope(path);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const gunzip = createGunzip();
  const source = pipeline(createReadStream(path, { start: HEAD_BYTES, end }), decipher, gunzip);
  source.catch(() => undefined);
  let parts: Buffer[] = [];
  try {
    for await (const chunk of gunzip as AsyncIterable<Buffer>) {
      let from = 0;
      for (let at = chunk.indexOf(10, from); at !== -1; at = chunk.indexOf(10, from)) {
        parts.push(chunk.subarray(from, at));
        yield Buffer.concat(parts).toString("utf8");
        parts = [];
        from = at + 1;
      }
      if (from < chunk.length) parts.push(chunk.subarray(from));
    }
    await source;
  } catch (error) {
    if (error instanceof BackupFormatError) throw error;
    throw new BackupFormatError("A mentésfájl nem olvasható: sérült, módosult, vagy más kulccsal készült.");
  } finally { gunzip.destroy(); }
  if (parts.length) throw new BackupFormatError("A mentésfájl utolsó sora csonka.");
}

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { sortByDependency, type BackupTable } from "../server/lib/db-backup/catalog";
import { verifyBackup } from "../server/lib/db-backup/dump";
import { BackupFormatError, createBackupWriter, databaseFingerprint, parseBackupKey, readBackupLines, RowDigest } from "../server/lib/db-backup/format";

const key = randomBytes(32);
let dir = "";
before(async () => { dir = await mkdtemp(join(tmpdir(), "wsbk-")); });
after(async () => { await rm(dir, { recursive: true, force: true }); });

async function write(name: string, lines: string[]): Promise<string> {
  const path = join(dir, name);
  const writer = await createBackupWriter(path, key);
  for (const line of lines) await writer.line(line);
  await writer.finish();
  return path;
}
async function read(path: string, k = key): Promise<string[]> {
  const out: string[] = [];
  for await (const line of readBackupLines(path, k)) out.push(line);
  return out;
}

describe("teljes mentés – fájlformátum", () => {
  it("az ékezetes, üres, idézőjeles és több MB-os sor bájtra azonosan jön vissza", async () => {
    const lines = ["Hárvíztűrő tükörfúrógép 🦉", "", "R{\"a\":\"x\\ny\"}", `R${"ő".repeat(3 * 1024 * 1024)}`, "F"];
    assert.deepEqual(await read(await write("kor.wsbk", lines)), lines);
  });

  it("a fájlban olvasható személyes adat nincs", async () => {
    const path = await write("titok.wsbk", ["R{\"email\":\"szulo@websuli.example\"}"]);
    assert.equal((await readFile(path)).includes("szulo@"), false);
  });

  it("egyetlen megváltozott bájt, csonkítás vagy más kulcs hibát ad", async () => {
    const path = await write("ep.wsbk", Array.from({ length: 200 }, (_, i) => `R${i}`));
    const good = await readFile(path);
    for (const at of [8, 40, good.length - 3]) {
      const bad = Buffer.from(good);
      bad[at] = bad[at]! ^ 1;
      const file = join(dir, `hibas-${at}.wsbk`);
      await writeFile(file, bad);
      await assert.rejects(read(file), BackupFormatError, `bájt: ${at}`);
    }
    const short = join(dir, "csonka.wsbk");
    await writeFile(short, good.subarray(0, good.length - 20));
    await assert.rejects(read(short), BackupFormatError);
    await assert.rejects(read(path, randomBytes(32)), BackupFormatError);
    await writeFile(join(dir, "mas.wsbk"), "ez egy teljesen másik fájl, elég hosszú tartalommal");
    await assert.rejects(read(join(dir, "mas.wsbk")), /nem WebSuli-mentésfájl/);
  });

  it("a megszakított mentés nem hagy kész nevű fájlt, meglévőt nem ír felül", async () => {
    const path = join(dir, "felbe.wsbk");
    const writer = await createBackupWriter(path, key);
    await writer.line("H{}");
    await writer.abort();
    assert.equal(existsSync(path), false);
    assert.equal(existsSync(`${path}.part`), false);
  });

  it("a nem létező mappába írás hibát ad, nem akad el", async () => {
    const writer = await createBackupWriter(join(dir, "nincs", "x.wsbk"), key);
    await assert.rejects((async () => { await writer.line("H"); await writer.finish(); })());
  });

  it("az ellenőrzés a hiányzó sort és a hiányzó befejezést is jelzi", async () => {
    const table: BackupTable = { name: "t", columns: ["a"], generated: [], dependsOn: [] };
    const header = `H${JSON.stringify({ version: 1, createdAt: "2026-12-26T00:00:00.000Z", fingerprint: "x", tables: [table] })}`;
    const digest = new RowDigest(); digest.add("{\"a\":1}"); digest.add("{\"a\":2}");
    const end = `E${JSON.stringify({ name: "t", rows: 2, digest: digest.value() })}`;
    const all = [header, "T{\"name\":\"t\"}", "R{\"a\":1}", "R{\"a\":2}", end, "F{}"];
    assert.equal((await verifyBackup(await write("teljes.wsbk", all), key)).rows, 2);
    await assert.rejects(verifyBackup(await write("sorhiany.wsbk", all.filter((l) => l !== "R{\"a\":2}")), key), /eltérő tartalom/);
    await assert.rejects(verifyBackup(await write("veghiany.wsbk", all.slice(0, -1)), key), /hiányzó befejezés/);
    await assert.rejects(verifyBackup(await write("tablahiany.wsbk", [header, "F{}"]), key), /hiányzó befejezés/);
  });
});

describe("teljes mentés – segédek", () => {
  it("a kulcs pontosan 64 hexa karakter; a hibaüzenet az értéket nem írja ki", () => {
    assert.equal(parseBackupKey(` ${"aB".repeat(32)}\n`).length, 32);
    for (const bad of [undefined, "", "abc", "z".repeat(64), "a".repeat(63)]) assert.throws(() => parseBackupKey(bad), /64 hexa/);
    assert.throws(() => parseBackupKey("titkosErtek"), (e: Error) => !e.message.includes("titkosErtek"));
  });

  it("a Neon közvetlen és pooler címe ugyanaz, másik ág vagy adatbázis nem", () => {
    // A belépő rész külön szerepel: egyben e-mail-címnek látszana (tests/no-real-emails-guard.test.ts).
    const cim = (hely: string) => databaseFingerprint(`postgresql://a:b${"@"}${hely}`);
    const base = cim("ep-x-1.eu-central-1.aws.neon.tech/neondb?sslmode=require");
    assert.equal(cim("EP-x-1-pooler.eu-central-1.aws.neon.tech:5432/neondb"), base);
    assert.notEqual(cim("ep-y-2.eu-central-1.aws.neon.tech/neondb"), base);
    assert.notEqual(cim("ep-x-1.eu-central-1.aws.neon.tech/masik"), base);
    assert.throws(() => cim("valami/neondb?host=ep-x-1.neon.tech"), BackupFormatError);
    assert.throws(() => databaseFingerprint("nem cím"), BackupFormatError);
  });

  it("a lenyomat a sorrendtől független, az ismétlődést viszont számolja", () => {
    const of = (...lines: string[]) => { const d = new RowDigest(); lines.forEach((l) => d.add(l)); return d.value(); };
    assert.equal(of("a", "b"), of("b", "a"));
    assert.notEqual(of("a"), of("a", "a"));
    assert.notEqual(of("a", "a"), of("b", "b"));
  });

  it("a hivatkozott tábla kerül előre; a kör hiba", () => {
    const t = (name: string, ...dependsOn: string[]): BackupTable => ({ name, dependsOn, columns: [], generated: [] });
    assert.deepEqual(sortByDependency([t("lessons", "html_files"), t("html_files", "users"), t("users")]).map((x) => x.name), ["users", "html_files", "lessons"]);
    assert.throws(() => sortByDependency([t("a", "b"), t("b", "a")]), /Körkörös/);
    assert.throws(() => sortByDependency([t("a", "a")]), /Körkörös/);
  });
});

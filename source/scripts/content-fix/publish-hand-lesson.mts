// docs/specs/2026-12-28-tananyag-f19-kezi-lecke.md — kézzel írt lecke ellenőrzése és feltöltése, modell nélkül.
//
// Használat (a source/ mappából):
//   npx tsx scripts/content-fix/publish-hand-lesson.mts <lecke.json> <fogalmak.json> --dry            # csak ellenőriz, semmit nem ír
//   npx tsx scripts/content-fix/publish-hand-lesson.mts <lecke.json> <fogalmak.json> <admin-azonosító>
// A feltöltött lecke azonnal látszik a főoldalon: tanári átnézés és tulajdonosi igen kell előtte.
import fs from "node:fs";
import { eq } from "drizzle-orm";
import { db, dbPool } from "../../server/db";
import { publishHandLesson } from "../../server/studio/hand-lesson";
import { users } from "../../shared/schema";

const dry = process.argv.includes("--dry");
const [path, conceptPath, userId] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!path || !conceptPath || (!dry && !userId)) {
  console.error("Használat: publish-hand-lesson.mts <lecke.json> <fogalmak.json> --dry | <lecke.json> <fogalmak.json> <admin-azonosító>");
  process.exit(2);
}
let code = 0;
try {
  const read = (file: string): unknown => JSON.parse(fs.readFileSync(file, "utf8"));
  const lesson = read(path), concepts = read(conceptPath);
  if (!dry) {
    const [admin] = await db.select({ isAdmin: users.isAdmin }).from(users).where(eq(users.id, userId!));
    if (!admin?.isAdmin) throw new Error("A megadott felhasználó nem admin.");
  }
  console.log(JSON.stringify(await publishHandLesson(lesson, concepts, dry ? undefined : userId)));
} catch (error) {
  code = 1;
  console.log(`HIBA: ${error instanceof Error ? error.message.slice(0, 2000) : String(error)}`);
} finally {
  await dbPool.end();
}
process.exit(code);

// docs/specs/2026-12-28-tananyag-f18-kezdo-kor.md — koppintós (1–2. osztályos) lecke ellenőrzése és feltöltése, modell nélkül.
//
// Használat (a source/ mappából):
//   npx tsx scripts/content-fix/publish-tap-lesson.mts <lecke.json> --dry            # csak ellenőriz, semmit nem ír
//   npx tsx scripts/content-fix/publish-tap-lesson.mts <lecke.json> <admin-azonosító>
// A feltöltött lecke azonnal látszik a főoldalon: tanári átnézés és tulajdonosi igen kell előtte.
import fs from "node:fs";
import { eq } from "drizzle-orm";
import { db, dbPool } from "../../server/db";
import { publishTapLesson } from "../../server/tap-lessons";
import { users } from "../../shared/schema";

const dry = process.argv.includes("--dry");
const [path, userId] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!path || (!dry && !userId)) {
  console.error("Használat: publish-tap-lesson.mts <lecke.json> --dry | <lecke.json> <admin-azonosító>");
  process.exit(2);
}
let code = 0;
try {
  const raw: unknown = JSON.parse(fs.readFileSync(path, "utf8"));
  if (!dry) {
    const [admin] = await db.select({ isAdmin: users.isAdmin }).from(users).where(eq(users.id, userId!));
    if (!admin?.isAdmin) throw new Error("A megadott felhasználó nem admin.");
  }
  console.log(JSON.stringify(await publishTapLesson(raw, dry ? undefined : userId)));
} catch (error) {
  code = 1;
  console.log(`HIBA: ${error instanceof Error ? error.message.slice(0, 2000) : String(error)}`);
} finally {
  await dbPool.end();
}
process.exit(code);

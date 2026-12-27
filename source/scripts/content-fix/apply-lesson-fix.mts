// docs/specs/2026-12-27-lecke-szovegjavitas.md — jóváhagyott szövegjavítás strukturált leckéken, modell nélkül.
//
// Használat (a source/ mappából):
//   npx tsx scripts/content-fix/apply-lesson-fix.mts <javítások.json> --dry            # csak ellenőriz, semmit nem ír
//   npx tsx scripts/content-fix/apply-lesson-fix.mts <javítások.json> <admin-azonosító>
// Az ellenőrzés minden leckén lefut az első írás előtt. Írásnál leckénként teljes mentés készül (admin: Mentések → visszaállítás).
import fs from "node:fs";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, dbPool } from "../../server/db";
import { lessonTextFixSchema, runLessonTextFix } from "../../server/studio/lesson-text-fix";
import { users } from "../../shared/schema";

const dry = process.argv.includes("--dry");
const [path, userId] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!path || (!dry && !userId)) {
  console.error("Használat: apply-lesson-fix.mts <javítások.json> --dry | <javítások.json> <admin-azonosító>");
  process.exit(2);
}
let code = 0;
try {
  const fixes = z.array(lessonTextFixSchema).min(1).parse(JSON.parse(fs.readFileSync(path, "utf8")));
  if (!dry) {
    const [admin] = await db.select({ isAdmin: users.isAdmin }).from(users).where(eq(users.id, userId!));
    if (!admin?.isAdmin) throw new Error("A megadott felhasználó nem admin.");
  }
  for (const fix of fixes) console.log(JSON.stringify(await runLessonTextFix(fix)));
  if (!dry) for (const fix of fixes) console.log(JSON.stringify(await runLessonTextFix(fix, userId)));
  console.log(dry ? "KÉSZ: minden lecke ellenőrizve, semmi nem íródott." : "KÉSZ: minden lecke javítva.");
} catch (error) {
  code = 1;
  console.log(`HIBA: ${error instanceof Error ? error.message.slice(0, 800) : String(error)}`);
} finally {
  await dbPool.end();
}
process.exit(code);

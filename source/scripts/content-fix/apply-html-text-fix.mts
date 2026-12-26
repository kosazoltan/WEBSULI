// docs/specs/2026-12-07-html-szovegcsere-eszkoz.md — deterministic, model-free text-literal fixes for LEGACY HTML materials.
// Writes ONLY through storage.applyHtmlTextFix (text nodes / attribute values / script string literals; identical DOM structure;
// every find exactly once; full backup row). It is not a general HTML writer and does not bypass verifyLessonMethodHtml.
//
// Usage (from source/):
//   npx tsx scripts/content-fix/apply-html-text-fix.mts <fixes.json> --dry                       # diff only, read-only
//   npx tsx scripts/content-fix/apply-html-text-fix.mts <fixes.json> <admin-user-id> --backup-dir <dir> [--notes <text>]
// <fixes.json>: [{ "fileId": "...", "find": "...", "replace": "...", "label"?: "..." }, ...]
import fs from "node:fs";
import { eq } from "drizzle-orm";
import { db, dbPool } from "../../server/db";
import { storage } from "../../server/storage";
import { users } from "../../shared/schema";
import { parseHtmlTextFixList } from "../../server/improve/html-text-fix";
import { runHtmlTextFix } from "./html-text-fix-run";

const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i === -1 ? undefined : process.argv[i + 1]; };
const valueFlags = new Set(["--backup-dir", "--notes"]);
const positional = process.argv.slice(2).filter((a, i, all) => !a.startsWith("--") && !valueFlags.has(all[i - 1] ?? ""));
const [fixesPath, userId] = positional;
const dry = process.argv.includes("--dry");
const backupDir = arg("backup-dir");
if (!fixesPath || (!dry && (!userId || !backupDir))) {
  console.error("usage: apply-html-text-fix.mts <fixes.json> --dry | <fixes.json> <admin-user-id> --backup-dir <dir> [--notes <text>]");
  process.exit(2);
}

let code = 0;
try {
  const fixes = parseHtmlTextFixList(JSON.parse(fs.readFileSync(fixesPath, "utf8")));
  if (userId) {
    const [admin] = await db.select({ id: users.id, isAdmin: users.isAdmin }).from(users).where(eq(users.id, userId));
    if (!admin?.isAdmin) throw new Error("A megadott felhasználó nem admin.");
  }
  await runHtmlTextFix({
    fixes,
    dry,
    userId,
    backupDir,
    notes: arg("notes") ?? `Régi HTML szövegcsere (HTML-SZOVEGCSERE-ESZKOZ), ${fixes.length} csere — ${fixesPath.split(/[\\/]/).pop()}`,
    store: {
      getHtmlFile: async id => { const f = await storage.getHtmlFile(id); return f && { id: f.id, title: f.title, content: f.content }; },
      applyHtmlTextFix: (fileId, uid, input) => storage.applyHtmlTextFix(fileId, uid, input),
    },
    write: line => console.log(line),
  });
} catch (error) {
  code = 1;
  console.log(JSON.stringify({ status: "error", error: error instanceof Error ? error.message.slice(0, 800) : String(error) }));
} finally {
  await dbPool.end();
}
process.exit(code);

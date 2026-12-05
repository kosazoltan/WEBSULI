/**
 * KISFILM-KODBOL K4/K5 (docs/specs/2026-11-30-kisfilm-kodbol.md): kódos kisfilmek gyártása / pótlása publikált leckékre — folytatható
 * kötegszkript (a napi plafon nélkül, egyesével, a memóriaőrrel). A kész (videós vagy kódos) kisfilmet SOHA nem írja felül
 * (`clipTodo`), a gyártás ugyanaz az út, mint a szerveren (`makeAndStoreCodeClip`), a változat-forgatás determinisztikus.
 *
 * Használat (élő DB, a szolgáltatói kulcsok környezetből):
 *   bash D:/tmp/withlivedb.sh bash D:/tmp/withrenderkeys.sh npx tsx scripts/kisfilm-kod-potlas.mts --lesson <id> [--lesson <id>…] | --all
 *     [--cap <USD, alap 5>] [--out <mappa, alap D:/tmp/kisfilm-kodbol-potlas>] [--dry] [--max-chapters <n>]
 *     [--max-attempts <1–4, alap CLIP_MAX_ATTEMPTS = 2>]  (KISFILM-POTLAS-MARADEK: célzott 3. kör a kétszer bukott fejezetekre)
 * Napló: <out>/<lecke>.json (fejezetenként állapot, költség, változat, hossz, hibák), <out>/osszesito.json (halmozott költség —
 * újraindításkor innen folytat, a plafon a teljes futásra érvényes).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import { lessonSchema } from "../shared/lesson-schema";
import { clipBandFor } from "../shared/clip-style";

type Summary = { totalUsd: number; ready: number; failed: number; lessonsDone: string[]; stoppedBy?: string; updatedAt: string };

function args() {
  const a = process.argv.slice(2);
  const get = (k: string) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
  const lessons: string[] = [];
  a.forEach((x, i) => { if (x === "--lesson" && a[i + 1]) lessons.push(a[i + 1]); });
  return { lessons, all: a.includes("--all"), dry: a.includes("--dry"), cap: Number(get("--cap") ?? 5), out: get("--out") ?? "D:/tmp/kisfilm-kodbol-potlas", maxChapters: Number(get("--max-chapters") ?? Infinity), maxAttempts: a.includes("--max-attempts") ? get("--max-attempts") ?? "" : undefined };
}

async function main(): Promise<void> {
  const opt = args();
  if (!opt.all && !opt.lessons.length) { console.error("Adj meg --lesson <id> vagy --all kapcsolót."); process.exit(2); }
  if (!(opt.cap > 0)) { console.error("Érvénytelen --cap."); process.exit(2); }
  if (!opt.dry) process.env.CLIP_DB_READ_WRITE = "1";
  const { db } = await import("../server/db");
  const { dbClipStore } = await import("../server/lesson-clips-db");
  const { clipTodo, clipMediaBudgetBytes, makeAndStoreCodeClip, clipRssGrowthExceeded, clipBackfillMaxAttempts } = await import("../server/lesson-clips");
  let maxAttempts: number;
  try { maxAttempts = clipBackfillMaxAttempts(opt.maxAttempts); } catch (error) { console.error(error instanceof Error ? error.message : String(error)); process.exit(2); }
  // A médiakeret (LESSON_CLIP_MEDIA_MAX_MB, élesben 3072) a pótlásra is érvényes — ugyanaz a tár, mint a szerveré.
  const budget = clipMediaBudgetBytes();
  const { clipKeys, clipProviders, CLIP_TEXT_MODEL } = await import("../server/lesson-clips-providers");
  mkdirSync(opt.out, { recursive: true });
  const sumFile = path.join(opt.out, "osszesito.json");
  const summary: Summary = existsSync(sumFile) ? JSON.parse(readFileSync(sumFile, "utf8")) : { totalUsd: 0, ready: 0, failed: 0, lessonsDone: [], updatedAt: "" };
  delete summary.stoppedBy;
  const save = () => { summary.updatedAt = new Date().toISOString(); writeFileSync(sumFile, JSON.stringify(summary, null, 2)); };
  const keys = clipKeys();
  if (!keys && !opt.dry) { console.error("Hiányzik az OPENROUTER_API_KEY."); process.exit(1); }
  // KISFILM-HANG-402: a payment error (HTTP 402) stops the backfill instead of silently using the fallback voice.
  const deps = keys ? clipProviders(keys, {}, { billingAbort: true }) : null;
  let ids = opt.lessons;
  if (opt.all) {
    const { rows } = await db.execute(sql`SELECT id FROM lessons WHERE published_at IS NOT NULL ORDER BY published_at DESC`);
    ids = (rows as Array<{ id: unknown }>).map((r) => String(r.id));
  }
  console.log(`[potlas] ${ids.length} lecke, legfeljebb ${maxAttempts} próba/fejezet, plafon ${opt.cap} USD, eddig ${summary.totalUsd.toFixed(3)} USD${opt.dry ? " (száraz futás)" : ""}`);
  let chapters = 0, todoTotal = 0;
  // Nyugalmi memória a modulok (DB, tár, szolgáltatói kliensek) betöltése UTÁN (review #726): a memóriaőr az ehhez mért növekedést nézi.
  const baseRss = process.memoryUsage().rss;
  outer: for (const id of ids) {
    const row = await dbClipStore.lesson(id);
    const parsed = row?.publishedAt ? lessonSchema.safeParse(row.json) : null;
    if (!parsed?.success) continue;
    const lesson = parsed.data;
    const todo = clipTodo(lesson, await dbClipStore.rows(id), true, maxAttempts);
    if (!todo.length) continue;
    todoTotal += todo.length;
    if (opt.dry) { console.log(`[potlas] ${id} (${lesson.classroom}. o., ${lesson.subject}): ${todo.length} fejezet vár`); continue; }
    const logFile = path.join(opt.out, `${id}.json`);
    const log = existsSync(logFile) ? JSON.parse(readFileSync(logFile, "utf8")) as { chapters: unknown[] } : { title: lesson.title, classroom: lesson.classroom, subject: lesson.subject, chapters: [] as unknown[] };
    for (const section of todo) {
      if (summary.totalUsd + 0.08 > opt.cap) { summary.stoppedBy = `költségplafon (${opt.cap} USD)`; break outer; }
      if (chapters >= opt.maxChapters) { summary.stoppedBy = `--max-chapters ${opt.maxChapters}`; break outer; }
      if ((await dbClipStore.mediaBytes()) >= budget) { summary.stoppedBy = `médiakeret (${Math.round(budget / 1048576)} MB)`; break outer; }
      if (clipRssGrowthExceeded(baseRss, process.memoryUsage().rss)) { summary.stoppedBy = `memóriaőr (${Math.round(process.memoryUsage().rss / 1048576)} MB, induláskor ${Math.round(baseRss / 1048576)} MB)`; break outer; }
      // A szerver háttérköre ugyanazt a zárat használja: egyszerre csak egy gyártó dolgozik.
      // A zár alatt a várólistát ÚJRA olvassuk (review #725): ha közben a szerver háttérköre elkészítette a fejezetet, kihagyjuk —
      // különben a régi lista alapján újragyártanánk, és az upsert a kész kisfilmet felülírná.
      let outcome = null as Awaited<ReturnType<typeof makeAndStoreCodeClip>> | "kesz" | null;
      for (let wait = 0; wait < 20 && !outcome; wait++) {
        outcome = await dbClipStore.exclusive(async () => {
          const fresh = clipTodo(lesson, await dbClipStore.rows(id), true, maxAttempts).find((s) => s.sectionIndex === section.sectionIndex);
          if (!fresh) return "kesz" as const;
          return makeAndStoreCodeClip(dbClipStore, deps!, { lessonId: id, lesson, section: fresh, attempts: fresh.attempts + 1, band: clipBandFor(lesson.classroom), textModel: CLIP_TEXT_MODEL });
        });
        if (!outcome) await new Promise((r) => setTimeout(r, 30_000));
      }
      if (!outcome) { summary.stoppedBy = "a kisfilm-zár 10 percig foglalt"; break outer; }
      if (outcome === "kesz") { console.log(`[potlas] ${id} / ${section.sectionIndex + 1}. fejezet: közben elkészült — kihagyva`); continue; }
      chapters++;
      summary.totalUsd = Math.round((summary.totalUsd + outcome.usd) * 10000) / 10000;
      if (outcome.status === "ready") summary.ready++; else if (outcome.status === "failed") summary.failed++;
      log.chapters.push({ sectionIndex: section.sectionIndex, heading: section.heading, at: new Date().toISOString(), ...outcome });
      writeFileSync(logFile, JSON.stringify(log, null, 2));
      save();
      console.log(`[potlas] ${id} / ${section.sectionIndex + 1}. fejezet: ${outcome.status} ${outcome.variant ?? ""} ≈${outcome.usd} USD (össz. ${summary.totalUsd.toFixed(3)})`);
      if (outcome.status === "abort") { summary.stoppedBy = outcome.problems?.[0] ? `megszakítás: ${outcome.problems[0]}` : "megszakítás"; break outer; }
    }
    if (!summary.lessonsDone.includes(id)) summary.lessonsDone.push(id);
  }
  save();
  console.log(`[potlas] vége: ${summary.ready} kész, ${summary.failed} sikertelen, ${summary.totalUsd.toFixed(3)} USD${summary.stoppedBy ? `, megállt: ${summary.stoppedBy}` : ""}${opt.dry ? `, ${todoTotal} fejezet vár` : ""}`);
  process.exit(0);
}

void main().catch((error) => { console.error("[potlas] hiba:", error instanceof Error ? error.message : String(error)); process.exit(1); });

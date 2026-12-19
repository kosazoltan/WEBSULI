/**
 * KISFILM-KODBOL K4/K5 (docs/specs/2026-11-30-kisfilm-kodbol.md): kódos kisfilmek gyártása / pótlása publikált leckékre — folytatható
 * kötegszkript (a napi plafon nélkül, egyesével, a memóriaőrrel). A kész (videós vagy kódos) kisfilmet SOHA nem írja felül
 * (`clipTodo`), a gyártás ugyanaz az út, mint a szerveren (`makeAndStoreCodeClip`), a változat-forgatás determinisztikus.
 *
 * Használat (élő DB, a szolgáltatói kulcsok környezetből):
 *   bash D:/tmp/withlivedb.sh bash D:/tmp/withrenderkeys.sh npx tsx scripts/kisfilm-kod-potlas.mts --lesson <id> [--lesson <id>…] | --all
 *     [--cap <USD, alap 5>] [--out <mappa, alap D:/tmp/kisfilm-kodbol-potlas>] [--dry] [--max-chapters <n>] [--el-credit-budget <kredit>]
 *     [--max-attempts <1–4, alap CLIP_MAX_ATTEMPTS = 2>]  (KISFILM-POTLAS-MARADEK: célzott 3. kör a kétszer bukott fejezetekre)
 * ElevenLabs-elsődleges hangnál (LESSON_CLIP_TTS_PRIMARY=elevenlabs; KISFILM-ELEVENLABS-KOLTSEG, docs/specs/2026-12-05-kisfilm-elevenlabs-koltseg.md):
 * a karakterdíj (kredit × egységár) a fejezet USD-jében van; induláskor az előfizetésből (`/v1/user/subscription`) az egységár
 * (havidíj / keret) és a keretőr (90%); ha az előfizetés nem olvasható, kötelező a `--el-credit-budget` (a futás kreditkerete).
 * Napló: <out>/<lecke>.json (fejezetenként állapot, költség, változat, hossz, hibák), <out>/osszesito.json (halmozott költség —
 * újraindításkor innen folytat, a plafon a teljes futásra érvényes).
 */
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import { lessonSchema } from "../shared/lesson-schema";
import { clipBandFor } from "../shared/clip-style";
import { elevenLabsQuotaStop, elevenLabsUsdPerCredit, type ElevenLabsSubscription } from "../server/lesson-clips-tts";

type Summary = {
  totalUsd: number; ready: number; failed: number; lessonsDone: string[]; stoppedBy?: string; updatedAt: string;
  /** KISFILM-ELEVENLABS-KOLTSEG: cumulative ElevenLabs credits and their fee (already inside totalUsd), and the unit price used. */
  elevenLabsCredits?: number; elevenLabsUsd?: number; elevenLabsUnit?: { usdPerCredit: number; source: string; note: string; at: string };
};
/** Look-ahead credits of one code chapter (4 steps × ≤170 characters × up to 2 attempts, rounded up). */
const EL_CHAPTER_CREDITS = 1500;

/** The plan of the ElevenLabs key (`null` if the key may not read it — measured 12-05: 401 `missing_permissions`). Never logs the key. */
async function elevenLabsSubscription(key: string): Promise<(ElevenLabsSubscription & { character_count: number; character_limit: number }) | { error: string }> {
  try {
    const res = await fetch("https://api.elevenlabs.io/v1/user/subscription", { headers: { "xi-api-key": key }, signal: AbortSignal.timeout(20_000) });
    const json = await res.json().catch(() => ({})) as { tier?: unknown; character_count?: unknown; character_limit?: unknown; detail?: { status?: unknown } };
    if (!res.ok) return { error: `HTTP ${res.status} ${String(json.detail?.status ?? "").slice(0, 40)}`.trim() };
    const count = Number(json.character_count), limit = Number(json.character_limit);
    if (!Number.isFinite(count) || !Number.isFinite(limit) || limit <= 0) return { error: "hiányos előfizetés-válasz" };
    return { tier: String(json.tier ?? ""), character_count: count, character_limit: limit };
  } catch (error) { return { error: error instanceof Error ? error.message.slice(0, 80) : "ismeretlen hiba" }; }
}

function args() {
  const a = process.argv.slice(2);
  const get = (k: string) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
  const lessons: string[] = [];
  a.forEach((x, i) => { if (x === "--lesson" && a[i + 1]) lessons.push(a[i + 1]); });
  return { lessons, all: a.includes("--all"), dry: a.includes("--dry"), cap: Number(get("--cap") ?? 5), out: get("--out") ?? "D:/tmp/kisfilm-kodbol-potlas", maxChapters: Number(get("--max-chapters") ?? Infinity), elCreditBudget: get("--el-credit-budget") === undefined ? undefined : Number(get("--el-credit-budget")), maxAttempts: a.includes("--max-attempts") ? get("--max-attempts") ?? "" : undefined };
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
  const { CODE_CLIP_UNIT_USD } = await import("../server/lesson-clips-code");
  const { clipKeys, clipProviders, CLIP_TEXT_MODEL } = await import("../server/lesson-clips-providers");
  mkdirSync(opt.out, { recursive: true });
  // One backfill per output directory: the shared summary (spend total) must not be read / overwritten by two runs at once.
  if (!opt.dry) {
    const lockFile = path.join(opt.out, ".potlas.lock");
    const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === "EPERM"; } };
    const readPid = () => { try { return Number(readFileSync(lockFile, "utf8").trim()); } catch { return NaN; } };
    const busy = (pid: number) => { console.error(`[potlas] másik pótló fut ebben a mappában (pid ${pid}); egyszerre egy futás lehet.`); process.exit(2); };
    const create = () => { try { writeFileSync(lockFile, String(process.pid), { flag: "wx" }); return true; } catch (e) { if ((e as NodeJS.ErrnoException).code === "EEXIST") return false; throw e; } };
    let held = create();
    if (!held) {
      const pid = readPid();
      if (Number.isInteger(pid) && pid > 0 && alive(pid)) busy(pid);
      // Reclaiming a stale lock is itself mutually exclusive (exclusive takeover guard): two runners that both saw the same dead pid
      // cannot delete each other's NEW lock — the loser re-reads the lock under the guard and finds the winner alive.
      const guard = `${lockFile}.takeover`;
      try { if (Date.now() - statSync(guard).mtimeMs > 60_000) rmSync(guard, { force: true }); } catch { /* no guard */ }
      try { writeFileSync(guard, String(process.pid), { flag: "wx" }); } catch { console.error("[potlas] másik pótló éppen átveszi az elavult zárat; próbáld újra."); process.exit(2); }
      try {
        const again = readPid();
        if (Number.isInteger(again) && again > 0 && alive(again)) busy(again);
        rmSync(lockFile, { force: true });
        held = create();
      } finally { rmSync(guard, { force: true }); }
    }
    if (!held) { console.error("[potlas] a futászár foglalt."); process.exit(2); }
    process.on("exit", () => { try { rmSync(lockFile, { force: true }); } catch { /* best effort */ } });
  }
  const sumFile = path.join(opt.out, "osszesito.json");
  const summary: Summary = existsSync(sumFile) ? JSON.parse(readFileSync(sumFile, "utf8")) : { totalUsd: 0, ready: 0, failed: 0, lessonsDone: [], updatedAt: "" };
  delete summary.stoppedBy;
  const save = () => { summary.updatedAt = new Date().toISOString(); writeFileSync(sumFile, JSON.stringify(summary, null, 2)); };
  const keys = clipKeys();
  if (!keys && !opt.dry) { console.error("Hiányzik az OPENROUTER_API_KEY."); process.exit(1); }
  // KISFILM-ELEVENLABS-KOLTSEG: with ElevenLabs first, the unit price comes from the plan (fee / credit limit) and a credit guard
  // stops at 90% of the plan (or at --el-credit-budget when the plan is not readable — fail closed without either).
  let elPlan: { character_count: number; character_limit: number } | null = null;
  let elUnit = 0;
  const elFirst = !!keys?.elevenLabs && keys.tts?.primary?.trim().toLowerCase() === "elevenlabs";
  if (elFirst && keys?.elevenLabs && !opt.dry) {
    const sub = await elevenLabsSubscription(keys.elevenLabs);
    const unit = elevenLabsUsdPerCredit("error" in sub ? null : sub);
    if ("error" in sub) {
      console.log(`[potlas] ElevenLabs-előfizetés nem olvasható (${sub.error}); egységár: ${unit.usdPerCredit} USD/kredit (${unit.source}: ${unit.note})`);
      if (!(Number(opt.elCreditBudget) > 0)) { console.error("[potlas] ElevenLabs-elsődleges hang: az előfizetés nem olvasható, add meg a --el-credit-budget <kredit> kapcsolót."); process.exit(2); }
    } else {
      elPlan = sub;
      console.log(`[potlas] ElevenLabs-előfizetés: ${sub.tier}, ${sub.character_count}/${sub.character_limit} kredit (${Math.round((sub.character_count / sub.character_limit) * 1000) / 10}%); egységár ${unit.usdPerCredit} USD/kredit (${unit.source}: ${unit.note})`);
    }
    elUnit = unit.usdPerCredit;
    keys.tts = { ...keys.tts!, elevenLabsUsdPerCredit: unit.usdPerCredit };
    summary.elevenLabsUnit = { ...unit, at: new Date().toISOString() };
  }
  let runCredits = 0;
  // KISFILM-HANG-402: a payment error (HTTP 402) stops the backfill instead of silently using the fallback voice.
  const deps = keys ? clipProviders(keys, {}, { billingAbort: true }) : null;
  if (deps && !opt.dry) console.log(`[potlas] hangsorrend: ${(deps.ttsOrder ?? []).join(" → ") || "nincs"}`);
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
      // A hangra félretett kereten felül minden új szöveghívás előtt legyen fedezet.
      const chatBudgetUsd = opt.cap - summary.totalUsd - 0.08 - EL_CHAPTER_CREDITS * elUnit;
      if (chatBudgetUsd < CODE_CLIP_UNIT_USD.chat) { summary.stoppedBy = `költségplafon (${opt.cap} USD)`; break outer; }
      if (elPlan && elevenLabsQuotaStop(elPlan, runCredits + EL_CHAPTER_CREDITS)) { summary.stoppedBy = `ElevenLabs-keret 90% (${elPlan.character_count}+${runCredits}/${elPlan.character_limit} kredit)`; break outer; }
      if (elFirst && !elPlan && opt.elCreditBudget && runCredits + EL_CHAPTER_CREDITS > opt.elCreditBudget) { summary.stoppedBy = `ElevenLabs-kreditkeret (${runCredits}/${opt.elCreditBudget} kredit)`; break outer; }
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
          const canRepeatVoice = (spent: number) => {
            const next = runCredits + spent + EL_CHAPTER_CREDITS;
            if (elPlan) return !elevenLabsQuotaStop(elPlan, next);
            return !elFirst || (opt.elCreditBudget !== undefined && next <= opt.elCreditBudget);
          };
          const chapterDeps = { ...deps!, chatBudgetUsd, canRepeatVoice };
          return makeAndStoreCodeClip(dbClipStore, chapterDeps, { lessonId: id, lesson, section: fresh, attempts: fresh.attempts + 1, band: clipBandFor(lesson.classroom), textModel: CLIP_TEXT_MODEL, producer: "backfill" });
        });
        if (!outcome) await new Promise((r) => setTimeout(r, 30_000));
      }
      if (!outcome) { summary.stoppedBy = "a kisfilm-zár 10 percig foglalt"; break outer; }
      if (outcome === "kesz") { console.log(`[potlas] ${id} / ${section.sectionIndex + 1}. fejezet: közben elkészült — kihagyva`); continue; }
      chapters++;
      summary.totalUsd = Math.round((summary.totalUsd + outcome.usd) * 10000) / 10000;
      if (outcome.credits) {
        runCredits += outcome.credits;
        summary.elevenLabsCredits = (summary.elevenLabsCredits ?? 0) + outcome.credits;
        summary.elevenLabsUsd = Math.round(((summary.elevenLabsUsd ?? 0) + outcome.credits * elUnit) * 10000) / 10000;
      }
      if (outcome.status === "ready") summary.ready++; else if (outcome.status === "failed") summary.failed++;
      log.chapters.push({ sectionIndex: section.sectionIndex, heading: section.heading, at: new Date().toISOString(), ...outcome });
      writeFileSync(logFile, JSON.stringify(log, null, 2));
      save();
      console.log(`[potlas] ${id} / ${section.sectionIndex + 1}. fejezet: ${outcome.status} ${outcome.variant ?? ""} ≈${outcome.usd} USD (össz. ${summary.totalUsd.toFixed(3)}${outcome.credits ? `; ElevenLabs ${outcome.credits} kredit ≈${Math.round(outcome.credits * elUnit * 10000) / 10000} USD, futás ${runCredits} kredit` : ""})`);
      if (outcome.status === "abort") { summary.stoppedBy = outcome.problems?.[0] ? `megszakítás: ${outcome.problems[0]}` : "megszakítás"; break outer; }
    }
    if (!summary.lessonsDone.includes(id)) summary.lessonsDone.push(id);
  }
  save();
  console.log(`[potlas] vége: ${summary.ready} kész, ${summary.failed} sikertelen, ${summary.totalUsd.toFixed(3)} USD${summary.stoppedBy ? `, megállt: ${summary.stoppedBy}` : ""}${opt.dry ? `, ${todoTotal} fejezet vár` : ""}`);
  process.exit(0);
}

void main().catch((error) => { console.error("[potlas] hiba:", error instanceof Error ? error.message : String(error)); process.exit(1); });

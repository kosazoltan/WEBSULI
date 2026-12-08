/**
 * KISFILM-AOEDE-UJRAHANG (docs/specs/2026-12-01-kisfilm-aoede-ujrahang.md): a `--since` után készült KÉSZ kódos kisfilmek hangja
 * újra Gemini/Aoede-del — a forgatókönyv marad (`revoiceCodeClip`, szöveghívás nincs). Soros, a kisfilm-zár alatt, folytatható
 * (<out>/kesz.json), az első hibánál megáll (nincs csendes tartalékhang). A régi hang árva lesz; a meglévő árva-takarítás viszi el.
 * KISFILM-HANG-NAPI-KVOTA: a Gemini napi kvótájának kimerülésekor `megállt: Gemini napi kvóta` (nem hiba; a fejezet holnap jön),
 * OpenAI-ra NEM vált. Közös kvóta-állapot a helyi folyamatok közt: `LESSON_CLIP_TTS_QUOTA_FILE=<fájl>`. A kisfilm-zárra
 * sorban áll (`wait`): a pótló fejezetenként azonnal újra veszi, egyszeri próbával sosem jutna hozzá (mérve 2026-12-02, 20/20).
 *
 * Használat (élő DB, kulcsok környezetből):
 *   bash D:/tmp/withlivedb.sh bash D:/tmp/withrenderkeys.sh npx tsx scripts/kisfilm-ujrahang.mts --since 2026-11-30T23:00:00Z
 *     [--dry] [--cap <USD, alap 3>] [--max <n>] [--out <mappa, alap D:/tmp/kisfilm-ujrahang>]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import { lessonSchema } from "../shared/lesson-schema";
import { clipBandFor } from "../shared/clip-style";
import { codeClipSchema } from "../shared/clip-scene";

/** KISFILM-KLIP-HANG-TAROLAS: the voice this batch makes — clips already on it are skipped. */
const REVOICE_TARGET = "gemini/Aoede";

type Summary = { totalUsd: number; done: string[]; failed: string[]; stoppedBy?: string; updatedAt: string };

function args() {
  const a = process.argv.slice(2);
  const get = (k: string) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
  return { since: get("--since") ?? "", dry: a.includes("--dry"), cap: Number(get("--cap") ?? 3), max: Number(get("--max") ?? Infinity), out: get("--out") ?? "D:/tmp/kisfilm-ujrahang" };
}

async function main(): Promise<void> {
  const opt = args();
  if (!opt.since || Number.isNaN(Date.parse(opt.since))) { console.error("Adj meg --since <ISO időpont> kapcsolót."); process.exit(2); }
  if (!(opt.cap > 0)) { console.error("Érvénytelen --cap."); process.exit(2); }
  if (!opt.dry) process.env.CLIP_DB_READ_WRITE = "1";
  const { db } = await import("../server/db");
  const { dbClipStore } = await import("../server/lesson-clips-db");
  const { eligibleSections } = await import("../server/lesson-clips");
  const { codeClipCostUsd, revoiceCodeClip, revoiceMaxUsd } = await import("../server/lesson-clips-code");
  const { revoiceTodo } = await import("../server/lesson-clips-voice");
  const { OWNER_CHOSEN_VOICES } = await import("../shared/clip-voice");
  const { clipKeys, clipProviders, CLIP_TEXT_MODEL } = await import("../server/lesson-clips-providers");
  const { geminiDayQuota } = await import("../server/lesson-clips-tts-quota");
  mkdirSync(opt.out, { recursive: true });
  const sumFile = path.join(opt.out, "kesz.json");
  const summary: Summary = existsSync(sumFile) ? JSON.parse(readFileSync(sumFile, "utf8")) : { totalUsd: 0, done: [], failed: [], updatedAt: "" };
  delete summary.stoppedBy;
  const save = () => { summary.updatedAt = new Date().toISOString(); writeFileSync(sumFile, JSON.stringify(summary, null, 2)); };
  // #735 review: `only: "gemini"` pins the provider, the voice comes from LESSON_CLIP_TTS_GEMINI_VOICE — this batch is Aoede
  const voiceOverride = process.env.LESSON_CLIP_TTS_GEMINI_VOICE?.trim();
  if (voiceOverride && voiceOverride.toLowerCase() !== "aoede") {
    console.error(`LESSON_CLIP_TTS_GEMINI_VOICE=${voiceOverride}: az újrahangolás Aoede-re szól — töröld vagy állítsd Aoede-re.`);
    process.exit(1);
  }
  const keys = clipKeys();
  if (!keys?.gemini && !opt.dry) { console.error("Hiányzik a GEMINI_API_KEY (az Aoede-hanghoz)."); process.exit(1); }
  const deps = keys ? clipProviders(keys) : null;
  // KISFILM-KLIP-HANG-TAROLAS: a clip already narrated by gemini/Aoede or by an owner-chosen ElevenLabs narrator stays as it is
  // (owner rule 12-05: finished clips stay); `to_jsonb(...)->>'voice'` reads
  // NULL when the column (migrations/0052) is not there yet, so a dry run works before the deploy too.
  const { rows } = await db.execute(sql`SELECT lesson_id, section_index, to_jsonb(lesson_clips)->>'voice' AS voice FROM lesson_clips
    WHERE status = 'ready' AND clip->>'kind' = 'code' AND created_at >= ${opt.since}::timestamptz ORDER BY created_at`);
  const { todo, skipped } = revoiceTodo((rows as Array<{ lesson_id: unknown; section_index: unknown; voice: unknown }>).map((r) => ({
    lessonId: String(r.lesson_id), sectionIndex: Number(r.section_index), voice: typeof r.voice === "string" ? r.voice : null })), [REVOICE_TARGET, ...OWNER_CHOSEN_VOICES], summary.done);
  console.log(`[ujrahang] ${todo.length} kisfilm vár (--since ${opt.since}), ${skipped} már ${REVOICE_TARGET} / ElevenLabs-hangú — kihagyva, eddig ${summary.done.length} kész, ${summary.totalUsd.toFixed(3)} USD${opt.dry ? " (száraz futás)" : ""}`);
  let n = 0;
  for (const { id, idx } of todo) {
    if (opt.dry) { console.log(`[ujrahang] ${id} / ${idx + 1}. fejezet`); continue; }
    if (n >= opt.max) { summary.stoppedBy = `--max ${opt.max}`; break; }
    // #735 review: reserve a full worst case (every step × every speech attempt), not a guess
    if (summary.totalUsd + revoiceMaxUsd() > opt.cap) { summary.stoppedBy = `költségplafon (${opt.cap} USD)`; break; }
    // KISFILM-HANG-NAPI-KVOTA: no Aoede left today (this or another local process saw the daily 429) → stop, no OpenAI voice
    const spent = geminiDayQuota.exhausted();
    if (spent) { summary.stoppedBy = `Gemini napi kvóta (${spent.quotaId}, ${spent.day} Pacific)`; break; }
    // the clip backfill re-takes the same lock right after each chapter: queue for it (the backfill's own try-lock then waits)
    const outcome = await revoiceOne(id, idx);
    if (!outcome) { summary.stoppedBy = "a kisfilm-zár foglalt"; break; }
    n++;
    summary.totalUsd = Math.round((summary.totalUsd + (outcome.usd ?? 0)) * 10000) / 10000;
    if ("problem" in outcome && outcome.problem) {
      const quota = geminiDayQuota.exhausted();
      if (quota) {
        // not a failure of this chapter: the old (Nova) voice stays, the chapter is re-voiced on a later quota day
        summary.stoppedBy = `Gemini napi kvóta (${quota.quotaId}, ${quota.day} Pacific)`;
        save();
        console.log(`[ujrahang] ${id} / ${idx + 1}. fejezet: Gemini napi kvóta — a régi hang marad, megállás`);
        break;
      }
      summary.failed.push(`${id}:${idx}`);
      summary.stoppedBy = `hiba: ${outcome.problem}`;
      save();
      console.log(`[ujrahang] ${id} / ${idx + 1}. fejezet: HIBA ${outcome.problem}`);
      break;
    }
    summary.done.push(`${id}:${idx}`);
    save();
    console.log(`[ujrahang] ${id} / ${idx + 1}. fejezet: kész ${Math.round((outcome.ms ?? 0) / 100) / 10} mp ≈${outcome.usd} USD (össz. ${summary.totalUsd.toFixed(3)})`);
  }
  save();
  console.log(`[ujrahang] vége: ${summary.done.length} kész, ${summary.failed.length} hiba, ${summary.totalUsd.toFixed(3)} USD${summary.stoppedBy ? `, megállt: ${summary.stoppedBy}` : ""}`);
  process.exit(0);

  function revoiceOne(id: string, idx: number) {
    return dbClipStore.exclusive(async (signal) => {
      const lessonRow = await dbClipStore.lesson(id);
      const parsed = lessonRow ? lessonSchema.safeParse(lessonRow.json) : null;
      if (!parsed?.success) return { problem: "a lecke nem olvasható" };
      const lesson = parsed.data;
      const row = (await dbClipStore.rows(id)).find((r) => r.sectionIndex === idx && r.status === "ready");
      const clip = row ? codeClipSchema.safeParse(row.clip) : null;
      if (!row || !clip?.success) return { problem: "nincs kész kódos kisfilm" };
      const section = eligibleSections(lesson).find((s) => s.sectionIndex === idx);
      if (!section) return { problem: "a fejezet már nem jogosult" };
      const theme = (lesson as { experience?: { theme?: string } }).experience?.theme;
      const input = { title: lesson.title, subject: lesson.subject, classroom: lesson.classroom, heading: section.heading, source: section.source, animateIndexes: [], lessonId: id, sectionIndex: idx, theme };
      const result = await revoiceCodeClip(clip.data, input, clipBandFor(lesson.classroom), deps!, dbClipStore.putMedia);
      const usd = codeClipCostUsd(result.stats);
      if (!("clip" in result)) return { problem: result.problems.join(" | ").slice(0, 300), usd };
      // KISFILM-KLIP-HANG-TAROLAS: the re-voiced row stores its new voice (set on the row so the upsert below stays as it is).
      row.voice = result.voice;
      // #735 review: the lock connection broke → another worker may own the clip now; do not write
      if (signal?.aborted) return { problem: "a kisfilm-zár elveszett (nincs írás)", usd };
      await dbClipStore.upsert({ ...row, status: "ready", clip: result.clip, model: `code:${CLIP_TEXT_MODEL}`, producer: "revoice" });
      return { usd, ms: result.stats.ms };
    }, { wait: true });
  }
}

void main().catch((error) => { console.error("[ujrahang] hiba:", error instanceof Error ? error.message : String(error)); process.exit(1); });

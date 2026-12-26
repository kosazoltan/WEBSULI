/**
 * KISFILM-NYELVI-NATIV-HANG re-voice (docs/specs/2026-12-03-kisfilm-nyelvi-nativ-hang.md; owner 12-03: „ellenőrizd hogy az
 * elkészült nyelvi filmek helyesek-e és javítsd”). Input: the audit (`kisfilm-nyelvi-audit.mts` → audit.json). For every language
 * clip whose narration has foreign segments (read by the Hungarian voice) or a text fix: ONLY the voice (and, with a fix, the
 * narration text) is made again — the scene / visual / video stays. Hungarian narrator (ElevenLabs via OpenRouter, Csaba / Vera by
 * grade) + native en-US segments. Idempotent (<out>/ujrahang.json + a code clip that already has `langSpans` is skipped),
 * interruptible (state saved after every clip), cost log, cost cap.
 *
 *   --dry                       plan + cost estimate, no paid call, no write
 *   --local <dir>               paid voice, NO DB write: per clip <dir>/<lesson>-<n>/uj.mp3 (+ regi.mp3, terv.json) — listening sample
 *   --write                     the live DB is written (only after the merge + go-live; the main session starts it)
 *   [--cap <USD, 15>] [--max <n>] [--only <lessonId[:fejezet] prefix>] [--no-fixes] [--audit <audit.json>] [--out <dir>]
 *
 *   bash D:/tmp/withlivedb.sh bash D:/tmp/withrenderkeys.sh npx tsx scripts/kisfilm-nyelvi-ujrahang.mts --dry
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { clipForeignLang, parseLangMarks } from "../shared/clip-lang";
import { LANG_GATE } from "../shared/clip-lang-gate";
import { clipVoiceHasNative } from "../shared/clip-voice";
import { acquireLock, nativeRevoiceRow, planRevoice, revoiceDone, markRevoiceDone, revoiceLangGate, sameNarration, type AuditClip } from "./kisfilm-nyelvi-lib";

/** `pending`: the paid spend of the clip being written (saved BEFORE the DB write; an interrupted run adds it on resume). */
type State = { pending?: { key: string; usd: number }; totalUsd: number; done: string[]; doneTexts?: Record<string, string[]>; failed: Array<{ key: string; problem: string }>; log: Array<{ key: string; usd: number; ms?: number; fixes: number; at: string }>; stoppedBy?: string; updatedAt: string };

function args() {
  const a = process.argv.slice(2);
  const get = (k: string) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
  return {
    dry: a.includes("--dry"), write: a.includes("--write"), local: get("--local"), cap: Number(get("--cap") ?? 15), max: Number(get("--max") ?? Infinity),
    only: get("--only"), again: a.includes("--again"), fixes: !a.includes("--no-fixes"), audit: get("--audit") ?? "D:/tmp/kisfilm-nyelvi/audit.json", out: get("--out") ?? "D:/tmp/kisfilm-nyelvi",
  };
}

async function main(): Promise<void> {
  const opt = args();
  if (!Number.isFinite(opt.cap) || opt.cap < 0) { console.error(`Érvénytelen --cap érték (véges, nemnegatív USD-szám kell, pl. 0.5): ${opt.cap}`); process.exit(2); }
  if ([opt.dry, opt.write, !!opt.local].filter(Boolean).length !== 1) { console.error("Pontosan egy mód: --dry | --local <mappa> | --write"); process.exit(2); }
  const audit = JSON.parse(readFileSync(opt.audit, "utf8")) as { clips: Record<string, AuditClip> };
  const plans = Object.values(audit.clips).filter((c) => !opt.only || c.key.startsWith(opt.only)).flatMap((c) => { const p = planRevoice(c, { fixes: opt.fixes }); return p ? [{ clip: c, plan: p }] : []; });
  // KISFILM-NYELVI-SZEGMENS-OSSZEVONAS (owner 12-12): `--again` re-voices the already native clips with the merged + trimmed join,
  // the most fragmented first (most foreign units), so a cost cap stops at the least gaining ones.
  if (opt.again) plans.sort((x, y) => y.plan.foreignUnits - x.plan.foreignUnits);
  // nyelvkapu (owner rule 2026-12-05, accent ban): a clip whose texts would give a voice the wrong language has no plan — listed here.
  const gated = Object.values(audit.clips).filter((c) => !opt.only || c.key.startsWith(opt.only)).flatMap((c) => { const g = c.error ? [] : revoiceLangGate(c, { fixes: opt.fixes }); return g.length ? [{ key: c.key, g }] : []; });
  if (gated.length) {
    console.log(`[nyelvi-ujrahang] ${LANG_GATE}: ${gated.length} kisfilm kihagyva (akcentus-tilalom; előbb jelölés-javítás: kisfilm-nyelvi-audit.mts --repair-marks)`);
    for (const x of gated.slice(0, 20)) console.log(`  ${x.key}: ${x.g.slice(0, 3).join(" | ").slice(0, 300)}`);
  }
  const estimate = plans.reduce((n, p) => n + p.plan.estimateUsd, 0);
  console.log(`[nyelvi-ujrahang] ${plans.length} kisfilm (kódos ${plans.filter((p) => p.clip.kind === "code").length}, videós ${plans.filter((p) => p.clip.kind === "video").length}), szövegjavítás ${plans.filter((p) => p.plan.fixes).length}; becsült költség ${estimate.toFixed(2)} USD (≈${(estimate / Math.max(1, plans.length)).toFixed(3)} USD / kisfilm; egységesítés esetén legfeljebb ×2)`);
  if (opt.dry) { for (const p of plans.slice(0, 20)) console.log(`  ${p.plan.key} ${p.clip.kind} idegen ${p.plan.foreignUnits}/${p.plan.texts.length} javítás ${p.plan.fixes} ≈${p.plan.estimateUsd} USD`); process.exit(0); }
  const outDir = opt.local ?? opt.out;
  mkdirSync(outDir, { recursive: true });
  const stateFile = path.join(outDir, "ujrahang.json");
  const state: State = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")) : { totalUsd: 0, done: [], failed: [], log: [], updatedAt: "" };
  delete state.stoppedBy;
  // one run per state file (two runs would voice the same clips twice and overwrite each other's cost log)
  try { acquireLock(stateFile); } catch (error) { console.error(`[nyelvi-ujrahang] ${error instanceof Error ? error.message : String(error)}`); process.exit(3); }
  // an interrupted run died between the paid synthesis and its final state save: that spend counts (the clip itself is skipped below)
  if (state.pending) { state.totalUsd = Math.round((state.totalUsd + state.pending.usd) * 10000) / 10000; console.log(`[nyelvi-ujrahang] félbeszakadt futás költsége pótolva: ${state.pending.key} ${state.pending.usd} USD`); delete state.pending; }
  const save = () => { state.updatedAt = new Date().toISOString(); writeFileSync(stateFile, JSON.stringify(state, null, 2)); };
  if (opt.write) process.env.CLIP_DB_READ_WRITE = "1";
  const { sql } = await import("drizzle-orm");
  const { db } = await import("../server/db");
  const { dbClipStore, loadClipMedia } = await import("../server/lesson-clips-db");
  const { eligibleSections, CLIP_SPEECH_ATTEMPTS } = await import("../server/lesson-clips");
  const { lessonSchema } = await import("../shared/lesson-schema");
  const { clipBandFor, clipVoiceForClassroom } = await import("../shared/clip-style");
  const { codeClipSchema } = await import("../shared/clip-scene");
  const { clip2Schema } = await import("../shared/lesson-clip");
  const { codeClipCostUsd, revoiceCodeClip } = await import("../server/lesson-clips-code");
  const { revoiceVideoClipNative } = await import("../server/lesson-clips-lang");
  const { clipKeys, clipProviders } = await import("../server/lesson-clips-providers");
  const { mp3Concat } = await import("../server/lesson-clips-tts");
  const keys = clipKeys();
  if (!keys) { console.error("Hiányzik az OPENROUTER_API_KEY."); process.exit(1); }
  // Owner decision 2026-12-02: the narrator is ElevenLabs via OpenRouter (Csaba / Vera) — pinned for this batch.
  keys.tts = { ...(keys.tts ?? { geminiVoice: "Aoede", openAiVoice: "nova" }), primary: "openrouter-elevenlabs" };
  const deps = clipProviders(keys);
  const only = "openrouter-elevenlabs";
  let n = 0;
  for (const { clip: a, plan } of plans) {
    if (revoiceDone(state, plan.key, a.texts)) continue;
    if (n >= opt.max) { state.stoppedBy = `--max ${opt.max}`; break; }
    // worst case: every speech check retried CLIP_SPEECH_ATTEMPTS times, and a text fix falls back to a second full attempt
    const voiceReserve = CLIP_SPEECH_ATTEMPTS * plan.estimateUsd;
    if (state.totalUsd + (plan.fixes ? 2 : 1) * voiceReserve > opt.cap) { state.stoppedBy = `költségplafon (${opt.cap} USD)`; break; }
    const lang = clipForeignLang(a.subject)!;
    const run = async (signal?: AbortSignal): Promise<{ problem?: string; usd: number; ms?: number; skipped?: string; stopped?: string }> => {
      const lessonRow = await dbClipStore.lesson(a.lessonId);
      const parsed = lessonRow ? lessonSchema.safeParse(lessonRow.json) : null;
      if (!parsed?.success) return { problem: "a lecke nem olvasható", usd: 0 };
      const lesson = parsed.data;
      const row = (await dbClipStore.rows(a.lessonId)).find((r) => r.sectionIndex === a.sectionIndex && r.status === "ready");
      if (!row) return { problem: "nincs kész kisfilm", usd: 0 };
      const { rows: modelRows } = await db.execute(sql`SELECT model FROM lesson_clips WHERE lesson_id = ${a.lessonId} AND section_index = ${a.sectionIndex}`);
      const model = String((modelRows[0] as { model?: unknown } | undefined)?.model ?? "");
      const media = new Map<string, Buffer>();
      const putMedia = opt.write ? dbClipStore.putMedia : async (_k: string, _m: string, bytes: Buffer) => { const id = (await import("../server/lesson-clip-media")).mediaId(bytes); media.set(id, bytes); return id; };
      let newClip: unknown, usd = 0, ms: number, oldAudio: string[], newAudio: string[], voice: string | null;
      const code = codeClipSchema.safeParse(row.clip);
      if (code.success) {
        // a pending text fix still needs the re-voice: the native mark proves only the voice language, not that the new fix is applied
        if (!opt.again && !plan.fixes && code.data.steps.some((s) => s.langSpans?.length && s.audio)) return { skipped: "már natív szegmenses", usd: 0 };
        // the audit's texts must be the clip's current narration (never old narration next to new visuals): a changed clip needs a new audit
        if (!sameNarration(a.texts, code.data.steps.map((s) => s.say))) return { problem: "a kisfilm szövege az audit óta megváltozott — új audit kell", usd: 0 };
        const section = eligibleSections(lesson).find((s) => s.sectionIndex === a.sectionIndex);
        if (!section) return { problem: "a fejezet már nem jogosult", usd: 0 };
        const theme = (lesson as { experience?: { theme?: string } }).experience?.theme;
        const input = { title: lesson.title, subject: lesson.subject, classroom: lesson.classroom, heading: section.heading, source: section.source, animateIndexes: [], lessonId: a.lessonId, sectionIndex: a.sectionIndex, theme };
        const attempt = async (texts: string[], reserveFallback = false) => {
          const steps = code.data.steps.map((s, i) => {
            const p = parseLangMarks(texts[i], lang.code);
            if ("error" in p) throw new Error(`${i + 1}. lépés: ${p.error}`);
            const { langSpans: _old, ...rest } = s;
            return { ...rest, say: p.say, ...(p.spans.length ? { langSpans: p.spans } : {}) };
          });
          const chatBudgetUsd = opt.cap - state.totalUsd - usd - (reserveFallback ? 2 : 1) * voiceReserve;
          return revoiceCodeClip({ ...code.data, steps }, input, clipBandFor(lesson.classroom), { ...deps, chatBudgetUsd }, putMedia, only);
        };
        let result = await attempt(plan.texts, !!plan.fixes);
        usd += codeClipCostUsd(result.stats);
        if (!("clip" in result) && plan.fixes) {
          if (result.stopped || state.totalUsd + usd + voiceReserve > opt.cap) return { stopped: result.stopped ? result.problems.join(" | ") : "költségplafon", usd };
          console.log(`[nyelvi-ujrahang] ${plan.key}: a javított szöveg nem ment át (${result.problems.join(" | ").slice(0, 200)}) — az eredeti szöveg natív szegmensekkel`);
          result = await attempt(a.texts.map((t, i) => a.marked[i] ?? t));
          usd += codeClipCostUsd(result.stats);
        }
        if (!("clip" in result) && result.stopped) return { stopped: result.problems.join(" | "), usd };
        if (!("clip" in result)) return { problem: result.problems.join(" | ").slice(0, 300), usd };
        newClip = result.clip; ms = result.stats.ms; voice = result.voice;
        oldAudio = code.data.steps.flatMap((s) => (s.audio ? [s.audio] : [])); newAudio = result.clip.steps.flatMap((s) => (s.audio ? [s.audio] : []));
      } else {
        const video = clip2Schema.safeParse(row.clip);
        if (!video.success) return { problem: "a kisfilm nem olvasható", usd: 0 };
        // idempotency marker of a video clip: the stored voice label has a native part once the re-voice was written
        if (!opt.again && !plan.fixes && clipVoiceHasNative(row.voice)) return { skipped: "már natív hangú (tárolt hangcímke)", usd: 0 };
        if (!sameNarration(a.texts, video.data.scenes.map((s) => s.say))) return { problem: "a kisfilm szövege az audit óta megváltozott — új audit kell", usd: 0 };
        const result = await revoiceVideoClipNative(video.data, plan.texts, clipVoiceForClassroom(lesson.classroom), lang, deps, putMedia, only);
        usd += codeClipCostUsd({ chats: 0, speeches: result.stats.speeches, hears: result.stats.speeches, timings: 0, ttsUsd: result.stats.ttsUsd });
        if (!("clip" in result)) return { problem: result.problems.join(" | ").slice(0, 300), usd };
        newClip = result.clip; ms = result.clip.scenes.reduce((s, x) => s + (x.ms ?? 0), 0); voice = result.voice;
        oldAudio = video.data.scenes.flatMap((s) => (s.audio ? [s.audio] : [])); newAudio = result.clip.scenes.flatMap((s) => (s.audio ? [s.audio] : []));
      }
      if (opt.write) {
        if (signal?.aborted) return { problem: "a kisfilm-zár elveszett (nincs írás)", usd };
        // write-ahead: the paid spend is on disk before the DB write (a stop right after it must not lose it from the cap accounting)
        state.pending = { key: plan.key, usd }; save();
        // #866: the row stores its voice (narrator + native) and producer — a NULL voice would make the narrator re-voicer redo it.
        await dbClipStore.upsert(nativeRevoiceRow(row, { clip: newClip, model, voice, only, narrator: clipVoiceForClassroom(lesson.classroom).name }));
      } else {
        try {
          const dir = path.join(outDir, `${a.lessonId.slice(0, 8)}-${a.sectionIndex + 1}`);
          mkdirSync(dir, { recursive: true });
          const gap = { padMs: 250 };
          writeFileSync(path.join(dir, "uj.mp3"), await mp3Concat(newAudio.map((id) => ({ bytes: media.get(id)!, ...gap }))));
          const olds = (await Promise.all(oldAudio.map((id) => loadClipMedia(id)))).flatMap((m) => (m ? [{ bytes: m.bytes, ...gap }] : []));
          if (olds.length) writeFileSync(path.join(dir, "regi.mp3"), await mp3Concat(olds));
          writeFileSync(path.join(dir, "terv.json"), JSON.stringify({ key: plan.key, lesson: a.lessonTitle, heading: a.heading, kind: a.kind, texts: plan.texts, issues: a.issues, usd, ms, voice, clip: newClip }, null, 2));
        } catch (error) {
          // the synthesis is already paid: return the spend with the problem so it is booked and saved (a throw would lose it from the cap accounting)
          return { problem: `helyi export hiba: ${error instanceof Error ? error.message : String(error)}`.slice(0, 300), usd };
        }
      }
      return { usd, ms };
    };
    const outcome = opt.write ? await dbClipStore.exclusive((signal) => run(signal)) : await run();
    if (!outcome) { state.stoppedBy = "a kisfilm-zár foglalt"; break; }
    n++;
    delete state.pending; // the spend is booked just below, in the same save
    state.totalUsd = Math.round((state.totalUsd + outcome.usd) * 10000) / 10000;
    if (outcome.stopped) { state.stoppedBy = outcome.stopped; save(); break; }
    if (outcome.skipped) { markRevoiceDone(state, plan.key, a.texts); save(); console.log(`[nyelvi-ujrahang] ${plan.key}: kihagyva (${outcome.skipped})`); continue; }
    if (outcome.problem) { state.failed.push({ key: plan.key, problem: outcome.problem }); save(); console.log(`[nyelvi-ujrahang] ${plan.key}: HIBA ${outcome.problem}`); continue; }
    markRevoiceDone(state, plan.key, a.texts);
    state.log.push({ key: plan.key, usd: outcome.usd, ms: outcome.ms, fixes: plan.fixes, at: new Date().toISOString() });
    save();
    console.log(`[nyelvi-ujrahang] ${plan.key}: kész ${Math.round((outcome.ms ?? 0) / 100) / 10} mp ≈${outcome.usd} USD (össz. ${state.totalUsd.toFixed(3)})`);
  }
  save();
  console.log(`[nyelvi-ujrahang] vége: ${state.done.length} kész, ${state.failed.length} hiba, ${state.totalUsd.toFixed(3)} USD${state.stoppedBy ? `, megállt: ${state.stoppedBy}` : ""}`);
  process.exit(0);
}

if (process.argv[1] && /kisfilm-nyelvi-ujrahang\.mts$/.test(process.argv[1].replace(/\\/g, "/"))) void main().catch((error) => { console.error("[nyelvi-ujrahang] hiba:", error instanceof Error ? error.message : String(error)); process.exit(1); });

/**
 * KISFILM-KLIP-HANG-TAROLAS (docs/specs/2026-12-06-kisfilm-klip-hang-tarolas.md): pure helpers of the one-off voice backfill
 * (`kisfilm-klip-hang-backfill.mts`). The local clip runs are SERIAL (CLIP_PARALLEL = 1, the backfill / re-voice scripts loop one
 * chapter at a time), so the `hang: <provider>/<voice>` lines up to a chapter's closing line belong to that chapter.
 */

export type VoiceLogEvent = {
  lessonId: string; sectionIndex: number; status: "ready" | "failed";
  /** Closing-line time (ms); an untimed closing line takes the last timestamp seen in the file. null = none seen yet. */
  at: number | null;
  /** The determined final voice label, or null (no voice line / mixed without a successful unification / failed). */
  voice: string | null;
  /** Distinct voice labels heard in the chapter's segment. */
  voices: string[];
  file: string;
};

const TS = /^\[(\d{4}-\d{2}-\d{2}T[\d:.]+Z)\]/;
const HANG = /\[lesson-clips\] hang: ([a-z0-9-]+)\/([^\s(]+) \(/;
const UNIFY = /\[lesson-clips\] vegyes hang a fejezetben \([^)]*\) — az egész kisfilm ([a-z0-9-]+) hangon készül/;
const UNIFY_FAIL = /\[lesson-clips\] a hang egységesítése nem sikerült/;
const CLOSERS: Array<{ re: RegExp; status: (m: RegExpExecArray) => "ready" | "failed" }> = [
  { re: /\[lesson-clips\] kódos kész: (\S+) \/ (\d+)\. fejezet/, status: () => "ready" },
  { re: /\[lesson-clips\] kódos nem készült el \((\S+) \/ (\d+)\. fejezet/, status: () => "failed" },
  { re: /\[lesson-clips\] kész: (\S+) \/ (\d+)\. fejezet/, status: () => "ready" },
  { re: /\[lesson-clips\] nem készült el \((\S+) \/ (\d+)\. fejezet/, status: () => "failed" },
  { re: /\[lesson-clips\] leállítás miatt megszakadt \((\S+) \/ (\d+)\. fejezet/, status: () => "failed" },
  { re: /^\[ujrahang\] (\S+) \/ (\d+)\. fejezet: (kész|HIBA)/, status: (m) => (m[3] === "kész" ? "ready" : "failed") },
];

export function parseVoiceLog(text: string, file = ""): VoiceLogEvent[] {
  const events: VoiceLogEvent[] = [];
  let lastAt: number | null = null;
  let heard: string[] = [];
  let unify: string | null = null;
  let unifyFailed = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trimEnd();
    const ts = TS.exec(line);
    const lineAt = ts ? Date.parse(ts[1]) : null;
    if (lineAt !== null && !Number.isNaN(lineAt)) lastAt = lineAt;
    const hang = HANG.exec(line);
    if (hang) { heard.push(`${hang[1]}/${hang[2]}`); continue; }
    const u = UNIFY.exec(line);
    if (u) { unify = u[1]; continue; }
    if (UNIFY_FAIL.test(line)) { unifyFailed = true; continue; }
    for (const closer of CLOSERS) {
      const m = closer.re.exec(line);
      if (!m) continue;
      const status = closer.status(m);
      const voices = [...new Set(heard)];
      let voice: string | null = null;
      if (status === "ready") {
        if (voices.length === 1) voice = voices[0];
        else if (voices.length > 1 && unify && !unifyFailed) voice = [...heard].reverse().find((l) => l.startsWith(`${unify}/`)) ?? null;
      }
      events.push({ lessonId: m[1], sectionIndex: Number(m[2]) - 1, status, at: lineAt ?? lastAt, voice, voices, file });
      heard = []; unify = null; unifyFailed = false;
      break;
    }
  }
  return events;
}

export type BackfillRow = { lessonId: string; sectionIndex: number; updatedAt: number; voice: string | null };
export type BackfillReason = "egyertelmu" | "mar-kitoltve" | "nincs-naplo" | "tobb-esemeny" | "vegyes-hang" | "nincs-hangsor";
export type BackfillDecision = { lessonId: string; sectionIndex: number; voice: string | null; reason: BackfillReason; file?: string };

/**
 * A row gets a voice ONLY from exactly one ready event of the same chapter whose closing time is within `windowMs` of the row's
 * `updated_at` (the write that produced the stored clip) and whose voice is unambiguous. Identical events from several log files
 * (tee copies) count once. Everything else stays NULL, with the reason.
 */
export function decideBackfill(rows: readonly BackfillRow[], events: readonly VoiceLogEvent[], windowMs = 120_000): BackfillDecision[] {
  const byChapter = new Map<string, VoiceLogEvent[]>();
  const seen = new Set<string>();
  for (const e of events) {
    if (e.status !== "ready" || e.at === null) continue;
    const key = `${e.lessonId}:${e.sectionIndex}`;
    const dedupe = `${key}:${e.at}:${e.voice}:${e.voices.join(",")}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    byChapter.set(key, [...(byChapter.get(key) ?? []), e]);
  }
  return rows.map((r) => {
    const base = { lessonId: r.lessonId, sectionIndex: r.sectionIndex };
    if (r.voice) return { ...base, voice: null, reason: "mar-kitoltve" as const };
    const near = (byChapter.get(`${r.lessonId}:${r.sectionIndex}`) ?? []).filter((e) => Math.abs((e.at as number) - r.updatedAt) <= windowMs);
    if (!near.length) return { ...base, voice: null, reason: "nincs-naplo" as const };
    if (near.length > 1) return { ...base, voice: null, reason: "tobb-esemeny" as const };
    const [e] = near;
    if (e.voice) return { ...base, voice: e.voice, reason: "egyertelmu" as const, file: e.file };
    return { ...base, voice: null, reason: e.voices.length > 1 ? "vegyes-hang" as const : "nincs-hangsor" as const, file: e.file };
  });
}

export function summarizeBackfill(decisions: readonly BackfillDecision[]): { total: number; byVoice: Record<string, number>; byReason: Record<string, number> } {
  const byVoice: Record<string, number> = {}, byReason: Record<string, number> = {};
  for (const d of decisions) {
    byReason[d.reason] = (byReason[d.reason] ?? 0) + 1;
    if (d.voice) byVoice[d.voice] = (byVoice[d.voice] ?? 0) + 1;
  }
  return { total: decisions.length, byVoice, byReason };
}

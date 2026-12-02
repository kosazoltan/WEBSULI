import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * KISFILM-HANG-NAPI-KVOTA (owner decision 2026-12-02): once the Gemini TTS daily quota is used up, the narration is OpenAI for
 * the rest of the Google quota day. Google resets per-day quotas at midnight Pacific time, so the day key is the
 * America/Los_Angeles calendar date (DST-aware via Intl).
 *
 * State: in-process (shared by every `clipProviders` instance — the server builds one per worker round) and, when
 * `LESSON_CLIP_TTS_QUOTA_FILE` is set, a small JSON file so separate local processes (clip backfill, Aoede re-voicer) see each
 * other's exhaustion. The Render server runs without the file: after a restart one more (free) 429 re-discovers the state.
 */
export const GOOGLE_QUOTA_TIME_ZONE = "America/Los_Angeles";
const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: GOOGLE_QUOTA_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });

/** The Google quota day (`YYYY-MM-DD`, Pacific calendar date) of an instant. */
export function pacificDay(now: Date): string {
  return dayFormat.format(now);
}

export type GeminiDayQuotaState = { day: string; quotaId: string };
export type GeminiDayQuota = {
  /** The exhausted state of the CURRENT Pacific day, or `null` (a state of an earlier day has expired). */
  exhausted(): GeminiDayQuotaState | null;
  /** Records that the daily quota is used up for the current Pacific day (memory + optional shared file). */
  markExhausted(quotaId: string): void;
  /** `true` exactly once per quota day in this process — the caller writes its single log line. */
  firstNotice(day: string): boolean;
};

function readState(file: string): GeminiDayQuotaState | null {
  try {
    const json = JSON.parse(readFileSync(file, "utf8")) as { day?: unknown; quotaId?: unknown };
    if (typeof json?.day !== "string" || typeof json.quotaId !== "string") return null;
    return { day: json.day, quotaId: json.quotaId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 80) };
  } catch {
    return null;
  }
}

export function createGeminiDayQuota(opts: { file?: string | (() => string | undefined); now?: () => Date } = {}): GeminiDayQuota {
  const now = opts.now ?? (() => new Date());
  const fileOf = () => (typeof opts.file === "function" ? opts.file() : opts.file);
  let memory: GeminiDayQuotaState | null = null;
  let noticed = "";
  return {
    exhausted() {
      const today = pacificDay(now());
      if (memory?.day === today) return memory;
      const file = fileOf();
      const shared = file ? readState(file) : null;
      if (shared?.day !== today) return null;
      memory = shared;
      return shared;
    },
    markExhausted(quotaId) {
      const at = now();
      memory = { day: pacificDay(at), quotaId };
      const file = fileOf();
      if (!file) return;
      // Best effort (write + rename, so a reader never sees half a file); the in-process state holds even if the disk fails.
      try {
        mkdirSync(path.dirname(file), { recursive: true });
        const tmp = `${file}.${process.pid}.tmp`;
        writeFileSync(tmp, JSON.stringify({ ...memory, at: at.toISOString() }));
        renameSync(tmp, file);
      } catch {
        /* the in-process state still skips Gemini for this process */
      }
    },
    firstNotice(day) {
      if (noticed === day) return false;
      noticed = day;
      return true;
    },
  };
}

/** The process-wide state (the file comes from `LESSON_CLIP_TTS_QUOTA_FILE`, read lazily). */
export const geminiDayQuota: GeminiDayQuota = createGeminiDayQuota({ file: () => process.env.LESSON_CLIP_TTS_QUOTA_FILE?.trim() || undefined });

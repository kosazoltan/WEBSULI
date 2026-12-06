import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CLIP_BAND_STYLE } from "../shared/clip-style";
import { clipProviders } from "../server/lesson-clips-providers";
import { GeminiDailyQuotaError, geminiDailyQuotaId } from "../server/lesson-clips-tts";
import { createGeminiDayQuota, pacificDay } from "../server/lesson-clips-tts-quota";
import { unifyVoice } from "../server/lesson-clips";
import { logger } from "../server/lib/logger";

// KISFILM-HANG-NAPI-KVOTA (owner decision 2026-12-02): once the Gemini TTS daily quota is used up (HTTP 429
// RESOURCE_EXHAUSTED, quotaId `GenerateRequestsPerDayPerProjectPerModel`, Tier 1 = 100 requests/day), the voice is OpenAI for
// the rest of the Google quota day (until Pacific midnight) — no Gemini request, no abort, one log line per day.

const VOICE = CLIP_BAND_STYLE[Object.keys(CLIP_BAND_STYLE)[0] as keyof typeof CLIP_BAND_STYLE].voice;

function mp3(tag: string, frames = 40): Buffer {
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0x64]);
  frame.write(tag, 8, "latin1");
  return Buffer.concat(Array.from({ length: frames }, () => frame));
}
const tag = (b: Buffer) => b.toString("latin1", 8, 12);

const quotaBody = (quotaId: string) => JSON.stringify({
  error: {
    code: 429, status: "RESOURCE_EXHAUSTED", message: "You exceeded your current quota",
    details: [{ "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations: [{ quotaMetric: "generativelanguage.googleapis.com/generate_requests_per_model_per_day", quotaId, quotaValue: "100" }] }],
  },
});
const PAID_DAY = "GenerateRequestsPerDayPerProjectPerModel";
const FREE_DAY = "GenerateRequestsPerDayPerProjectPerModel-FreeTier";
const PAID_MINUTE = "GenerateRequestsPerMinutePerProjectPerModel";
const geminiOk = () => JSON.stringify({ candidates: [{ finishReason: "STOP", content: { parts: [{ inlineData: { mimeType: "audio/L16;rate=24000", data: Buffer.alloc(4800).toString("base64") } }] } }] });

/** Fake provider network: the first `okGemini` Gemini calls answer with audio, the rest with `body` (HTTP 429). */
async function withFakeNet<T>(body: string, run: (calls: { gemini: number; openai: number }) => Promise<T>, okGemini = 0): Promise<T> {
  const realFetch = globalThis.fetch;
  const calls = { gemini: 0, openai: 0 };
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes("generativelanguage")) {
      calls.gemini++;
      return calls.gemini <= okGemini ? new Response(geminiOk(), { status: 200 }) : new Response(body, { status: 429 });
    }
    calls.openai++;
    return new Response(mp3("NOVA"), { status: 200 });
  }) as typeof fetch;
  try { return await run(calls); } finally { globalThis.fetch = realFetch; }
}

const keys = { openRouter: "or", gemini: "gk", openAi: "ok" };
const opts = (dayQuota: ReturnType<typeof createGeminiDayQuota>, extra: Record<string, unknown> = {}) => ({ toMp3: async () => mp3("GEMI"), retryWaitMs: 0, dayQuota, ...extra });
const quotaLines = (calls: Array<{ arguments: unknown[] }>) => calls.filter((c) => String(c.arguments[0]).includes("napi kvóta"));

test("KISFILM-HANG-NAPI-KVOTA: only a PerDay quota id is a daily quota", () => {
  assert.equal(geminiDailyQuotaId(quotaBody(PAID_DAY)), PAID_DAY);
  assert.equal(geminiDailyQuotaId(quotaBody(FREE_DAY)), FREE_DAY);
  assert.equal(geminiDailyQuotaId(quotaBody(PAID_MINUTE)), null);
  assert.equal(geminiDailyQuotaId(quotaBody("GenerateRequestsPerMinutePerProjectPerModel-FreeTier")), null);
  assert.equal(geminiDailyQuotaId("not json"), null);
});

test("KISFILM-HANG-NAPI-KVOTA: pacificDay follows America/Los_Angeles (Google's daily quota reset)", () => {
  assert.equal(pacificDay(new Date("2026-12-02T07:59:00Z")), "2026-12-01", "23:59 PST");
  assert.equal(pacificDay(new Date("2026-12-02T08:00:00Z")), "2026-12-02", "00:00 PST");
  assert.equal(pacificDay(new Date("2026-07-01T06:59:00Z")), "2026-06-30", "23:59 PDT");
  assert.equal(pacificDay(new Date("2026-07-01T07:00:00Z")), "2026-07-01", "00:00 PDT");
});

test("KISFILM-HANG-NAPI-KVOTA: daily 429 → one Gemini request, OpenAI voice, no abort even with billingAbort", async () => {
  const warns = mock.method(logger, "warn", () => undefined);
  try {
    await withFakeNet(quotaBody(PAID_DAY), async (calls) => {
      const quota = createGeminiDayQuota();
      const deps = clipProviders(keys, {}, opts(quota, { billingAbort: true }));
      const first = await deps.speech!("Szia!", VOICE);
      assert.equal(tag(first), "NOVA");
      assert.equal((first as Buffer & { tts?: string }).tts, "openai");
      assert.equal(calls.gemini, 1, "the daily 429 is not retried");
      // the rest of the day: no Gemini request at all, also from a NEW chain instance (the server builds one per round)
      await deps.speech!("Még egy mondat.", VOICE);
      const next = clipProviders(keys, {}, opts(quota));
      assert.equal(tag(await next.speech!("Harmadik mondat.", VOICE)), "NOVA");
      assert.equal(calls.gemini, 1, "Gemini is skipped until Pacific midnight");
      assert.equal(calls.openai, 3);
    });
    const lines = quotaLines(warns.mock.calls);
    assert.equal(lines.length, 1, "one log line per day");
    assert.match(String(lines[0].arguments[0]), new RegExp(`${PAID_DAY}.*OpenAI`));
  } finally { warns.mock.restore(); }
});

test("KISFILM-HANG-NAPI-KVOTA: a free-tier daily quota switches too, with one 🚨 line (billing check)", async () => {
  const errors = mock.method(logger, "error", () => undefined);
  try {
    await withFakeNet(quotaBody(FREE_DAY), async (calls) => {
      const deps = clipProviders(keys, {}, opts(createGeminiDayQuota(), { billingAbort: true }));
      assert.equal(tag(await deps.speech!("Szia!", VOICE)), "NOVA");
      assert.equal(tag(await deps.speech!("Még egy.", VOICE)), "NOVA");
      assert.equal(calls.gemini, 1);
    });
    const lines = quotaLines(errors.mock.calls);
    assert.equal(lines.length, 1);
    assert.match(String(lines[0].arguments[0]), /🚨.*FreeTier/);
  } finally { errors.mock.restore(); }
});

test("KISFILM-HANG-NAPI-KVOTA: the quota day ends at Pacific midnight — Gemini is first again", async () => {
  let now = new Date("2026-12-02T07:30:00Z");
  const quota = createGeminiDayQuota({ now: () => now });
  await withFakeNet(quotaBody(PAID_DAY), async (calls) => {
    const deps = clipProviders(keys, {}, opts(quota));
    await deps.speech!("Szia!", VOICE);
    assert.ok(quota.exhausted());
    now = new Date("2026-12-02T08:00:01Z");
    assert.equal(quota.exhausted(), null);
    await deps.speech!("Új nap.", VOICE);
    assert.equal(calls.gemini, 2, "a new quota day tries Gemini again");
  });
});

test("KISFILM-HANG-NAPI-KVOTA: the state file is shared between processes (local backfill ↔ re-voicer)", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "napi-kvota-"));
  try {
    const file = path.join(dir, "kvota.json");
    createGeminiDayQuota({ file }).markExhausted(PAID_DAY);
    const other = createGeminiDayQuota({ file });
    assert.equal(other.exhausted()?.quotaId, PAID_DAY);
    await withFakeNet(quotaBody(PAID_DAY), async (calls) => {
      const deps = clipProviders(keys, {}, opts(other));
      assert.equal(tag(await deps.speech!("Szia!", VOICE)), "NOVA");
      assert.equal(calls.gemini, 0, "another process already saw the daily quota");
    });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("KISFILM-HANG-NAPI-KVOTA: a per-minute 429 stays a retry (3 requests), the day is not marked", async () => {
  await withFakeNet(quotaBody(PAID_MINUTE), async (calls) => {
    const quota = createGeminiDayQuota();
    const deps = clipProviders(keys, {}, opts(quota));
    assert.equal(tag(await deps.speech!("Szia!", VOICE)), "NOVA");
    assert.equal(calls.gemini, 3);
    assert.equal(quota.exhausted(), null);
  });
});

test("KISFILM-HANG-NAPI-KVOTA: only: gemini (Aoede re-voice) never switches to OpenAI", async () => {
  await withFakeNet(quotaBody(PAID_DAY), async (calls) => {
    const quota = createGeminiDayQuota();
    const deps = clipProviders(keys, {}, opts(quota));
    await assert.rejects(deps.speech!("Szia!", VOICE, { only: "gemini" }), (e: unknown) => e instanceof GeminiDailyQuotaError);
    await assert.rejects(deps.speech!("Még egy.", VOICE, { only: "gemini" }), (e: unknown) => e instanceof GeminiDailyQuotaError);
    assert.equal(calls.gemini, 1);
    assert.equal(calls.openai, 0);
  });
});

test("KISFILM-HANG-NAPI-KVOTA: quota used up mid-film → the whole film is OpenAI (KISFILM-HANG-EGYSEG)", async () => {
  await withFakeNet(quotaBody(PAID_DAY), async (calls) => {
    const deps = clipProviders(keys, {}, opts(createGeminiDayQuota()));
    const scenes: Array<{ say: string; audio?: string; ms?: number; tts?: string }> = [];
    for (const say of ["Első mondat.", "Második mondat.", "Harmadik mondat."]) {
      const bytes = await deps.speech!(say, VOICE) as Buffer & { tts?: string };
      scenes.push({ say, audio: tag(bytes), tts: bytes.tts });
    }
    assert.deepEqual(scenes.map((s) => s.tts), ["gemini", "openai", "openai"]);
    let n = 0;
    const target = await unifyVoice(scenes, VOICE, { ...deps, hear: undefined }, async () => `m${++n}`, { speeches: 0, audioRetries: 0 }, { tempo: false });
    assert.equal(target, "openai");
    assert.deepEqual(scenes.map((s) => s.tts), ["openai", "openai", "openai"]);
    assert.equal(calls.gemini, 2, "one good + one daily-429 request, none during the re-record");
  }, 1);
});

test("KISFILM-HANG-NAPI-KVOTA: the Aoede re-voicer queues for the clip lock and stops on the daily quota", () => {
  // measured 2026-12-02: with the backfill running, 20/20 try-once attempts found the lock taken (it is re-taken per chapter)
  const script = readFileSync(new URL("../scripts/kisfilm-ujrahang.mts", import.meta.url), "utf8");
  assert.match(script, /\}, \{ wait: true \}\);/);
  assert.match(script, /geminiDayQuota\.exhausted\(\)/);
  assert.match(script, /Gemini napi kvóta/);
  const store = readFileSync(new URL("../server/lesson-clips-db.ts", import.meta.url), "utf8");
  assert.match(store, /withSessionLock\(CLIP_LOCK_KEY, \(signal\) => work\(signal\), \{ wait: opts\?\.wait === true \}\)/);
});

test("KISFILM-HANG-NAPI-KVOTA × KISFILM-ELEVENLABS-KOLTSEG: LESSON_CLIP_TTS_FALLBACK=off — daily quota fails the sentence, no OpenAI voice", async () => {
  const warns = mock.method(logger, "warn", () => undefined);
  try {
    await withFakeNet(quotaBody(PAID_DAY), async (calls) => {
      const quota = createGeminiDayQuota();
      const deps = clipProviders({ ...keys, tts: { primary: "gemini", geminiVoice: "Aoede", openAiVoice: "nova", fallback: false } }, {}, opts(quota));
      assert.deepEqual(deps.ttsOrder, ["gemini"], "fallback off → only the primary provider");
      await assert.rejects(deps.speech!("Szia!", VOICE), GeminiDailyQuotaError);
      await assert.rejects(deps.speech!("Szia újra!", VOICE), GeminiDailyQuotaError);
      assert.equal(calls.gemini, 1, "the known daily quota skips Gemini without a request");
      assert.equal(calls.openai, 0, "no silent switch to the OpenAI voice");
      const lines = quotaLines(warns.mock.calls);
      assert.equal(lines.length, 1, "one log line per quota day");
      assert.doesNotMatch(String(lines[0].arguments[0]), /OpenAI-hang/, "the log must not promise an OpenAI voice when fallback is off");
      assert.match(String(lines[0].arguments[0]), /LESSON_CLIP_TTS_FALLBACK=off/);
    });
  } finally { warns.mock.restore(); }
});

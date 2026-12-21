import { test } from "node:test";
import assert from "node:assert/strict";
import { CLIP_BAND_STYLE, clipBandFor } from "../shared/clip-style";
import { lessonSchema } from "../shared/lesson-schema";
import { fusionFixture } from "../shared/fixtures/lesson-fusion";
import { FIXTURE_DRAFT_STUDIO, FIXTURE_SOURCE_STUDIO } from "../shared/fixtures/code-clip";
import { clipSource } from "../shared/lesson-clip";
import { mediaId } from "../server/lesson-clip-media";
import { clipProviders, type ClipKeys } from "../server/lesson-clips-providers";
import {
  ELEVENLABS_DEFAULT_USD_PER_CREDIT, clipTtsOrder, clipTtsSettings, elevenLabsCredits, elevenLabsQuota, elevenLabsQuotaStop, elevenLabsUsdPerCredit,
} from "../server/lesson-clips-tts";
import { codeClipCostUsd, makeChapterCodeClip } from "../server/lesson-clips-code";
import { ClipAbortError, type ClipDeps } from "../server/lesson-clips";

// Spec: docs/specs/2026-12-05-kisfilm-elevenlabs-koltseg.md — the ElevenLabs character fee is part of the clip cost cap.
// No network: fetch is stubbed.

const VERA = CLIP_BAND_STYLE.explorer.voice;
type Call = { url: string; init?: RequestInit };
async function withFetch<T>(reply: (call: Call) => Response, run: (calls: Call[]) => Promise<T>): Promise<T> {
  const realFetch = globalThis.fetch;
  const calls: Call[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const call = { url: String(input instanceof Request ? input.url : input), init };
    calls.push(call);
    return reply(call);
  }) as typeof fetch;
  try { return await run(calls); } finally { globalThis.fetch = realFetch; }
}
function mp3(tag: string, frames = 40): Buffer {
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0x64]);
  frame.write(tag, 8, "latin1");
  return Buffer.concat(Array.from({ length: frames }, () => frame));
}
const keys = (extra: Partial<ClipKeys> = {}): ClipKeys => ({ openRouter: "or", gemini: "gk", openAi: "ok", elevenLabs: "ek", ...extra });
const QUOTA_BODY = JSON.stringify({ detail: { type: "invalid_request", code: "quota_exceeded", message: "This request exceeds your quota of 90000. You have 1 credits remaining, while 3 credits are required for this request.", status: "quota_exceeded" } });

test("elevenLabsCredits: the character-cost header wins; otherwise ceil(chars × model multiplier), unknown model = 1", () => {
  assert.equal(elevenLabsCredits("Igen.", "eleven_flash_v2_5"), 3, "measured: 5 characters on flash = 3 credits");
  assert.equal(elevenLabsCredits("Igen.", "eleven_v4"), 5);
  assert.equal(elevenLabsCredits("Igen.", "eleven_multilingual_v2"), 5);
  assert.equal(elevenLabsCredits("Igen.", "valami_uj_modell"), 5, "unknown model: conservative 1 credit / character");
  assert.equal(elevenLabsCredits("Igen.", "eleven_flash_v2_5", "7"), 7);
  assert.equal(elevenLabsCredits("Igen.", "eleven_flash_v2_5", "nem szám"), 3, "a garbage header falls back to the estimate");
  assert.equal(elevenLabsCredits("", "eleven_v4"), 0);
});

test("elevenLabsUsdPerCredit: flat monthly plan → fee / credit limit; else env; else the conservative 0.0003 USD/credit", () => {
  const creator = elevenLabsUsdPerCredit({ tier: "creator", character_limit: 100_000 }, {});
  assert.equal(creator.source, "subscription");
  assert.ok(Math.abs(creator.usdPerCredit - 22 / 100_000) < 1e-12);
  assert.ok(Math.abs(elevenLabsUsdPerCredit({ tier: "pro", character_limit: 500_000 }, {}).usdPerCredit - 99 / 500_000) < 1e-12);
  assert.deepEqual({ ...elevenLabsUsdPerCredit(null, { ELEVENLABS_USD_PER_CREDIT: "0.00025" }), note: "" }, { usdPerCredit: 0.00025, source: "env", note: "" });
  assert.equal(elevenLabsUsdPerCredit({ tier: "ismeretlen", character_limit: 90_000 }, {}).source, "default");
  assert.equal(elevenLabsUsdPerCredit(null, {}).usdPerCredit, ELEVENLABS_DEFAULT_USD_PER_CREDIT);
  assert.equal(ELEVENLABS_DEFAULT_USD_PER_CREDIT, 0.0003);
  assert.equal(elevenLabsUsdPerCredit(null, { ELEVENLABS_USD_PER_CREDIT: "-1" }).source, "default", "an invalid env value is ignored");
  assert.equal(elevenLabsUsdPerCredit({ tier: "creator", character_limit: 0 }, {}).source, "default", "no limit → no marginal price");
});

test("elevenLabsQuota: parses quota_exceeded (limit, remaining, required); anything else → null", () => {
  assert.deepEqual(elevenLabsQuota(QUOTA_BODY), { limit: 90000, remaining: 1, required: 3 });
  assert.deepEqual(elevenLabsQuota(JSON.stringify({ detail: { status: "quota_exceeded", message: "?" } })), {});
  assert.equal(elevenLabsQuota(JSON.stringify({ detail: { status: "invalid_api_key" } })), null);
  assert.equal(elevenLabsQuota("nem json"), null);
});

test("elevenLabsQuotaStop: stop before used + run credits reaches 90% of the limit", () => {
  assert.equal(elevenLabsQuotaStop({ character_count: 0, character_limit: 100_000 }, 89_999), false);
  assert.equal(elevenLabsQuotaStop({ character_count: 0, character_limit: 100_000 }, 90_000), true);
  assert.equal(elevenLabsQuotaStop({ character_count: 80_000, character_limit: 100_000 }, 10_000), true);
  assert.equal(elevenLabsQuotaStop({ character_count: 89_999, character_limit: 90_000 }, 0), true, "measured 12-05: 1 credit left");
});

test("LESSON_CLIP_TTS_FALLBACK=off: only the primary provider is in the chain", () => {
  const all = { gemini: true, openai: true, elevenlabs: true };
  assert.deepEqual(clipTtsOrder("elevenlabs", all, false), ["elevenlabs"]);
  assert.deepEqual(clipTtsOrder("elevenlabs", all), ["elevenlabs"], "KISFILM-AKCENTUS-HANGCSERE: never an accented fallback");
  assert.deepEqual(clipTtsOrder("elevenlabs", { ...all, elevenlabs: false }, false), [], "no key → no voice at all, never a fallback");
  assert.equal(clipTtsSettings({ LESSON_CLIP_TTS_FALLBACK: "off" }).fallback, false);
  assert.equal(clipTtsSettings({}).fallback, undefined);
  assert.equal(clipTtsSettings({ ELEVENLABS_USD_PER_CREDIT: "0.00024" }).elevenLabsUsdPerCredit, 0.00024);
});

test("provider: an ElevenLabs voice carries its fee (character-cost header × unit price) on the returned buffer", async () => {
  await withFetch((call) => call.url.includes("elevenlabs") ? new Response(mp3("11"), { status: 200, headers: { "character-cost": "40" } }) : new Response("{}", { status: 500 }), async (calls) => {
    const tts = { primary: "elevenlabs", geminiVoice: "Aoede", openAiVoice: "nova", elevenLabsUsdPerCredit: 0.0002 };
    const deps = clipProviders(keys({ tts }), {}, { retryWaitMs: 0 });
    const bytes = await deps.speech!("Szia, ez egy próba mondat.", VERA) as Buffer & { tts?: string; usd?: number; credits?: number };
    assert.equal(bytes.tts, "elevenlabs");
    assert.equal(bytes.credits, 40);
    assert.ok(Math.abs((bytes.usd ?? 0) - 40 * 0.0002) < 1e-12);
    assert.equal(calls.filter((c) => c.url.includes("generativelanguage") || c.url.includes("openai.com/v1/audio/speech")).length, 0);
  });
});

test("provider: ElevenLabs quota_exceeded is a billing error — billingAbort stops, no Gemini / OpenAI voice", async () => {
  await withFetch((call) => call.url.includes("elevenlabs") ? new Response(QUOTA_BODY, { status: 401 }) : new Response(mp3("FALLBACK"), { status: 200 }), async (calls) => {
    const deps = clipProviders(keys({ tts: { primary: "elevenlabs", geminiVoice: "Aoede", openAiVoice: "nova" } }), {}, { retryWaitMs: 0, billingAbort: true, toMp3: async () => mp3("G") });
    await assert.rejects(deps.speech!("Szia!", VERA), (e: unknown) => e instanceof ClipAbortError && /elevenlabs.*kvóta/.test(e.message));
    assert.equal(calls.filter((c) => !c.url.includes("elevenlabs")).length, 0);
  });
});

test("provider: LESSON_CLIP_TTS_FALLBACK=off — a failing ElevenLabs call fails the sentence, no fallback voice", async () => {
  await withFetch((call) => call.url.includes("elevenlabs") ? new Response("{}", { status: 500 }) : new Response(mp3("FALLBACK"), { status: 200 }), async (calls) => {
    const deps = clipProviders(keys({ tts: { primary: "elevenlabs", geminiVoice: "Aoede", openAiVoice: "nova", fallback: false } }), {}, { retryWaitMs: 0, toMp3: async () => mp3("G") });
    assert.deepEqual(deps.ttsOrder, ["elevenlabs"]);
    await assert.rejects(deps.speech!("Szia!", VERA));
    assert.equal(calls.filter((c) => c.url.includes("generativelanguage") || c.url.includes("openai.com/v1/audio/speech")).length, 0);
  });
});

test("codeClipCostUsd adds the metered voice fee; a code chapter sums the usd of every voice buffer (retries included)", async () => {
  assert.equal(codeClipCostUsd({ chats: 1, speeches: 2, hears: 2, timings: 2, ttsUsd: 0.05 }), 0.536, "0.48 + 0.004 + 0.001 + 0.001 + 0.05");
  assert.equal(codeClipCostUsd({ chats: 1, speeches: 0, hears: 0, timings: 0 }), 0.48, "unmetered Astra estimate");
  const l = fusionFixture();
  l.classroom = 6;
  l.subject = "Matematika";
  const explain = l.sections.flatMap((s) => s.blocks).find((b) => b.kind === "explain")!;
  l.sections[0] = { ...l.sections[0], heading: "Törtek bővítése", blocks: [{ ...explain, text: FIXTURE_SOURCE_STUDIO } as typeof explain] };
  lessonSchema.parse(l);
  let n = 0;
  const deps: ClipDeps = {
    chat: async () => JSON.stringify(FIXTURE_DRAFT_STUDIO),
    image: async () => { throw new Error("no image"); },
    check: async () => { throw new Error("no check"); },
    still: async () => { throw new Error("no still"); },
    speech: async (text) => { n++; return Object.assign(Buffer.from(`hang:${text}`), { tts: "elevenlabs", usd: 0.01, credits: 50 }); },
    hear: async (audio) => audio.toString().replace(/^hang:/, ""),
    audioMs: () => 6200,
  };
  const r = await makeChapterCodeClip({ title: l.title, subject: l.subject, classroom: 6, heading: l.sections[0].heading, source: clipSource(l, 0)!, animateIndexes: [], lessonId: "x", sectionIndex: 0 }, clipBandFor(6), deps, async (_k, _m, b) => mediaId(b));
  assert.ok(n > 0);
  assert.ok(Math.abs((r.stats.ttsUsd ?? 0) - n * 0.01) < 1e-9, `ttsUsd ${r.stats.ttsUsd} for ${n} voices`);
  assert.equal(r.stats.ttsCredits, n * 50);
  assert.ok(codeClipCostUsd(r.stats) >= n * 0.01);
});

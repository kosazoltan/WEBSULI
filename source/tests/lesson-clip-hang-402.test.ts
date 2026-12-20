import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CLIP_BAND_STYLE } from "../shared/clip-style";
import { clipProviders } from "../server/lesson-clips-providers";
import { ClipAbortError } from "../server/lesson-clips";
import { logger } from "../server/lib/logger";

// KISFILM-HANG-402 (measured 2026-11-30/12-01): Gemini TTS answered HTTP 402 504 times after a billing-account move, and
// every chapter silently fell back to the Nova voice. A payment error must be loud, and the backfill must stop on it.

const VOICE = CLIP_BAND_STYLE[Object.keys(CLIP_BAND_STYLE)[0] as keyof typeof CLIP_BAND_STYLE].voice;

function mp3(tag: string, frames = 40): Buffer {
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0x64]);
  frame.write(tag, 8, "latin1");
  return Buffer.concat(Array.from({ length: frames }, () => frame));
}

async function withGemini402<T>(run: (urls: string[]) => Promise<T>): Promise<T> {
  const realFetch = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    urls.push(url);
    return url.includes("generativelanguage") ? new Response("{}", { status: 402 }) : new Response(mp3("NOVA"), { status: 200 });
  }) as typeof fetch;
  try { return await run(urls); } finally { globalThis.fetch = realFetch; }
}

// KISFILM-AKCENTUS-HANGCSERE (12-12): Gemini / OpenAI only by an explicit primary — this provider-mechanics test pins it.
const keys = { openRouter: "or", gemini: "gk", openAi: "ok", tts: { primary: "gemini", geminiVoice: "Aoede", openAiVoice: "nova" } };

test("KISFILM-HANG-402: billingAbort → ClipAbortError on Gemini 402, no fallback voice is called", async () => {
  await withGemini402(async (urls) => {
    const deps = clipProviders(keys, {}, { toMp3: async () => mp3("x"), retryWaitMs: 0, billingAbort: true });
    await assert.rejects(deps.speech!("Szia!", VOICE), (e: unknown) => e instanceof ClipAbortError && /402/.test((e as Error).message));
    assert.equal(urls.filter((u) => u.includes("api.openai.com")).length, 0);
  });
});

test("KISFILM-HANG-402: without billingAbort one loud alert per provider, then the fallback voice", async () => {
  const errors = mock.method(logger, "error", () => undefined);
  try {
    await withGemini402(async () => {
      const deps = clipProviders(keys, {}, { toMp3: async () => mp3("x"), retryWaitMs: 0 });
      const first = await deps.speech!("Szia!", VOICE);
      await deps.speech!("Még egy mondat.", VOICE);
      assert.equal(first.toString("latin1", 8, 12), "NOVA");
    });
    const alerts = errors.mock.calls.filter((c) => String(c.arguments[0]).includes("FIZETÉSI HIBA"));
    assert.equal(alerts.length, 1, "one alert per provider and process");
    assert.match(String(alerts[0].arguments[0]), /gemini.*402/);
  } finally {
    errors.mock.restore();
  }
});

test("KISFILM-HANG-402: the clip backfill asks for billingAbort and names the reason when it stops", () => {
  const src = readFileSync(new URL("../scripts/kisfilm-kod-potlas.mts", import.meta.url), "utf8");
  assert.match(src, /clipProviders\(keys, \{\}, \{ billingAbort: true \}\)/);
  assert.match(src, /outcome\.problems\?\.\[0\]/);
});

import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { CLIP_BAND_STYLE } from "../shared/clip-style";
import { clipProviders } from "../server/lesson-clips-providers";
import { geminiBillingQuota } from "../server/lesson-clips-tts";
import { ClipAbortError } from "../server/lesson-clips";
import { logger } from "../server/lib/logger";

// KISFILM-HANG-KVOTA (measured 2026-12-01 12:10): after #734 the Gemini key's project answered HTTP 429 with a FREE-TIER
// quota (3 RPM, 10 requests/day). The voice chain treated it as transient and the whole chapter silently went to Nova.
// A free-tier quota is a billing matter, handled exactly like HTTP 402. KISFILM-HANG-NAPI-KVOTA (owner decision 2026-12-02):
// a DAILY quota (`…PerDay…`, free tier too) switches to OpenAI until Pacific midnight instead — lesson-clip-hang-napi-kvota.test.ts.

const VOICE = CLIP_BAND_STYLE[Object.keys(CLIP_BAND_STYLE)[0] as keyof typeof CLIP_BAND_STYLE].voice;

function mp3(tag: string, frames = 40): Buffer {
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0x64]);
  frame.write(tag, 8, "latin1");
  return Buffer.concat(Array.from({ length: frames }, () => frame));
}

const quotaBody = (quotaId: string) => JSON.stringify({
  error: {
    code: 429, status: "RESOURCE_EXHAUSTED", message: "You exceeded your current quota",
    details: [
      { "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations: [{ quotaMetric: "generativelanguage.googleapis.com/generate_content_free_tier_requests", quotaId, quotaValue: "10" }] },
      { "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "71258s" },
    ],
  },
});
const FREE_DAY = "GenerateRequestsPerDayPerProjectPerModel-FreeTier";
const FREE_MINUTE = "GenerateRequestsPerMinutePerProjectPerModel-FreeTier";
const PAID_MINUTE = "GenerateRequestsPerMinutePerProjectPerModel";

async function withGemini429<T>(body: string, run: (urls: string[]) => Promise<T>): Promise<T> {
  const realFetch = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    urls.push(url);
    return url.includes("generativelanguage") ? new Response(body, { status: 429 }) : new Response(mp3("NOVA"), { status: 200 });
  }) as typeof fetch;
  try { return await run(urls); } finally { globalThis.fetch = realFetch; }
}

const keys = { openRouter: "or", gemini: "gk", openAi: "ok" };

test("KISFILM-HANG-KVOTA: geminiBillingQuota names only free-tier / daily quotas", () => {
  assert.equal(geminiBillingQuota(quotaBody(FREE_DAY)), FREE_DAY);
  assert.equal(geminiBillingQuota(quotaBody("GenerateRequestsPerMinutePerProjectPerModel-FreeTier")), "GenerateRequestsPerMinutePerProjectPerModel-FreeTier");
  assert.equal(geminiBillingQuota(quotaBody("GenerateRequestsPerDayPerProjectPerModel")), "GenerateRequestsPerDayPerProjectPerModel");
  assert.equal(geminiBillingQuota(quotaBody(PAID_MINUTE)), null, "a paid per-minute limit is transient");
  assert.equal(geminiBillingQuota("not json"), null);
  assert.equal(geminiBillingQuota(""), null);
  assert.equal(geminiBillingQuota(quotaBody("Evil<script>-FreeTier")), "Evilscript-FreeTier", "only safe characters reach the log");
});

test("KISFILM-HANG-KVOTA: billingAbort → ClipAbortError on a free-tier (non-daily) 429, no fallback voice is called", async () => {
  await withGemini429(quotaBody(FREE_MINUTE), async (urls) => {
    const deps = clipProviders(keys, {}, { toMp3: async () => mp3("x"), retryWaitMs: 0, billingAbort: true });
    await assert.rejects(deps.speech!("Szia!", VOICE), (e: unknown) => e instanceof ClipAbortError && /429/.test((e as Error).message) && (e as Error).message.includes(FREE_MINUTE));
    assert.equal(urls.filter((u) => u.includes("api.openai.com")).length, 0);
  });
});

test("KISFILM-HANG-KVOTA: without billingAbort one loud alert, then the fallback voice", async () => {
  const errors = mock.method(logger, "error", () => undefined);
  try {
    await withGemini429(quotaBody(FREE_MINUTE), async () => {
      const deps = clipProviders(keys, {}, { toMp3: async () => mp3("x"), retryWaitMs: 0 });
      const first = await deps.speech!("Szia!", VOICE);
      await deps.speech!("Még egy mondat.", VOICE);
      assert.equal(first.toString("latin1", 8, 12), "NOVA");
    });
    const alerts = errors.mock.calls.filter((c) => String(c.arguments[0]).includes("FIZETÉSI HIBA"));
    assert.equal(alerts.length, 1, "one alert per provider and process");
    assert.match(String(alerts[0].arguments[0]), /gemini.*429/);
  } finally {
    errors.mock.restore();
  }
});

test("KISFILM-HANG-KVOTA: a paid per-minute 429 stays transient — fallback voice, no abort, no alert", async () => {
  const errors = mock.method(logger, "error", () => undefined);
  try {
    await withGemini429(quotaBody(PAID_MINUTE), async () => {
      const deps = clipProviders(keys, {}, { toMp3: async () => mp3("x"), retryWaitMs: 0, billingAbort: true });
      const bytes = await deps.speech!("Szia!", VOICE);
      assert.equal(bytes.toString("latin1", 8, 12), "NOVA");
    });
    assert.equal(errors.mock.calls.filter((c) => String(c.arguments[0]).includes("FIZETÉSI HIBA")).length, 0);
  } finally {
    errors.mock.restore();
  }
});

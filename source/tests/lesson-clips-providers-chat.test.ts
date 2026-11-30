import { test } from "node:test";
import assert from "node:assert/strict";
import { clipProviders, CLIP_CHAT_MAX_TOKENS, CLIP_CHAT_REASONING_MAX_TOKENS } from "../server/lesson-clips-providers";

// K5b (mért): a claude-haiku-5.5 gondolkodási tokenjei kifogyasztották az 5000-es keretet (finish_reason=length) — a forgatókönyv
// JSON-ja csonka lett. A kérésnek korlátozott gondolkodási kerettel és nagyobb kimeneti kerettel kell mennie.
test("K5b: a kisfilm-forgatókönyv hívása korlátozott gondolkodási kerettel megy, a kimenetnek marad hely", async () => {
  assert.equal(CLIP_CHAT_REASONING_MAX_TOKENS, 1500);
  assert.ok(CLIP_CHAT_MAX_TOKENS - CLIP_CHAT_REASONING_MAX_TOKENS >= 6000);
  const original = globalThis.fetch;
  let body: Record<string, unknown> = {};
  globalThis.fetch = (async (_url: unknown, init?: { body?: string }) => {
    body = JSON.parse(String(init?.body ?? "{}"));
    return new Response(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: "{}" } }] }), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  try {
    const deps = clipProviders({ openRouter: "teszt" });
    assert.equal(await deps.chat("rendszer", "kérés"), "{}");
  } finally {
    globalThis.fetch = original;
  }
  assert.equal(body.max_tokens, CLIP_CHAT_MAX_TOKENS);
  assert.deepEqual(body.reasoning, { max_tokens: CLIP_CHAT_REASONING_MAX_TOKENS });
});

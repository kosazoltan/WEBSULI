import { test } from "node:test";
import assert from "node:assert/strict";
import { clipProviders, CLIP_CHAT_MAX_TOKENS, CLIP_TEXT_MODEL } from "../server/lesson-clips-providers";
import { openRouterDeps, COVER_TEXT_MODEL } from "../server/lesson-covers";
import { auditChat } from "../scripts/kisfilm-nyelvi-audit.mts";

const models = ["openai/gpt-6.3-astra", "anthropic/claude-opus-5.5"];
const content = JSON.stringify({ text: false, unsafe: false, matches: true });

function captureChat(t: import("node:test").TestContext, replyModel: string) {
  const bodies: Record<string, unknown>[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "https://openrouter.ai/api/v1/chat/completions");
    bodies.push(JSON.parse(String(init.body)));
    return Response.json({ model: replyModel, choices: [{ finish_reason: "stop", message: { content } }], usage: { cost: 0.01 } });
  });
  return (limits: number[]) => {
    assert.deepEqual(bodies.map((body) => body.max_tokens), limits);
    for (const body of bodies) {
      assert.equal(body.model, undefined);
      assert.deepEqual(body.models, models);
      assert.deepEqual(body.reasoning, { effort: "medium" });
      assert.equal("temperature" in body, false);
    }
  };
}

test("A kisfilm forgatókönyve és a képkapu ugyanazt a modellpárt kapja, külön kimeneti kerettel", async (t) => {
  const verify = captureChat(t, models[0]);
  assert.equal(CLIP_TEXT_MODEL, models[0]);
  assert.equal(CLIP_CHAT_MAX_TOKENS, 8000);
  const deps = clipProviders({ openRouter: "teszt" });
  const costs: number[] = [];
  assert.equal(await deps.chat("rendszer", "kérés", usd => costs.push(usd)), content);
  assert.ok((await deps.check({ bytes: Buffer.from([0xff, 0xd8, 0xff]), mime: "image/jpeg" }, "jelenet", usd => costs.push(usd))).ok);
  assert.deepEqual(costs, [0.01, 0.01]);
  verify([8000, 900]);
});

test("A borítótervezés és minőségellenőrzés az Astrával indul, csak Opus a tartalék", async (t) => {
  const verify = captureChat(t, models[1]);
  assert.equal(COVER_TEXT_MODEL, models[0]);
  const deps = openRouterDeps("teszt");
  assert.equal(await deps.chat("terv", [{ type: "text", text: "téma" }]), content);
  assert.equal(await deps.chat("ellenőrzés", [{ type: "image_url", image_url: { url: "data:image/jpeg;base64,/9j/" } }]), content);
  verify([1200, 1200]);
});

test("A kisfilm nyelvi auditja és javítása megőrzi a kimeneti keretet, a választ adó modellt és a költséget", async (t) => {
  const verify = captureChat(t, models[1]);
  const expected = { model: models[1], text: content, usd: 0.01 };
  assert.deepEqual(await auditChat("teszt", "kérés"), expected);
  assert.deepEqual(await auditChat("teszt", "kérés", "javítás"), expected);
  verify([3000, 3000]);
});

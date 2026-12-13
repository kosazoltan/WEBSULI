import test from "node:test";
import assert from "node:assert/strict";
import { studioConnection } from "../server/ai/studio-provider";
import { aiKeyStatus } from "../server/ai/models";

test("own keys route native and historical model ids to direct hosts", () => {
  const env = { OPENAI_API_KEY: "test-openai", XAI_API_KEY: "test-xai", OPENROUTER_API_KEY: "test-router" };
  for (const id of ["gpt-5.6-terra", "openai/gpt-5.6-terra"]) {
    const c = studioConnection(id, env);
    assert.equal(c.baseURL, "https://api.openai.com/v1");
    assert.equal(c.model, "gpt-5.6-terra");
    assert.equal(c.apiKey, env.OPENAI_API_KEY);
  }
  // GROK-KIVEZETES (2026-12-02): the former xAI route is closed — Grok ids are refused even with an XAI key present.
  for (const id of ["grok-4.6", "x-ai/grok-4.6"]) assert.throws(() => studioConnection(id, env), /Grok/);
  assert.equal(studioConnection("qwen/qwen3-vl-32b-instruct", env).apiKey, env.OPENROUTER_API_KEY);
});

test("router credentials never substitute for missing own credentials", () => {
  const env = { OPENROUTER_API_KEY: "test-router" };
  assert.throws(() => studioConnection("qwen/qwen3-vl-32b-instruct", {}), /OPENROUTER_API_KEY/);
  assert.throws(() => studioConnection("gpt-5.6-terra", env), /AI_INTEGRATIONS_OPENAI_API_KEY/);
  assert.equal(aiKeyStatus(env).xai.configured, false);
  assert.equal(aiKeyStatus({ OPENAI_API_KEY: "test" }).openai.configured, true);
});


/**
 * GROK-KIVEZETES (docs/specs/2026-12-02-grok-kivezetes.md): owner order 2026-12-02 — no Grok (xAI) language model may be
 * selected anywhere in WEBSULI, neither as a default, a fallback, nor via an environment override.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { CROSS_FAMILY_FALLBACK, LEGACY_MODELS, LESSON_MODELS, providerForModel, resolveLegacyModel } from "../server/ai/models";
import { studioConnection } from "../server/ai/studio-provider";
import { CLASSIFIER_MODELS } from "../server/catalog/classify";

const GROK_IDS = ["grok-4.6", "x-ai/grok-4.6", "X-AI/Grok-4.7", "openrouter/grok-4.7", "x-ai/grok-imagine-video-1.5-lite"];

test("a tiltólista minden Grok/xAI azonosítót tilt, a többit nem", async () => {
  const guard = await import("../server/ai/model-guard");
  for (const id of GROK_IDS) {
    assert.equal(guard.isBlockedLanguageModel(id), true, id);
    assert.throws(() => guard.assertAllowedLanguageModel(id), (e: unknown) => e instanceof guard.BlockedModelError && /Grok/.test((e as Error).message) && /gpt-6\.2-sol/.test((e as Error).message) && /medium/.test((e as Error).message));
  }
  for (const id of ["claude-opus-5-5", "gpt-6.1-sol", "gpt-6.2-sol", "openai/gpt-6.2-sol", "anthropic/claude-haiku-5.5", "qwen/qwen3-vl-32b-instruct"]) {
    assert.equal(guard.isBlockedLanguageModel(id), false, id);
    assert.doesNotThrow(() => guard.assertAllowedLanguageModel(id));
  }
  assert.deepEqual(guard.GROK_REPLACEMENT, { model: "gpt-6.2-sol", reasoningEffort: "medium" });
});

test("a választó nem ad Grok-útvonalat: providerForModel és studioConnection hibával áll meg", () => {
  const env = { OPENAI_API_KEY: "test-openai", XAI_API_KEY: "test-xai", OPENROUTER_API_KEY: "test-router" };
  for (const id of GROK_IDS) {
    assert.throws(() => providerForModel(id), /Grok/, id);
    assert.throws(() => studioConnection(id, env), /Grok/, id);
  }
});

test("Grok LEGACY_MODEL_* env-felülírás nem kerül a választóba (a kódbeli alapérték marad)", () => {
  const original = console.error;
  const logged: string[] = [];
  console.error = (...args: unknown[]) => { logged.push(args.map(String).join(" ")); };
  try {
    for (const id of ["x-ai/grok-4.7", "grok-4.6"]) {
      assert.equal(resolveLegacyModel("improve", { LEGACY_MODEL_IMPROVE: id }), LESSON_MODELS.primary);
      assert.equal(resolveLegacyModel("quizGenerator", { LEGACY_MODEL_QUIZ_GENERATOR: id }), resolveLegacyModel("quizGenerator", {}));
    }
  } finally {
    console.error = original;
  }
  assert.ok(logged.some(line => /Grok/.test(line)), "a tiltott felülírás hibanaplót ír");
  assert.equal(resolveLegacyModel("improve", { LEGACY_MODEL_IMPROVE: "gpt-6.2-sol" }), "gpt-6.2-sol");
});

test("egyetlen kódbeli nyelvimodell-alapérték és tartaléklánc sem Grok", async () => {
  const { isBlockedLanguageModel } = await import("../server/ai/model-guard");
  const ids = [
    ...Object.values(LESSON_MODELS), ...Object.values(CROSS_FAMILY_FALLBACK), ...CLASSIFIER_MODELS,
    ...Object.values(LEGACY_MODELS).flatMap(v => (Array.isArray(v) ? v : [v])),
  ];
  assert.ok(ids.length >= 6);
  for (const id of ids) assert.equal(isBlockedLanguageModel(id), false, id);
});

test("a szerver/shared forrásban nincs Grok-modellazonosító sztringliterál (csak az őr ismeri)", () => {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const hits: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) { if (name !== "node_modules") walk(path); continue; }
      if (!/\.(ts|tsx|mts)$/.test(name) || /\.test\.ts$/.test(name)) continue;
      const rel = relative(root, path).replace(/\\/g, "/");
      if (rel === "server/ai/model-guard.ts") continue;
      readFileSync(path, "utf8").split(/\r?\n/).forEach((line, i) => {
        if (/["'`](x-ai\/|grok-)[a-z0-9]/i.test(line)) hits.push(`${rel}:${i + 1}`);
      });
    }
  };
  for (const dir of ["server", "shared"]) walk(join(root, dir));
  assert.deepEqual(hits, []);
});

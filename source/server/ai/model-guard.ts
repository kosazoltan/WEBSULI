/**
 * GROK-KIVEZETES (docs/specs/2026-12-02-grok-kivezetes.md). Owner order 2026-12-02: the Grok (xAI) language model is removed
 * from WEBSULI everywhere — as a default, a fallback and an environment override; its replacement is GPT-6.2-SOL with medium
 * reasoning effort. This blocklist is the single place that recognises Grok model ids; every language-model selector
 * (`providerForModel`, `studioConnection`, `resolveLegacyModel`) goes through it.
 *
 * Not covered: the lesson-clip VIDEO model (`LESSON_CLIP_VIDEO_MODEL`, OpenRouter `/videos`) is not a language agent and is a
 * separate owner decision.
 */

/** The owner-mandated replacement for any former Grok use. */
export const GROK_REPLACEMENT = { model: "gpt-6.2-sol", reasoningEffort: "medium" } as const;

/** `x-ai/…`, `grok-…` and any `<router>/grok-…` id, case-insensitive. */
const BLOCKED_LANGUAGE_MODEL = /^(x-ai\/|grok-)|\/grok-/i;

export class BlockedModelError extends Error {
  constructor(readonly modelId: string) {
    super(`Tiltott nyelvi modell: „${modelId}”. A Grok (xAI) ki van vezetve (tulajdonosi utasítás 2026-12-02); helyette ${GROK_REPLACEMENT.model} (${GROK_REPLACEMENT.reasoningEffort} effort).`);
    this.name = "BlockedModelError";
  }
}

export function isBlockedLanguageModel(modelId: string): boolean {
  return BLOCKED_LANGUAGE_MODEL.test(modelId.trim());
}

export function assertAllowedLanguageModel(modelId: string): void {
  if (isBlockedLanguageModel(modelId)) throw new BlockedModelError(modelId);
}

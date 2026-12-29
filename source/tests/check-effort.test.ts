import { test } from "node:test";
import assert from "node:assert/strict";
import { lessonEffortForModel } from "../server/ai/models";
import { anthropicClient, createLessonConversation, openAIClient } from "../server/studio/single-run/conversation";

// Tulajdonosi döntés 2026-12-29 (docs/specs/2026-12-29-f20-modellcsere.md): az elsődleges Opus 5.6 low, a tartalék Astra medium —
// a gyártó és az ellenőrző fordulókban egyformán; a régi STUDIO_CHECK_EFFORT kapcsoló nem hat.
const turn = [{ role: "user" as const, blocks: [{ type: "text" as const, text: "kérés" }] }];

test("az effort a modell szerepéé", () => {
  assert.equal(lessonEffortForModel("claude-opus-5-6"), "low");
  assert.equal(lessonEffortForModel("gpt-6.3-astra"), "medium");
});

test("anthropicClient (elsődleges): nélküle low, opcióval a kért effort megy az output_config-ba", async () => {
  const params: Record<string, unknown>[] = [];
  const client = { messages: { stream(p: Record<string, unknown>) {
    params.push(p);
    return { finalMessage: async () => ({ content: [{ type: "text", text: "{}" }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } }) };
  } } };
  await anthropicClient({ client: client as never }).complete("rendszer", turn);
  await anthropicClient({ client: client as never, effort: "medium" }).complete("rendszer", turn);
  assert.deepEqual(params.map((p) => (p.output_config as { effort: string }).effort), ["low", "medium"]);
});

test("openAIClient (tartalék): nélküle medium, opcióval a kért effort megy a reasoning.effort-ban", async () => {
  const params: Record<string, unknown>[] = [];
  const client = { responses: { create: async (p: Record<string, unknown>) => { params.push(p); return { output_text: "{}", status: "completed" }; } } };
  await openAIClient({ client: client as never }).complete("rendszer", turn);
  await openAIClient({ client: client as never, effort: "low" }).complete("rendszer", turn);
  assert.deepEqual(params.map((p) => (p.reasoning as { effort: string }).effort), ["medium", "low"]);
});

test("az éles beszélgetés valódi kérése: low effort megy az Anthropicnak, a tartalék medium — STUDIO_CHECK_EFFORT mellett is", async (t) => {
  const bodies: Record<string, unknown>[] = [];
  t.mock.method(globalThis, "fetch", async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    bodies.push(body);
    return String(body.model).startsWith("claude")
      ? new Response("{}", { status: 503 })
      : Response.json({ status: "completed", output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: "{}", annotations: [] }] }] });
  });
  const conv = createLessonConversation("R", {}, { AI_INTEGRATIONS_ANTHROPIC_API_KEY: "test", AI_INTEGRATIONS_OPENAI_API_KEY: "test", STUDIO_CHECK_EFFORT: "high" } as unknown as NodeJS.ProcessEnv);
  const reply = await conv.send([{ type: "text", text: "kérés" }]);
  assert.equal(reply.model, "gpt-6.3-astra");
  assert.deepEqual(bodies.map((b) => b.model), ["claude-opus-5-6", "claude-opus-5-6", "gpt-6.3-astra"]);
  assert.deepEqual(bodies[0].output_config, { effort: "low" });
  assert.deepEqual(bodies[2].reasoning, { effort: "medium" });
});

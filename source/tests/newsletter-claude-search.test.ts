import test from "node:test";
import assert from "node:assert/strict";
import { liveNewsletterDeps, NEWSLETTER_MODEL, newsletterCandidates } from "../server/newsletter";
import { candidateUrls } from "../server/studio/web-gather-gpt";
import { NEWSLETTER_DOMAINS } from "../shared/newsletter-sources";

// docs/specs/2026-12-29-f20-modellcsere.md: a tanulói hírlevél Claude Sonnet 5.6-on, az Anthropic keresőjével fut.
test("a felsorolt címek előbb, a találatok utánuk; írásjel levágva, ismétlődő és nem https cím kimarad; a hibás találat nem dob", () => {
  const urls = newsletterCandidates([{ content: [
    { type: "web_search_tool_result", content: [{ url: "https://mult-kor.hu/b" }, { url: "https://telex.hu/a?utm_source=x" }, { url: "http://index.hu/c" }] },
    { type: "web_search_tool_result", content: { type: "web_search_tool_result_error", error_code: "max_uses_exceeded" } },
    { type: "text", text: "1. Repülők – https://telex.hu/a.\n2. **Várak** (https://ng.hu/varak)" },
  ] }], candidateUrls);
  assert.deepEqual(urls, ["https://telex.hu/a", "https://ng.hu/varak", "https://mult-kor.hu/b"]);
});

test("a keresés csak az engedélyezett domaineken fut, a szünet után folytatódik; a választás eszköz nélkül megy", async (t) => {
  const before = process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY;
  process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY = "test-placeholder";
  t.after(() => { if (before === undefined) delete process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY; else process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY = before; });
  const bodies: Array<{ model: string; system: string; tools?: Array<{ allowed_domains: string[] }>; messages: Array<{ role: string }>; output_config: unknown }> = [];
  const replies = [
    { stop_reason: "pause_turn", content: [{ type: "web_search_tool_result", tool_use_id: "s", content: [{ type: "web_search_result", url: "https://ng.hu/1" }] }] },
    { stop_reason: "end_turn", content: [{ type: "text", text: "https://ng.hu/2" }] },
    { stop_reason: "end_turn", content: [{ type: "thinking", thinking: "", signature: "s" }, { type: "text", text: 'Íme: {"url":"https://ng.hu/2"}' }] },
  ];
  t.mock.method(globalThis, "fetch", async (_url: unknown, init?: RequestInit) => { bodies.push(JSON.parse(String(init?.body))); return Response.json(replies[bodies.length - 1]); });
  const deps = await liveNewsletterDeps();
  assert.deepEqual(await deps.search({ interests: ["repülők"], grade: 5 }), ["https://ng.hu/2", "https://ng.hu/1"]);
  assert.deepEqual(await deps.choose({ system: "S", user: "U" }), { url: "https://ng.hu/2" });
  assert.deepEqual(bodies.map((b) => b.model), [NEWSLETTER_MODEL, NEWSLETTER_MODEL, NEWSLETTER_MODEL]);
  assert.equal(NEWSLETTER_MODEL, "claude-sonnet-5-6");
  assert.deepEqual(bodies[0].tools?.[0]?.allowed_domains, [...NEWSLETTER_DOMAINS]);
  assert.deepEqual(bodies[1].messages.map((m) => m.role), ["user", "assistant"]);
  assert.equal(bodies[2].tools, undefined);
  for (const b of bodies) assert.match(b.system, /Skill: hírlevél-szerkesztő/);
  for (const b of bodies) { assert.deepEqual(b.output_config, { effort: "medium" }); assert.equal("temperature" in b, false); }
});

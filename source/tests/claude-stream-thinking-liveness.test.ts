import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { AIProviderIdleTimeoutError, type AIMessage } from "../server/ai/AIProvider";
import { ClaudeProvider } from "../server/ai/ClaudeProvider";

/*
 * Spec 2026-10-14-claude-stream-gondolkodas-eletjel. Mért hiba: a szerző (Opus 5.5) a „omitted” gondolkodás alatt 120 s-ig nem
 * adott deltát → tétlenségi hiba egy egészséges hívásra. A gondolkodás állapotjelei haladásnak számítanak, a ping nem.
 */

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * FLAKE-CLAUDE-STREAM-LIVENESS (measured: A3 failed under load in two gate runs, 126 ms, "No stream data for 80ms"): the liveness
 * decision (`collectStream`: `Date.now()` deadline + `setTimeout`) and the mock's frame gaps ran on the real clock. The idle
 * deadline starts before the synchronous request setup, the mock's first 50 ms gap only after it, so a >= 30 ms CPU stall in
 * that window (load, GC) let the 80 ms idle timer win. Both now run on a virtual clock (node:test mock timers for
 * `setTimeout` + `Date`): time advances 1 ms per step, and only after all pending promise work has drained (`setImmediate` is not
 * mocked). The gap/idleMs ordering the assertions rely on is therefore exact and independent of machine load.
 */
function virtualClock(t: TestContext): <T>(pending: Promise<T>) => Promise<T> {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 0 });
  const drain = () => new Promise<void>((resolve) => setImmediate(resolve));
  return async <T>(pending: Promise<T>): Promise<T> => {
    let settled = false;
    const observed = pending.then(() => { settled = true; }, () => { settled = true; });
    for (let elapsed = 0; ; elapsed++) {
      await drain();
      if (settled) break;
      // Safety net only (no test needs more than ~0.4 s of virtual time): a hang fails loudly instead of ticking forever.
      if (elapsed >= 10_000) throw new Error("virtualClock: the call did not settle within 10 s of virtual time");
      t.mock.timers.tick(1);
    }
    await observed;
    return pending;
  };
}

const msgs: AIMessage[] = [{ role: "user", content: "x" }];
const ev = (type: string, data: object = {}) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
const start = ev("message_start", { message: { id: "m", type: "message", role: "assistant", model: "claude-opus-5-5", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 5, output_tokens: 0 } } });
const thinkingStart = ev("content_block_start", { index: 0, content_block: { type: "thinking", thinking: "", signature: "" } });
const textTail = [
  ev("content_block_start", { index: 1, content_block: { type: "text", text: "" } }),
  ev("content_block_delta", { index: 1, delta: { type: "text_delta", text: "kész" } }),
  ev("content_block_stop", { index: 1 }),
  ev("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 9 } }),
  ev("message_stop"),
];

/**
 * SSE fetch-mock: a keretek (szöveg) és szünetek (ms) sorrendben; `stall` → a végén nem zár (csak a megszakítás); `onFrame` →
 * minden ténylegesen elküldött szöveges keret után.
 */
function mockClaude(t: TestContext, frames: Array<string | number>, opts: { stall?: boolean; onFrame?: (frame: string) => void } = {}) {
  const bodies: Array<Record<string, unknown>> = [];
  t.mock.method(globalThis, "fetch", async (_url: unknown, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        let closed = false;
        init?.signal?.addEventListener("abort", () => { closed = true; controller.error(new DOMException("aborted", "AbortError")); });
        const enc = new TextEncoder();
        for (const f of frames) {
          if (closed) return;
          if (typeof f === "number") await sleep(f); else { controller.enqueue(enc.encode(f)); opts.onFrame?.(f); }
        }
        if (!opts.stall && !closed) controller.close();
      },
    });
    return new Response(body, { headers: { "Content-Type": "text/event-stream" } });
  });
  return bodies;
}

test("A1+A3: összefoglaló gondolkodás-delták idleMs-en túl → nem tétlenség; a kérés summarized display-t kér", async (t) => {
  const drive = virtualClock(t);
  const deltas = Array.from({ length: 6 }, (_, i) => [30, ev("content_block_delta", { index: 0, delta: { type: "thinking_delta", thinking: `lépés ${i} ` } })]).flat();
  const bodies = mockClaude(t, [start, thinkingStart, ...deltas, ev("content_block_delta", { index: 0, delta: { type: "signature_delta", signature: "sig" } }), ev("content_block_stop", { index: 0 }), ...textTail]);
  const p = new ClaudeProvider({ apiKey: "test-placeholder", model: "claude-opus-5-5", maxTokens: 1000 });
  const res = await drive(p.chat(msgs, undefined, { stream: { idleMs: 80 } }));
  assert.equal(res.content, "kész", "a gondolkodás szövege nem kerül a tartalomba");
  assert.equal(res.finishReason, "end_turn");
  assert.deepEqual(bodies[0]?.thinking, { type: "adaptive", display: "summarized" });
});

test("A3: csak gondolkodás-állapotjelek (blokk-kezdet, aláírás, blokk-vég) szöveg nélkül, idleMs-en túl → siker", async (t) => {
  const drive = virtualClock(t);
  mockClaude(t, [start, 50, thinkingStart, 50, ev("content_block_delta", { index: 0, delta: { type: "signature_delta", signature: "sig" } }), 50,
    ev("content_block_stop", { index: 0 }), 50, ev("content_block_start", { index: 1, content_block: { type: "redacted_thinking", data: "x" } }), 50,
    ev("content_block_stop", { index: 1 }), 50, ...textTail]);
  const p = new ClaudeProvider({ apiKey: "test-placeholder", model: "claude-opus-5-5", maxTokens: 1000 });
  assert.equal((await drive(p.chat(msgs, undefined, { stream: { idleMs: 80 } }))).content, "kész");
});

test("A4: a valódi elakadás védett — gondolkodás-kezdet után csak ping (az SDK eldobja) → tétlenségi hiba", async (t) => {
  const drive = virtualClock(t);
  mockClaude(t, [start, thinkingStart, ...Array.from({ length: 6 }, () => [30, ev("ping")]).flat()], { stall: true });
  const p = new ClaudeProvider({ apiKey: "test-placeholder", model: "claude-opus-5-5", maxTokens: 1000 });
  await assert.rejects(drive(p.chat(msgs, undefined, { stream: { idleMs: 80 } })), (e: unknown) => {
    assert.ok(e instanceof AIProviderIdleTimeoutError, String(e));
    assert.equal(e.partialContent, "");
    return true;
  });
});

test("review #212: ismételt ÜRES szövegblokk-kezdet/-vég (nem gondolkodás) nem tartja életben az elakadt streamet", async (t) => {
  const drive = virtualClock(t);
  // 10 × 30 ms üres blokk: ha a blokk-vég életjel volna, a tétlenségi hiba csak a 10. blokk UTÁN jöhetne; helyesen előbb jön.
  // KB #206 (303. megj.): falióra-korlát (`Date.now() - t0 < 250`) helyett eseményszámlálás. Virtuális órán a 80 ms-os
  // tétlenségi határidő pontosan a 3. (90 ms-os) blokk előtt jár le — a gép terhelésétől függetlenül.
  const emptyText = (i: number) => [30, ev("content_block_start", { index: i, content_block: { type: "text", text: "" } }), ev("content_block_stop", { index: i })];
  let stops = 0;
  mockClaude(t, [start, ...Array.from({ length: 10 }, (_, i) => emptyText(i)).flat()], { stall: true, onFrame: (f) => { if (f.startsWith("event: content_block_stop")) stops++; } });
  const p = new ClaudeProvider({ apiKey: "test-placeholder", model: "claude-opus-5-5", maxTokens: 1000 });
  await assert.rejects(drive(p.chat(msgs, undefined, { stream: { idleMs: 80 } })), (e: unknown) => e instanceof AIProviderIdleTimeoutError);
  assert.ok(stops < 10, `a nem-gondolkodási blokk-vég nem életjel (a hiba előtt elküldött blokk-vég: ${stops} / 10)`);
});

test("review #212: a Haiku 5.5 és a Mythos 5 effort nélkül is summarized gondolkodást kér", async (t) => {
  const drive = virtualClock(t);
  for (const model of ["claude-haiku-5-5", "claude-mythos-5-1"]) {
    const bodies = mockClaude(t, [start, ...textTail]);
    const p = new ClaudeProvider({ apiKey: "test-placeholder", model, maxTokens: 1000 });
    await drive(p.chat(msgs, undefined, { stream: { idleMs: 500 } }));
    assert.deepEqual(bodies.at(-1)?.thinking, { type: "adaptive", display: "summarized" }, model);
    t.mock.restoreAll();
  }
});

test("A4: teljesen néma stream a kezdés után → tétlenségi hiba", async (t) => {
  const drive = virtualClock(t);
  mockClaude(t, [start], { stall: true });
  const p = new ClaudeProvider({ apiKey: "test-placeholder", model: "claude-opus-5-5", maxTokens: 1000 });
  await assert.rejects(drive(p.chat(msgs, undefined, { stream: { idleMs: 80 } })), (e: unknown) => e instanceof AIProviderIdleTimeoutError);
});

test("A2: beállított effort mellett a display summarized, az effort változatlan", async (t) => {
  const drive = virtualClock(t);
  const bodies = mockClaude(t, [start, ...textTail]);
  const p = new ClaudeProvider({ apiKey: "test-placeholder", model: "claude-opus-5", maxTokens: 1000, reasoningEffort: "high" });
  await drive(p.chat(msgs, undefined, { stream: { idleMs: 500 } }));
  assert.deepEqual(bodies[0]?.thinking, { type: "adaptive", display: "summarized" });
  assert.deepEqual(bodies[0]?.output_config, { effort: "high" });
});

test("A6: régi modell effort nélkül → a streamelt kérés nem küld thinking mezőt", async (t) => {
  const drive = virtualClock(t);
  const bodies = mockClaude(t, [start, ...textTail]);
  const p = new ClaudeProvider({ apiKey: "test-placeholder", model: "claude-3-5-haiku-latest", maxTokens: 1000 });
  await drive(p.chat(msgs, undefined, { stream: { idleMs: 500 } }));
  assert.equal("thinking" in (bodies[0] ?? {}), false);
});

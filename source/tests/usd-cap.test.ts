// P-054 J6 (docs/specs/2026-12-02-or-j6-fejlesztoi-usd-plafon.md): developer USD cap — synthetic contract test (fake model client).
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LessonConversation, type ModelClient, type ModelReply } from "../server/studio/single-run/conversation";
import { installUsdCap, replyCostUsd, usdCapFromEnv, UsdCapError } from "../scripts/lib/usd-cap";

const opus = (usage: ModelReply["usage"]): ModelReply => ({ text: "ok", model: "claude-opus-5-5", truncated: false, usage });

test("replyCostUsd: a gyorsítótár-írás külön, 2× bemeneti áron (ttl 1h) — a P7C Talaj mért számlálója 5,12 USD", () => {
  // 50 hívás összesítve: input 642388 (ebből cached 255095, cacheWrite 387093), output 96005.
  const usd = replyCostUsd(opus({ input: 642388, cachedInput: 255095, cacheWrite: 387093, output: 96005 }));
  assert.equal(Math.round(usd * 100) / 100, 5.12);
  assert.equal(replyCostUsd({ text: "", model: "claude-opus-5-5", truncated: false }), 0);
  const gpt = replyCostUsd({ text: "", model: "gpt-6.1-sol", truncated: false, usage: { input: 1_000_000, cachedInput: 500_000, output: 100_000 } });
  assert.equal(Math.round(gpt * 1000) / 1000, 1 + 0.1 + 1);
});

test("usdCapFromEnv: WEBSULI_USD_CAP pozitív szám; hiányzik → alapérték; érvénytelen → hiba", () => {
  assert.equal(usdCapFromEnv({}, 15), 15);
  assert.equal(usdCapFromEnv({ WEBSULI_USD_CAP: "4.5" }, 15), 4.5);
  assert.throws(() => usdCapFromEnv({ WEBSULI_USD_CAP: "0" }, 15), /WEBSULI_USD_CAP/);
  assert.throws(() => usdCapFromEnv({ WEBSULI_USD_CAP: "sok" }, 15), /WEBSULI_USD_CAP/);
});

function fakeClient(calls: { n: number }): ModelClient {
  // Each reply: 100k cache-write tokens + 10k output = 0.8 + 0.2 = 1.0 USD.
  return { model: "claude-opus-5-5", complete: async () => { calls.n++; return opus({ input: 100_000, cacheWrite: 100_000, output: 10_000 }); } } as unknown as ModelClient;
}

test("installUsdCap: a plafon elérése után a következő hívás NEM indul; a főkönyv minden hívás után íródik", async () => {
  const dir = mkdtempSync(join(tmpdir(), "usd-cap-"));
  const ledgerPath = join(dir, "ledger.json");
  const calls = { n: 0 };
  const cap = installUsdCap({ cap: 2.5, ledgerPath, label: "teszt" });
  try {
    cap.setItem("lecke-1");
    const conv = new LessonConversation("rendszer", fakeClient(calls), null);
    await conv.send([{ type: "text", text: "1" }]);
    await conv.send([{ type: "text", text: "2" }]);
    await conv.send([{ type: "text", text: "3" }]); // 2.0 < 2.5 → still allowed, reaches 3.0
    await assert.rejects(conv.send([{ type: "text", text: "4" }]), (e: unknown) => e instanceof UsdCapError);
    assert.equal(calls.n, 3);
    assert.equal(Math.round(cap.spent() * 100) / 100, 3);
    const ledger = JSON.parse(readFileSync(ledgerPath, "utf8"));
    assert.equal(ledger.cap, 2.5);
    assert.equal(ledger.items["lecke-1"].calls, 3);
    assert.equal(Math.round(ledger.items["lecke-1"].usd * 100) / 100, 3);
  } finally { cap.uninstall(); }
});

test("installUsdCap: új telepítés a korábbi főkönyvet folytatja (újraindítással nem kerülhető meg); canStart előre néz; uninstall visszaállít", async () => {
  const dir = mkdtempSync(join(tmpdir(), "usd-cap-"));
  const ledgerPath = join(dir, "ledger.json");
  const calls = { n: 0 };
  const first = installUsdCap({ cap: 5, ledgerPath, label: "a" });
  await new LessonConversation("r", fakeClient(calls), null).send([{ type: "text", text: "x" }]);
  first.uninstall();
  const second = installUsdCap({ cap: 5, ledgerPath, label: "b" });
  try {
    assert.equal(Math.round(second.spent() * 100) / 100, 1);
    assert.equal(second.canStart(3.9), true);
    assert.equal(second.canStart(4.1), false);
  } finally { second.uninstall(); }
  // After uninstall the original send runs without the cap.
  const conv = new LessonConversation("r", fakeClient(calls), null);
  const r = await conv.send([{ type: "text", text: "y" }]);
  assert.equal(r.text, "ok");
});

test("review #784: a közös főkönyv más folyamat költését is látja, és nem írja felül", async () => {
  const dir = mkdtempSync(join(tmpdir(), "usd-cap-"));
  const ledgerPath = join(dir, "ledger.json");
  const calls = { n: 0 };
  const cap = installUsdCap({ cap: 2.5, ledgerPath, label: "a" });
  try {
    cap.setItem("a");
    const conv = new LessonConversation("r", fakeClient(calls), null);
    await conv.send([{ type: "text", text: "1" }]); // 1.0 in "a"
    // Another process books 1.6 USD into the same file meanwhile.
    const other = JSON.parse(readFileSync(ledgerPath, "utf8"));
    other.items.b = { usd: 1.6, calls: 2 };
    writeFileSync(ledgerPath, JSON.stringify(other));
    assert.equal(Math.round(cap.spent() * 100) / 100, 2.6);
    await assert.rejects(conv.send([{ type: "text", text: "2" }]), (e: unknown) => e instanceof UsdCapError);
    const after = JSON.parse(readFileSync(ledgerPath, "utf8"));
    assert.equal(after.items.b.usd, 1.6, "a másik folyamat tétele megmaradt");
    assert.equal(calls.n, 1);
  } finally { cap.uninstall(); }
});

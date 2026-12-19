import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { VOCAB_DE } from "../client/src/data/vocabBank/vocab-de";
import { checkedAnswers, chargeOnce, checkQuestions, quantity, routeCost, vocabRequest, dedupKey, entryLine, existingKeys, isContentless, ledgerTotal, nextIds, screenCandidate, stepOf, worstCaseCost, wouldExceed } from "../scripts/vocab-bank-generate";

/** Szólétra S3 — keretes szóbank-generátor tiszta részei (hálózat nélkül). Végrehajtás: 2026-11-22-szoletra-szintezes-vegrehajtas.md 10. */

test("futáskorlát: a napló-összeg + a legrosszabb hívás nem lépheti át a keretet", () => {
  const dir = mkdtempSync(join(tmpdir(), "vbg-"));
  const ledger = join(dir, "ledger.jsonl");
  assert.equal(ledgerTotal(ledger), 0, "hiányzó napló = 0");
  writeFileSync(ledger, `${JSON.stringify({ costUsd: 1.25 })}\n${JSON.stringify({ costUsd: 0.5 })}\n`);
  assert.equal(ledgerTotal(ledger), 1.75);
  const worst = worstCaseCost(1000, 1000, { prompt: 2e-6, completion: 10e-6 });
  assert.ok(Math.abs(worst - (1000 * 2e-6 + 1000 * 10e-6)) < 1e-12);
  assert.equal(wouldExceed(24.99, worst, 25), true);
  assert.equal(wouldExceed(1.75, worst, 25), false);
  writeFileSync(ledger, JSON.stringify({ costUsd: -2 }));
  assert.throws(() => ledgerTotal(ledger));
});

test("a szóbank és a vak megoldás közös Astra → Opus útvonala medium, a keret mindkét árat védi", () => {
  const request = vocabRequest("rendszer", "kérés", 1000);
  assert.deepEqual(request.models, ["openai/gpt-6.3-astra", "anthropic/claude-opus-5.5"]);
  assert.deepEqual(request.reasoning, { effort: "medium" });
  assert.equal(request.max_tokens, 1000);
  assert.ok(!("temperature" in request));
  const prices = [
    { id: request.models[0], pricing: { prompt: "0.000008", completion: "0.00004" } },
    { id: request.models[1], pricing: { prompt: "0.000015", completion: "0.000075" } },
  ];
  assert.equal(routeCost(1000, 1000, prices), 1000 * 0.000015 + 1000 * 0.000075);
  assert.throws(() => routeCost(1000, 1000, prices.slice(0, 1)));
  assert.throws(() => routeCost(1000, 1000, [{ ...prices[0], pricing: { prompt: "", completion: "1" } }, prices[1]]));
  assert.equal(wouldExceed(0, 0.01, NaN), true);
  assert.equal(wouldExceed(NaN, 0.01, 1), true);
  assert.equal(wouldExceed(1, -0.5, 1), true);
});

test("hibás darabszám és megoldókészlet hívás előtt megáll", () => {
  for (const n of ["-1", "3.5", "", "1e2", "NaN", "Infinity"]) assert.throws(() => quantity(n, "take0"));
  assert.equal(quantity("0", "take1"), 0);
  assert.throws(() => quantity("0", "count", 1));
  const item = { ref: "q", prompt: "?", options: ["a", "b", "c", "d"], example: "rat", exampleHu: "patkány" };
  assert.equal(checkQuestions({ lang: "en", items: [item] }), "en");
  for (const items of [[], [item, item], ["a"], [{ ...item, options: ["a"] }]]) assert.throws(() => checkQuestions({ lang: "en", items }));
  assert.throws(() => checkQuestions({ lang: "es", items: [item] }));
});

test("kizárólagos költségnapló: a párhuzamos vagy kereten kívüli kérés el sem indul", async t => {
  const dir = mkdtempSync(join(tmpdir(), "vbg-lock-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const ledger = join(dir, "test.jsonl");
  const row = { model: "openai/gpt-6.3-astra", promptTokens: 1, completionTokens: 2, costUsd: 1, ts: "test", phase: "test", genId: "test" };
  let calls = 0;
  const send = async () => ({ row, result: ++calls });
  await chargeOnce(ledger, 1, 1, async () => {
    await assert.rejects(chargeOnce(ledger, 1, 1, send), /EEXIST/);
    return send();
  });
  await assert.rejects(chargeOnce(ledger, 1, 1, send), /FUTÁSKORLÁT/);
  assert.equal(calls, 1);
  await assert.rejects(chargeOnce(ledger, 1.5, 0.5, send), /tényleges/);
  assert.equal(ledgerTotal(ledger), 2);
  await assert.rejects(chargeOnce(ledger, 4, 1, async () => ({ row: { ...row, model: "other" }, result: 1 })), /válaszmodell/);
  assert.equal(ledgerTotal(ledger), 3);
  await assert.rejects(chargeOnce(ledger, 4, 1, async () => { throw new Error("offline"); }), /offline/);
  await assert.rejects(chargeOnce(ledger, 4, 1, send), /EEXIST/);
});

test("duplikátum-kulcs: névelő és kis-/nagybetű nélkül; a kézi bank célszavai is tiltottak", () => {
  assert.equal(dedupKey("der Hund"), "hund");
  assert.equal(dedupKey("l'eau"), "eau");
  assert.equal(dedupKey("The  Cat"), "cat");
  const en = existingKeys("en");
  assert.ok(en.has("house"), "kézi bank: „Ház” angolul → house");
  assert.ok(en.has("mother"), "szóbank");
});

test("jelölt-szűrés: duplikátum, több szó, rossz téma elutasítva; jó jelölt 0. szintű, fokozata mért", () => {
  const taken = existingKeys("de");
  const base = { hu: "x", topic: "animals", pos: "noun", example: "Die Ziege frisst Gras.", exampleHu: "A kecske füvet eszik." };
  assert.equal(screenCandidate({ ...base, term: "der Hund", example: "Der Hund bellt laut." }, "de", taken).reason, "duplikátum");
  assert.equal(screenCandidate({ ...base, term: "die kleine Ziege" }, "de", taken).reason, "nem egyes szó");
  assert.match(screenCandidate({ ...base, term: "die Ziege", topic: "zoo" }, "de", taken).reason ?? "", /^téma/);
  assert.match(screenCandidate({ ...base, term: "Ziege" }, "de", new Set()).reason ?? "", /névelő/);
  const ok = screenCandidate({ ...base, term: "die Ziege" }, "de", new Set());
  assert.ok(ok.entry, ok.reason);
  assert.equal(ok.entry!.level, 0);
  assert.equal(stepOf(ok.entry!, "de"), 1, "Ziege: 5 betű / 1,35 + 2 × (2 − 1) ≈ 5,7 → 1. fokozat");
});

test("azonosító: a téma következő sorszáma; a sor visszaolvasható alak", () => {
  const next = nextIds("de", VOCAB_DE);
  const max = Math.max(...VOCAB_DE.filter((e) => e.id.startsWith("de0-animals-")).map((e) => Number(e.id.slice(-3))));
  const id = next("animals");
  assert.equal(id, `de0-animals-${String(max + 1).padStart(3, "0")}`);
  assert.equal(next("animals"), `de0-animals-${String(max + 2).padStart(3, "0")}`);
  const line = entryLine({ id, term: "die Ziege", hu: "kecske", kind: "word", level: 0, topic: "animals", pos: "noun", example: "Die Ziege frisst Gras.", exampleHu: "A kecske füvet eszik." });
  assert.match(line, /^ {2}\{ id: "de0-animals-\d{3}", term: "die Ziege", .* \},$/);
});

test("tartalmatlan jelölt elutasítva (a cognates-teszt szabálya): der Park = park, le mail ⊂ e-mail; das Auto = autó átmegy", () => {
  assert.equal(isContentless("der Park", "park"), true);
  assert.equal(isContentless("le mail", "e-mail"), true);
  assert.equal(isContentless("steak", "szelet hús, steak"), true);
  assert.equal(isContentless("das Auto", "autó"), false);
  const base = { topic: "food", pos: "noun", example: "Die Pizza ist heiß.", exampleHu: "A pizza forró." };
  assert.equal(screenCandidate({ ...base, term: "die Pizza", hu: "pizza" }, "de", new Set()).reason, "tartalmatlan");
});

test("a vak ellenőrzésben minden kérdéshez egyetlen értelmezhető válasz kell", () => {
  const part = [{ ref: "a" }, { ref: "b" }];
  const a = { ref: "a", answer: 0, ambiguous: false, ageOk: true, exampleOk: true, note: "" };
  const b = { ...a, ref: "b", answer: null };
  assert.deepEqual(checkedAnswers(part, JSON.stringify([b, a])), [b, a]);
  for (const answers of [[a], [b, b], [a, { ...b, ref: "x" }], [a, { ...b, answer: 4 }], [a, { ...b, ageOk: "false" }]]) {
    assert.throws(() => checkedAnswers(part, JSON.stringify(answers)));
  }
});

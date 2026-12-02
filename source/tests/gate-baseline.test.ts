import test from "node:test";
import assert from "node:assert/strict";
import { normalizeGateReason, runBudgetVerdicts, summarizeGate } from "../server/studio/gates/baseline";

/* P-033 SK5b (docs/specs/2026-12-02-p033-sk5b-kapu-alapvonal.md): a kapuk alapvonalának tiszta része — azonosító és idézet nélkül. */

test("B2: az ok normalizált — idézet, fejezetcím, szám, tétel-azonosító kivágva", () => {
  assert.equal(normalizeGateReason("3. fejezet („A téglalap területe”): a kiosztott minta explain,try, a kész blokksor explain"),
    "N. fejezet („…”): a kiosztott minta explain,try, a kész blokksor explain");
  assert.equal(normalizeGateReason("v12 (table): nincs rá hivatkozó blokk"), "(table): nincs rá hivatkozó blokk");
  assert.equal(normalizeGateReason("tiltott minta (todo) itt: lesson.sections.2.blocks.0.text — „TODO: kép”"), "tiltott minta (todo) itt: lesson.sections.N.blocks.N.text — „…”");
  assert.equal(normalizeGateReason("séma: sections.0.blocks.3.params: \"Nagy Imre\" hibás"), "séma: sections.N.blocks.N.params: \"…\" hibás");
  assert.ok(normalizeGateReason("x".repeat(500)).length <= 140, "hosszkorlát");
});

test("B2: összesítés — arány, top-5 darabszám szerint, a jelzés külön, nem bukási ok", () => {
  const r = (ok: boolean, problems: string[]) => ({ gate: "variety", ok, problems, metrics: {} });
  const results = [
    r(true, ["jelzés: a try-arány 1/4 (< 1/3)"]),
    r(false, ["1. fejezet („A”): a kiosztott minta a, a kész blokksor b", "2. fejezet („B”): a kiosztott minta a, a kész blokksor b"]),
    r(false, ["a fejezetszám 3, a kiosztott 4", "jelzés: a try-arány 0/3 (< 1/3)"]),
    r(false, ["4. fejezet („C”): a kiosztott minta a, a kész blokksor b"]),
    r(true, []),
  ];
  const s = summarizeGate("variety", results, 5);
  assert.deepEqual([s.n, s.pass, s.passPct], [5, 2, 40]);
  assert.deepEqual(s.topReasons, [
    { reason: "N. fejezet („…”): a kiosztott minta a, a kész blokksor b", count: 2, lessons: 2 },
    { reason: "a fejezetszám N, a kiosztott N", count: 1, lessons: 1 },
  ]);
  assert.deepEqual(s.topSignals, [{ reason: "a try-arány N/N (< N/N)", count: 2, lessons: 2 }]);
  assert.equal(summarizeGate("x", [], 5).passPct, null, "üres halmaznál nincs arány");
  const many = Array.from({ length: 7 }, (_, i) => r(false, Array.from({ length: i + 1 }, () => `ok${"abcdefg"[i]}`)));
  assert.deepEqual(summarizeGate("x", many, 5).topReasons.map((t) => t.reason), ["okg", "okf", "oke", "okd", "okc"]);
});

test("B1: futáskeret — futásonként minden túllépés, napi jelzés budapesti naponként egyszer", () => {
  const th = { runUsd: 10, dayUsd: 25 };
  const runs = [
    { costUsd: 12, at: "2026-12-01T08:00:00Z" }, // run alert
    { costUsd: 9, at: "2026-12-01T09:00:00Z" },  // 21
    { costUsd: 9, at: "2026-12-01T10:00:00Z" },  // 30 → day alert
    { costUsd: 9, at: "2026-12-01T11:00:00Z" },  // day already sent
    { costUsd: 4, at: "2026-12-01T23:30:00Z" },  // Budapest: 12-02 00:30 → new day
  ];
  const v = runBudgetVerdicts(runs, th);
  assert.deepEqual(v.map((x) => x.ok), [false, true, false, true, true]);
  assert.deepEqual(v[0].problems, ["futásonkénti költségküszöb túllépve"]);
  assert.deepEqual(v[2].problems, ["napi költségküszöb túllépve"]);
  assert.ok(v.every((x) => x.gate === "runBudget"));
  assert.deepEqual(runBudgetVerdicts([...runs].reverse(), th).map((x) => x.ok), v.map((x) => x.ok).reverse(), "időrendben ítél, a bemenet sorrendjében ad vissza");
});

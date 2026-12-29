import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { budgetAlerts, budgetBaseline, PRICE_PER_MTOK, RUN_BUDGET_ALERT, RUN_ROUND_LIMITS, runBudgetThresholds, runCostUsd, runCostUsdUpper, trialBudgetVerdict } from "../shared/run-budget";
import { TelemetryRecorder } from "../server/studio/single-run/telemetry";
import type { StationTelemetry } from "../shared/run-telemetry";
import { SINGLE_RUN_FIX_ROUNDS, SINGLE_RUN_REVIEW_ROUNDS } from "../server/studio/single-run/engine";
import { PACKET_ATTEMPTS, PACKET_RESCUE_ATTEMPTS } from "../server/studio/experience-builder";

/* P-029 SK3a (docs/specs/2026-12-01-p029-sk3a-futaskeret.md): futáskeret — költség, körkorlátok, jelzési küszöbök, próbakeret. */

const station = (input: number, cached: number, output: number): StationTelemetry => ({ turns: 1, fixTurns: 0, input, cached, output, ms: 1000 });
const telemetry = (stations: Record<string, ReturnType<typeof station>>) => ({ version: 1 as const, model: "m", fallback: false, models: ["m"], totalMs: 0, stations, fresh: { calls: 0, input: 0, cached: 0, output: 0 }, gates: {} });

test("K1: a futás költsége az állomások tokenjeiből (a gyorsítótárból olvasott bemenet olcsóbb); régi / hiányzó telemetria → 0", () => {
  assert.deepEqual(PRICE_PER_MTOK, { input: 4, cached: 0.2, cacheWrite: 8, output: 20 });
  // tananyag: 1 M bemenet, ebből 0,5 M gyorsítótárból, 0,1 M kimenet → 0,5·4 + 0,5·0,2 + 0,1·20 = 4,1 USD; lektor: 0,2 M + 0,05 M → 0,8 + 1 = 1,8 USD.
  const t = telemetry({ tananyag: station(1_000_000, 500_000, 100_000), lektor: station(200_000, 0, 50_000) });
  assert.equal(Math.round(runCostUsd(t) * 1e6) / 1e6, 5.9);
  assert.equal(runCostUsd(null), 0);
  assert.equal(runCostUsd({} as never), 0, "állomások nélkül 0");
  assert.equal(runCostUsd(telemetry({ x: station(Number.NaN, 0, 0) })), 0, "nem véges szám nem számít");
  // Review #757: a gyorsítótár-írás (cache_creation, 1 órás TTL) a bemeneti ár 200%-a — 1 M írás = 8 USD, nem 4; a régi (mező nélküli) telemetria alsó becslés.
  const written = { ...station(1_000_000, 0, 0), cacheWrite: 1_000_000 };
  assert.equal(Math.round(runCostUsd(telemetry({ a: written })) * 1e6) / 1e6, 8);
  assert.equal(Math.round(runCostUsd(telemetry({ a: station(1_000_000, 0, 0) })) * 1e6) / 1e6, 4, "mező nélkül alapáron (alsó becslés)");
  assert.equal(Math.round(runCostUsdUpper(telemetry({ a: station(1_000_000, 400_000, 0) })) * 1e6) / 1e6, 4.88, "felső becslés: 0,6 M írás · 8 + 0,4 M olvasás · 0,2");
  assert.equal(Math.round(runCostUsd(telemetry({ a: { ...station(100, 50, 0), cacheWrite: 999 } })) * 1e9) / 1e9, (50 * 8 + 50 * 0.2) / 1e6, "az írás nem lehet több a nem olvasott bemenetnél");
  const rec = new TelemetryRecorder(null, () => 0);
  rec.record("tananyag", { model: "m", usage: { input: 1000, cachedInput: 200, output: 10, cacheWrite: 300 } }, 5);
  rec.record("tananyag", { model: "m", usage: { input: 1000, cachedInput: 900, output: 10, cacheWrite: 0 } }, 5);
  rec.record("lektor", { model: "m", usage: { input: 10, cachedInput: 0, output: 1 } }, 5);
  const snap = rec.snapshot("m");
  assert.equal(snap.stations.tananyag.cacheWrite, 300);
  assert.ok(!("cacheWrite" in snap.stations.lektor), "írás nélkül a mező nem jelenik meg (régi alak)");
});

test("K2: a körkorlátok egy helyen, a mai értékekkel; a motor és a bank állandói onnan jönnek", () => {
  assert.deepEqual(RUN_ROUND_LIMITS, { stationFixRounds: 3, reviewRounds: 2, packetAttempts: 3, packetRescue: 1 });
  assert.deepEqual([SINGLE_RUN_FIX_ROUNDS, SINGLE_RUN_REVIEW_ROUNDS, PACKET_ATTEMPTS, PACKET_RESCUE_ATTEMPTS], [3, 2, 3, 1]);
  assert.match(readFileSync("server/studio/single-run/engine.ts", "utf8"), /SINGLE_RUN_FIX_ROUNDS = RUN_ROUND_LIMITS\.stationFixRounds/);
  assert.match(readFileSync("server/studio/single-run/conversation.ts", "utf8"), /ttl: "1h"/, "a 8 USD-os írási ár az 1 órás gyorsítótárhoz tartozik — TTL-váltásnál az árat is igazítsd");
  assert.match(readFileSync("server/studio/single-run/engine.ts", "utf8"), /SINGLE_RUN_REVIEW_ROUNDS = RUN_ROUND_LIMITS\.reviewRounds/);
  assert.match(readFileSync("server/studio/experience-builder.ts", "utf8"), /PACKET_ATTEMPTS = RUN_ROUND_LIMITS\.packetAttempts/);
  assert.match(readFileSync("server/studio/experience-builder.ts", "utf8"), /PACKET_RESCUE_ATTEMPTS = RUN_ROUND_LIMITS\.packetRescue/);
});

test("K3: a jelzési küszöbök — futásonként és naponta egyszer; felülírás csak érvényes pozitív számmal", () => {
  const th = { runUsd: 9, dayUsd: 30 };
  const none = { run: false, day: false };
  assert.deepEqual(budgetAlerts({ runUsd: 9.01, dayUsdBefore: 0, alreadySent: none }, th), ["run"]);
  assert.deepEqual(budgetAlerts({ runUsd: 9.01, dayUsdBefore: 0, alreadySent: { run: true, day: false } }, th), [], "a futásonkénti jelzés egyszer");
  assert.deepEqual(budgetAlerts({ runUsd: 8.99, dayUsdBefore: 0, alreadySent: none }, th), [], "a küszöb alatt nincs jelzés");
  assert.deepEqual(budgetAlerts({ runUsd: 9, dayUsdBefore: 0, alreadySent: none }, th), [], "a küszöb maga még nem átlépés");
  assert.deepEqual(budgetAlerts({ runUsd: 5, dayUsdBefore: 26, alreadySent: none }, th), ["day"], "a napi összeg átlépi a napi küszöböt");
  assert.deepEqual(budgetAlerts({ runUsd: 5, dayUsdBefore: 26, alreadySent: { run: false, day: true } }, th), [], "a napi jelzés naponta egyszer");
  assert.deepEqual(budgetAlerts({ runUsd: 10, dayUsdBefore: 25, alreadySent: none }, th), ["run", "day"]);
  assert.deepEqual(runBudgetThresholds({}), RUN_BUDGET_ALERT);
  assert.deepEqual(runBudgetThresholds({ RUN_BUDGET_ALERT_USD: "12.5", RUN_BUDGET_ALERT_DAY_USD: "40" }), { runUsd: 12.5, dayUsd: 40 });
  for (const bad of ["", "abc", "-3", "0", "Infinity", "1e999"]) {
    assert.deepEqual(runBudgetThresholds({ RUN_BUDGET_ALERT_USD: bad, RUN_BUDGET_ALERT_DAY_USD: bad }), RUN_BUDGET_ALERT, `érvénytelen: ${JSON.stringify(bad)}`);
  }
  assert.ok(RUN_BUDGET_ALERT.runUsd > 0 && RUN_BUDGET_ALERT.dayUsd >= RUN_BUDGET_ALERT.runUsd);
});

test("K4: a próbakeret ítélete — a keret elérésekor megáll, alatta megy", () => {
  // 7,49 USD = 1 872 500 kimeneti token · 20 / 1e6; 7,50 USD = 1 875 000.
  assert.deepEqual(trialBudgetVerdict(telemetry({ a: station(0, 0, 374_500) }), 7.5), { state: "ok" });
  assert.equal(Math.round(runCostUsd(telemetry({ a: station(0, 0, 374_500) })) * 100) / 100, 7.49);
  assert.deepEqual(trialBudgetVerdict(telemetry({ a: station(0, 0, 374_900) }), 7.5), { state: "ok" }, "7,498 USD még a 7,50-es keret alatt (review #757: nincs centes kerekítés)");
  const stop = trialBudgetVerdict(telemetry({ a: station(0, 0, 375_000) }), 7.5);
  assert.equal(stop.state, "stop");
  assert.match(stop.reason ?? "", /7\.50 USD.*7\.50 USD/);
  assert.equal(trialBudgetVerdict(null, 7.5).state, "ok", "telemetria nélkül 0 USD");
});

test("K5: az alapvonal — futásonként és naptári naponként (Europe/Budapest) átlag, 95. percentilis, maximum; azonosító nélkül", () => {
  const runs = [
    { costUsd: 2, ms: 10 * 60_000, at: "2026-11-20T22:30:00Z" }, // budapesti idő szerint 11-20 23:30
    { costUsd: 4, ms: 20 * 60_000, at: "2026-11-20T23:30:00Z" }, // budapesti idő szerint 11-21 00:30
    { costUsd: 6, ms: 30 * 60_000, at: "2026-11-21T10:00:00Z" },
  ];
  const b = budgetBaseline(runs);
  assert.deepEqual(b.run, { n: 3, meanUsd: 4, p95Usd: 6, maxUsd: 6, meanMin: 20, p95Min: 30, maxMin: 30 });
  assert.deepEqual(b.days, [{ day: "2026-11-20", runs: 1, usd: 2 }, { day: "2026-11-21", runs: 2, usd: 10 }]);
  assert.deepEqual(b.day, { n: 2, meanUsd: 6, p95Usd: 10, maxUsd: 10 });
  assert.deepEqual(budgetBaseline([]).run.n, 0);
  const script = readFileSync("scripts/measure/run-budget-baseline.mts", "utf8");
  assert.match(script, /withReadOnlyDb/, "csak írásvédett tranzakcióban olvas");
  assert.doesNotMatch(script, /select[^;]*\bid\b/i, "a lekérdezés nem kér azonosítót");
});

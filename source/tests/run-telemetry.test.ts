import test from "node:test";
import assert from "node:assert/strict";
import { TelemetryRecorder } from "../server/studio/single-run/telemetry";
import { telemetryOf, telemetryView } from "../shared/run-telemetry";

/* J3 (docs/specs/2026-10-16-egyfutas-atvilagitas.md): futásonkénti telemetria — gyűjtés, folytatásnál összeadás, a felület nézete. */

test("J3: a gyűjtő állomásonként és a friss hívásokra összead; a tartalékmodell válasza jelzett", () => {
  let now = 1000;
  const rec = new TelemetryRecorder(null, () => now);
  rec.record("tananyag", { model: "gpt-6.3-astra", usage: { input: 1000, cachedInput: 800, output: 50 } }, 1200);
  rec.record("tananyag", { model: "gpt-6.3-astra", usage: { input: 1100, cachedInput: 900, output: 60 } }, 800, { fix: true });
  rec.record("gyakorlóbank", { model: "claude-opus-5-6", usage: { input: 500, output: 40 } }, 300, { fresh: true });
  rec.gates.quizBlindRemoved += 2;
  now = 6000;
  const t = rec.snapshot("gpt-6.3-astra");
  assert.deepEqual(t.stations["tananyag"], { turns: 2, fixTurns: 1, input: 2100, cached: 1700, output: 110, ms: 2000 });
  assert.deepEqual(t.fresh, { calls: 1, input: 500, cached: 0, output: 40 });
  assert.equal(t.fallback, true, "az Opus 5.5 válasza tartalékváltás");
  assert.equal(t.totalMs, 5000);
  assert.equal(t.gates.quizBlindRemoved, 2);
  assert.deepEqual(telemetryOf({ telemetry: t }), t);
  assert.equal(telemetryOf({}), null, "régi jobnál nincs telemetria");
});

test("J3/J5: folytatásnál a mentett telemetria folytatódik (idő, számok, kapuk összeadódnak)", () => {
  let now = 0;
  const first = new TelemetryRecorder(null, () => now);
  first.record("tananyag", { model: "gpt-6.3-astra", usage: { input: 10, output: 1 } }, 5);
  first.gates.answerKeyFails = 3;
  now = 100;
  const saved = first.snapshot("gpt-6.3-astra");
  now = 1000;
  const resumed = new TelemetryRecorder(saved, () => now);
  resumed.record("tananyag", { model: "gpt-6.3-astra", usage: { input: 20, output: 2 } }, 7);
  now = 1050;
  const t = resumed.snapshot("gpt-6.3-astra");
  assert.equal(t.stations["tananyag"].turns, 2);
  assert.equal(t.stations["tananyag"].input, 30);
  assert.equal(t.totalMs, 150);
  assert.equal(t.gates.answerKeyFails, 3);
  assert.equal(saved.stations["tananyag"].turns, 1, "a mentett pillanatkép nem változik");
});

test("J3: a JobMonitor nézete — összegzés, állomás-sorok, csak a megtörtént kapuesemények", () => {
  const rec = new TelemetryRecorder(null, () => 0);
  rec.record("lektorálás", { model: "claude-opus-5-6", usage: { input: 2_500_000, cachedInput: 2_000_000, output: 12_000 } }, 61_000, { fresh: true });
  rec.gates.lengthOverBudget = true;
  const v = telemetryView(rec.snapshot("claude-opus-5-6"));
  assert.match(v.summary, /claude-opus-5-6 · 0 s · 1 forduló \(1 friss\) · bemenet 2\.50 M \(80% gyorsítótárból\) · kimenet 12 e/);
  assert.deepEqual(v.rows, [{ station: "lektorálás", turns: "1", input: "2.50 M", cachedPct: "80%", output: "12 e", time: "61 s" }]);
  assert.deepEqual(v.gates, ["A Tananyag lap a szókeret fölött maradt"]);
});

/* S3a-1b (docs/specs/2026-11-29-tgm-s3a1b-abrafolt-forrasra.md): az ábrafolt eredménye (`telemetry.visuals`) — vágva, folytatásnál
   megmarad, a felületen egy sor. */
test("S3a-1b: telemetry.visuals — legfeljebb 40 eldobott sor, ok ≤ 200 karakter, nézetsor; nélküle nincs mező", async () => {
  const { RUN_VISUALS_LIMITS } = await import("../shared/run-telemetry");
  assert.deepEqual(RUN_VISUALS_LIMITS, { dropped: 40, reasonChars: 200 });
  const rec = new TelemetryRecorder(null, () => 0);
  assert.equal(rec.snapshot("gpt-6.3-astra").visuals, undefined, "ábrafolt-eredmény nélkül nincs mező (KI futás bájtra a régi)");
  const dropped = Array.from({ length: 45 }, (_, i) => ({ section: i, animKind: "table", sourceVisualId: "v1", reason: "x".repeat(300) }));
  rec.recordVisuals({ proposed: 50, kept: 5, dropped, fixRound: true, failure: "y".repeat(300) });
  const t = rec.snapshot("gpt-6.3-astra");
  assert.equal(t.visuals!.dropped.length, 40);
  assert.equal(t.visuals!.dropped[0].reason.length, 200);
  assert.equal(t.visuals!.failure!.length, 200);
  assert.deepEqual([t.visuals!.proposed, t.visuals!.kept, t.visuals!.fixRound], [50, 5, true]);
  assert.deepEqual(new TelemetryRecorder(t, () => 0).snapshot("gpt-6.3-astra").visuals, t.visuals, "folytatásnál megmarad");
  assert.ok(telemetryView(t).gates.includes(`Ábrák: 50 javasolt, 5 beillesztve, 40 eldobva (javító fordulóval) — ${"y".repeat(200)}`), JSON.stringify(telemetryView(t).gates));
});

test("S4b (E26): fixReasons — legfeljebb 60 ok, ok ≤ 300 karakter, a túlcsordulás számlálva; folytatásnál megmarad; nézetsor", async () => {
  const { RUN_FIX_REASON_LIMITS } = await import("../shared/run-telemetry");
  assert.deepEqual(RUN_FIX_REASON_LIMITS, { reasons: 60, reasonChars: 300 });
  const rec = new TelemetryRecorder(null, () => 0);
  assert.equal(rec.snapshot("gpt-6.3-astra").fixReasons, undefined, "ok nélkül nincs mező");
  for (let i = 0; i < 61; i++) rec.addFixReason({ station: "gyakorlóbank", section: i % 3, attempt: i, reason: "x".repeat(400) });
  const t = rec.snapshot("gpt-6.3-astra");
  assert.equal(t.fixReasons!.length, 60);
  assert.equal(t.fixReasons![0].reason.length, 300);
  assert.deepEqual([t.fixReasons![0].station, t.fixReasons![0].section, t.fixReasons![0].attempt], ["gyakorlóbank", 0, 0]);
  assert.equal(t.gates.fixReasonsDropped, 1);
  const resumed = new TelemetryRecorder(t, () => 0);
  assert.deepEqual(resumed.snapshot("gpt-6.3-astra").fixReasons, t.fixReasons, "folytatásnál megmarad");
  resumed.addFixReason({ station: "tananyagterv", reason: "y" });
  assert.equal(resumed.snapshot("gpt-6.3-astra").fixReasons!.length, 60, "a plafon a teljes listára érvényes");
  assert.equal(resumed.snapshot("gpt-6.3-astra").gates.fixReasonsDropped, 2);
  assert.ok(telemetryView(t).gates.includes("Javító fordulók rögzített oka: 60 (további 1 elhagyva)"), JSON.stringify(telemetryView(t).gates));
  // Review #737: az okok szövege is látszik — az utolsó 5, egyenként 160 karakterre vágva, a fejezet 1-től számozva.
  const reasonLines = telemetryView(t).gates.filter((g) => g.startsWith("Javítás oka — "));
  assert.equal(reasonLines.length, 5);
  assert.equal(reasonLines[0], `Javítás oka — gyakorlóbank (${(55 % 3) + 1}. fejezet): ${"x".repeat(160)}`);
  rec.gates.quotesRelocated = 2;
  assert.ok(telemetryView(rec.snapshot("m")).gates.includes("Idézet a forrás saját szövegére igazítva (javító forduló nélkül): 2"));
});

test("S4b review #737: a közvetlen javító forduló (timed reason) oka a fixReasons-be kerül; reason nélkül nem", async () => {
  const { timed } = await import("../server/studio/single-run/telemetry");
  const rec = new TelemetryRecorder(null, () => 0);
  const reply = { text: "{}", model: "m", truncated: false, usage: { input: 1, cachedInput: 0, output: 1 } };
  await timed(rec, "szókeret", async () => reply, { fix: true, reason: "a Tananyag lap 3000 látható szó" });
  await timed(rec, "tananyag", async () => reply, { fix: true });
  assert.deepEqual(rec.snapshot("m").fixReasons, [{ station: "szókeret", reason: "a Tananyag lap 3000 látható szó" }]);
});

test("A futási keret hívásonként árazza az Astrát, az Opust és a folytatott futást", async () => {
  const { runCostUsd, runCostUsdUpper, trialBudgetVerdict } = await import("../shared/run-budget");
  const rec = new TelemetryRecorder();
  rec.record("terv", { model: "gpt-6.3-astra", usage: { input: 4000, output: 2000 } }, 1);
  const first = rec.snapshot("gpt-6.3-astra");
  assert.equal(runCostUsd(first), 0.112);
  assert.equal(trialBudgetVerdict(first, 0.10).state, "stop");
  const resumed = new TelemetryRecorder(first);
  resumed.record("terv", { model: "claude-opus-5-6", usage: { input: 4000, output: 2000 } }, 1);
  resumed.record("terv", { model: "gpt-6.3-astra", usage: { input: 270_000, output: 1000 } }, 1);
  const mixed = resumed.snapshot("claude-opus-5-6");
  assert.equal(runCostUsd(mixed).toFixed(3), "2.368");
  assert.equal(runCostUsdUpper(mixed).toFixed(3), "2.384");
  assert.equal(runCostUsd(first), 0.112);
});

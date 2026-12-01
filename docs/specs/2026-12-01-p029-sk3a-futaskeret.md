# Terv: P-029 SK3a — futáskeret: költségszámítás, körkorlátok egy helyen, jelzési küszöbök, próbakeret-ítélet, alapvonal

Követelmény: P-029 („Stúdió S4, SK3”). Feladat: P-029-SK3A. Szülőterv: `docs/specs/2026-11-18-tananyag-gyartas-minoseg-vegrehajtas.md`
„SK3 — Körszám-plafon, költségjelzés, próbakeret” (605. sortól; D7 és P-065 / D9 tulajdonosi döntés: a költségkorlát MINDENHOL csak
jelez, vészleállítás KIZÁRÓLAG a fizetős próbafutás kemény keretén).

## Bontás (a skill szeletbontási szabálya: tiszta modul + mérőszkript ↔ motorbekötés)

- **SK3a (ez a PR):** `shared/run-budget.ts` (tiszta), a körkorlát-állandók egy helyről (értékük változatlan), a
  `scripts/measure/run-budget-baseline.mts` alapvonal-mérő (csak olvas), egységtesztek; az alapvonal ÉLŐ mérése (írásvédett) és a
  küszöbök beállítása a mért 95. percentilisből.
- **SK3b (P-029-SK3B, külön PR):** a `timed(…)` utáni jelzés a motorban (`gateResults` `runBudget`, napló, adminlevél, egyszeriség a
  job kimenetében és a napi összeg a jobok telemetriájából), a próbakeret átadása a mérőharnessből (`MEASURE_BUDGET_USD` →
  `SingleRunInput.trialBudgetUsd`, a hívás ELŐTTI ítélet, `gateStop`), éles indítási út nem adja át.

## Cél (SK3a)

1. `shared/run-budget.ts`:
   - `PRICE_PER_MTOK = { input: 4, cached: 0.4, cacheWrite: 5, output: 20 }` (USD / millió token; a gyorsítótárból olvasott bemenet
     a bemeneti ár 10%-a, a gyorsítótár-írás 125%-a — a repó `scripts/content-review/lib.ts` `costUsd` ugyanígy számol; review #757:
     a telemetria a gyorsítótár-írást külön `cacheWrite` mezőben őrzi, a régi telemetria alsó becslés, `runCostUsdUpper` a felső); `runCostUsd(telemetry)` az állomások összegéből (a
     friss hívások az állomásokban már benne vannak), régi / hiányzó telemetriánál 0.
   - `RUN_ROUND_LIMITS = { stationFixRounds: 3, reviewRounds: 2, packetAttempts: 3, packetRescue: 1 }` — a mai értékek.
   - `RUN_BUDGET_ALERT` (futásonként / naponta, USD; a mért alapvonal 95. percentilise) és `runBudgetThresholds(env)`:
     `RUN_BUDGET_ALERT_USD`, `RUN_BUDGET_ALERT_DAY_USD` felülírás (érvénytelen / nem pozitív → alapérték).
   - `budgetAlerts({ runUsd, dayUsdBefore, alreadySent }, thresholds)` → az MOST átlépett küszöbök (`"run"` / `"day"`), küszöbönként
     egyszer.
   - `trialBudgetVerdict(telemetry, hardStopUsd)` → `ok` / `stop` (okkal) — kizárólag a próbafutásnak (SK3b köti be).
   - `budgetBaseline(runs)` → futásonként (költség, perc) és naptári naponként (Europe/Budapest) átlag / 95. percentilis / maximum.
2. Körkorlátok egy helyről: `SINGLE_RUN_FIX_ROUNDS`, `SINGLE_RUN_REVIEW_ROUNDS` (`engine.ts`), `PACKET_ATTEMPTS`,
   `PACKET_RESCUE_ATTEMPTS` (`experience-builder.ts`) a `RUN_ROUND_LIMITS`-ból — értékük és a megállás módja nem változik.
3. `scripts/measure/run-budget-baseline.mts`: írásvédett tranzakcióban a `studio_jobs.output.telemetry` sorokból futásonként
   költség + futásidő, a jelentés azonosító nélkül (`--json` / Markdown).

## Nem cél (SK3a)

- Bármilyen motorbeli viselkedésváltozás (jelzés, levél, megállás) — SK3b. Új tábla / migráció. Vészleállító kapcsoló (D7: nem kell).

## Elfogadás (EARS)

- **K1** — THE `runCostUsd` SHALL rögzített telemetriára a kézzel számolt értéket adni; régi telemetriára 0-t.
- **K2** — THE körkorlát-állandók SHALL 3 / 2 / 3 / 1 értékűek lenni, és a motor / bank állandói SHALL a `RUN_ROUND_LIMITS`-ból jönni.
- **K3** — THE `budgetAlerts` SHALL a küszöb felett `["run"]`-t adni, de `alreadySent.run` mellett `[]`-t; a napi küszöb második
  átlépésénél `[]`-t; a küszöb alatt `[]`-t. Érvénytelen környezeti felülírás → alapérték.
- **K4** — THE `trialBudgetVerdict` SHALL 7,49 USD-nél `ok`, 7,50 USD-nél `stop` lenni (7,5 USD-os keretnél).
- **K5** — THE alapvonal-mérő SHALL csak olvasni, és a kimenete SHALL job-azonosítót nem tartalmazni.

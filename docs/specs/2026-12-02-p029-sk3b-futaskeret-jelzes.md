# Terv: P-029 SK3b — futáskeret-jelzés a motorban, adminlevél, egyszeriség, próbakeret a mérőharnessből

Követelmény: P-029. Feladat: P-029-SK3B. Szülőterv: `docs/specs/2026-11-18-tananyag-gyartas-minoseg-vegrehajtas.md` „SK3” 4–6. lépés;
előzmény: `docs/specs/2026-12-01-p029-sk3a-futaskeret.md` (SK3a, PR #757 — `shared/run-budget.ts`). Tulajdonosi döntés D7 / P-065:
éles gyártásban a költségkorlát CSAK jelez (a futás megy tovább); kemény megállás KIZÁRÓLAG a fizetős próbafutás keretén.

Függés: az ág a #757 (`feat/p029-sk3a-futaskeret`) ágáról indul, mert a `shared/run-budget.ts` még nincs a mainen. A #757 beolvadása
után az ág saját commitjai `cherry-pick -x`-szel új, mainről induló ágra kerülnek (a skill „Régi / rétegzett PR” 7. pontja).

## Cél

1. `server/studio/single-run/budget-alert.ts` (új):
   - `createRunBudgetGuard({ jobId, snapshot, recordGate, log, sent, trialBudgetUsd, budget })` → `{ before(station), after(station) }`.
   - `before`: csak ha `trialBudgetUsd` meg van adva — `trialBudgetVerdict(snapshot(), trialBudgetUsd)`; `stop` → `{ gate: "trialBudget",
     reason }` (a hívó `SingleRunError`-t dob, a modellhívás NEM indul).
   - `after` (soha nem dob): `runCostUsd(snapshot())`, a napi állapot (`budget.dayState(jobId)` → `{ usdBefore, sent }`, futásonként
     egyszer lekérve; hiba → csak a futásonkénti jelzés, naplózva), `budgetAlerts(…)`. Átlépett küszöbönként: `gateResults`
     bejegyzés (`gate: "runBudget"`, `mode: "report"`, `ok: false`, `metrics: { usd, threshold, day? }`), naplósor, levél
     (`budget.notify`), a jelző (`run` / `day`) beáll — egyszeriség.
   - `budgetAlertMail(kind, ctx)`: tárgy „WEBSULI gyártás — költségküszöb átlépve”; tartalom: melyik küszöb, számolt költség, küszöb,
     állomás, eddigi idő, job-azonosító; `mailto:` és lecke-cím / forrásszöveg nincs benne.
   - `budapestDayStart(now)`: az aznapi budapesti éjfél UTC-ben (a napi összeg ablaka).
2. `telemetry.ts`: a `TelemetryRecorder` opcionális `guard`-ot kap; a `timed(…)` a hívás ELŐTT `guard.before`, a rögzítés UTÁN
   `guard.after` (a hiba nem megy tovább).
3. `engine.ts`: `SingleRunInput.trialBudgetUsd?`, `SingleRunDeps.budget?` (`thresholds?`, `dayState?`, `notify?`). A guard a futás
   elején jön létre; a jelző a job kimenetében (`output.budgetAlert = { run, day }`) — folytatáskor a mentettből indul, újra nem
   küld; próbakeret-megállásnál `output.gateStop = { gate: "trialBudget", reason }`, a job `error` állapotú (a meglévő megállási út),
   folytatható. Folytatáskor a régi `gateStop` törlődik.
4. `live.ts`: `budget` az éles úton — küszöbök `runBudgetThresholds(process.env)`; `dayState`: az aznap (budapesti nap) indult vagy
   zárult egyfutásos jobok (`output.singleRun` van, nem ez a job) `output.telemetry`-jének `runCostUsd` összege és
   `output.budgetAlert.day` jelzője (új tábla nélkül); `notify`: `resolveAdminRecipients(process.env)` címzettjeinek
   `sendAdminNotification(…, { quiet: true })`; E2E-módban (`isE2eMode`) nincs levél. Az éles indítási út (`runSingleUpload`,
   `runSingleFromMap`, `runSingleResume`) `trialBudgetUsd`-t NEM ad át.
5. `scripts/measure/single-run-measure.mts`: `MEASURE_BUDGET_USD` (alap 7,5; érvénytelen → 7,5) → `trialBudgetUsd`.

## Nem cél

- Éles futás megállítása költség / idő miatt; új körplafon; vészleállító kapcsoló (D7). Új tábla / migráció.

## Elfogadás (EARS)

- **K1** — WHEN éles (próbakeret nélküli) futás számolt költsége a futásonkénti küszöb fölé ér, THE motor SHALL ugyanannyi
  modellhívással közzétenni, mint küszöb nélkül, a `gateResults`-ban `runBudget` jelzéssel, és a levélküldőt pontosan egyszer hívni.
- **K2** — WHEN a futás folytatódik és a mentett kimenetben `budgetAlert.run = true`, THE motor SHALL újabb futásonkénti levelet nem
  küldeni.
- **K3** — WHEN a napi összeg (`usdBefore` + a futás) a napi küszöb fölé ér és aznap még nem ment levél, THE motor SHALL egy napi
  jelzést adni; `sent = true` mellett nem; a napi állapot lekérésének hibája → csak a futásonkénti jelzés.
- **K4** — THE levél SHALL a tárgyat, a küszöböt, a költséget, az állomást és a job-azonosítót tartalmazni, `mailto:`-t nem; a
  levélküldő hibája SHALL nem dobni; címzett nélkül nincs küldés és nincs hiba.
- **K5** — WHEN `trialBudgetUsd` meg van adva és a számolt költség eléri, THE motor SHALL a következő modellhívást nem indítani,
  `gateStop`-ot írni, a jobot `error` állapotba tenni (folytatható).
- **K6** — THE éles indítási út SHALL `trialBudgetUsd`-t nem átadni (forrás-szintű teszt).

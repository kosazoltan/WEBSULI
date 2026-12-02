# P-030-SK2-ENFORCE — a változatossági kapu tiltó módban

Tulajdonosi döntés (2026-12-02, űrlap): „Igen, kapcsoljuk tiltó módba.” Előzmény: `docs/specs/2026-11-28-sk2b-valtozatossagi-kapu.md`
(SK2b: `report`; „Javító forduló vagy közzététel-tiltás (az `enforce` külön döntés)”).

## Háttér (mért)

- A kapcsoló KÓDBELI alapérték: `server/studio/gates/config.ts` `GATE_MODES.variety = "report"` (nincs env-kapcsoló; a futás
  `deps.gateModes`-szal csak tesztből / mérőharnessből írható felül).
- A kapu ma a KÖZZÉTÉTEL UTÁN mér (`engine.ts`, a `publishLesson` után) — `enforce` értékkel sem tudna megállítani.
- Kapu-alapvonal (#807, `scripts/measure/gate-baseline.mts`, élő DB csak olvasva): 22/23 kiosztott lecke átmegy (96%).

## Követelmények

- R1 `GATE_MODES.variety = "enforce"`.
- R2 Javítókör a tiltás ELŐTT: `enforce` módban a szerzői állomás érvényesítője (`validateLesson`) a kiosztott minta eltéréseit
  (a kapu nem-jelzés problémái, „Változatossági kapu:” előtaggal) javító fordulóra adja — a meglévő állomás-javítókör (≤
  `SINGLE_RUN_FIX_ROUNDS`, közös keret) fut le; a lektori „javított tananyag” ugyanígy.
- R3 Közzététel előtti tiltás: a kapu a kiadási kapu után, a `publishLesson` ELŐTT mér (minden módban egyszer, telemetriasor);
  `enforce` + bukás → `gateStop: { gate: "variety", problems }`, `SingleRunError("változatossági kapu")`, a lecke mentve marad
  (piszkozat), közzététel nincs. A „jelzés:” sorok (try-arány, ábrafajta-arány) nem tiltanak.
- R4 `report` módban (felülírással) a viselkedés a régi: mér, telemetria, nem állít meg, nincs plusz javító kérés.
- R5 A kapu hibája (kivétel) nem állít meg (mint eddig: `gateErrors` +1, napló).

## Nem cél

- Külön, célzott pótló forduló a közzététel előtt (a teljes lecke újraírása a bank után kockázatos; a javítás a szerzői
  állomáson történik, ahol a blokksor még szabadon változhat).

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

## Mérés a kapcsolás előtt (tulajdonosi döntés 2026-12-06, 0 USD)

Tulajdonos (2026-12-06, űrlap): „Előbb mérd meg 0 USD-ért a mostani gyártásokon, és ha ritkán jelez tévesen (5% alatt),
kapcsold tiltóra.” Mérés: a valódi `varietyGate` importálva, offline, az élő DB csak-olvasó exportján (részletek, nyers ítéletek:
`D:/tmp/sk2-meres/{eredmeny.json,osszegzo.md}`; a 12 élő report-kapusorral 12/12 egyezés).

- Populáció: 273 publikált lecke, ebből 28-nak van program által kiosztott mintája (csak ezeken dönt a kapu); 30 napos gyártás:
  61 futás, ebből 34 kiosztott mintás — ez az összes valaha volt kiosztott mintás futás (teljes populáció).
- Közzététel előtti kapu: 1/34 futás jelez (2,94%, 95% CI Wilson 0,5–14,9%); lecke-szinten 1/28 (3,57%).
- Szerzői javítókör (R2, a tárolt 3. állomás-válaszokon): 0/34 — a javító kör egyik mért gyártáson sem indult volna.
- A jelzett lecke („A szavak szerkezete…”) átnézve: TÉVES — 5 különböző gyakorlótípus, 10 többféle formájú ellenőrző kérdés,
  11 ábra (terv: 8); az eltérés oka, hogy az ábra-állomás a 12. fejezet ábráját elhelyezés nélkül adta, így kiesett (technikai).
- Téves jelzésarány: **1/34 = 2,94% < 5% → a szabály szerint `enforce`.** (A jelzések között 1/1 téves; ha a kiesett, de a
  szövegben hivatkozott ábrát valódi hibának vesszük, 0/34.)
- Ismert korlát: az ábra-állomás UTÁN keletkező eltérésre nincs javítókör (R2 a szerzői állomáson fut) → az ilyen lecke piszkozat
  marad (`gateStop`). Pontosítás külön tételben (ábra-hiány leckeszinten vagy ábra-javító kör), nem e PR része.

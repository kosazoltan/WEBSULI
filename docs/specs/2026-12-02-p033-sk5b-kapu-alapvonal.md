# P-033 SK5b — a kapuk alapvonala a kiadott állományon (csak olvasva)

Feladat: `P-033-SK5B` (szülő: P-033). Szülőterv: `docs/specs/2026-11-18-tananyag-gyartas-minoseg-vegrehajtas.md` „SK5 — Mutációs
ellenpróbák őre és a kapuk alapvonala” 2–3. pont. Az SK5a (mutációs őr, PR #777) külön PR; ez a rész attól független (a kapukat
közvetlenül hívja, a mutációs táblákat nem használja).

## Miért (diák-érték)

A gyártási kapuk (`release`, `variety`, `sourceCoverage`, a futáskeret) ma nagyrészt `report` módban futnak: jeleznek, de nem
állítanak meg. Mielőtt bármelyik `enforce`-ra vált (pl. P-028-S3B4, P-030-SK2-ENFORCE), tudni kell, a MA kiadott leckék hány
százalékát buktatná és milyen okkal — a hamis riasztás jó leckét tartana vissza a diáktól, a túl laza kapu rosszat engedne ki.

## Viselkedés (EARS)

- **B1** — THE `scripts/measure/gate-baseline.mts` SHALL az élő adatbázist csak olvasva (`withReadOnlyDb`, pillanatkép,
  ROLLBACK) futtatni: a kiadott leckék (anyagonként a legutóbbi publikált változat) → `release`; a program által kiosztott
  fejezetmintájú futások kiadott leckéi → `variety` (a futás tervének `plannedBlocks`-ával); a leltárral rendelkező térképek
  kiadott leckéi → `sourceCoverage` (a futás tervének `skippedVisuals`-ával); a futások telemetriája → futáskeret-jelzés
  (`budgetAlerts`, a futásonkénti és a napi küszöb a budapesti naptári nap szerint).
- **B2** — A kimenet kapunként: vizsgált darab, átmenő darab és arány, a leggyakoribb öt bukási ok darabszámmal; a `jelzés:`
  sorok külön (nem bukási ok). Azonosító, cím, fejezetcím, idézett minta NEM kerül a kimenetbe (az ok normalizált: idézet, szám,
  tétel-azonosító kivágva).
- **B3** — Fizetős hívás nincs, írás nincs; `--json` gépi kimenet, `--out <fájl>` mentés.
- **B4** — Az eredmény (csak összesített számok) a `docs/handoffs/2026-11-18-tananyag-minoseg-kapuk-alapvonal.md` fájlba kerül.
  Ha egy kapu a kiadott állomány több mint 20%-át buktatná hamis riasztással, az új tétel (kapujavítás új mutációval) — ebben a
  PR-ban NEM módosul kapu.

## Tiszta rész (tesztelhető)

`server/studio/gates/baseline.ts`: `normalizeGateReason`, `summarizeGate(results, top)`, `runBudgetVerdicts(runs, thresholds)`.
Teszt: `tests/gate-baseline.test.ts` — normalizálás (idézet, szám, `v3 (table):` előtag), összesítés (arány, top-5 sorrend,
jelzés külön), futáskeret (a napi jelzés naponként egyszer, a futásonkénti minden túllépő futásnál).

## Nem cél

Kapu-küszöb / mód változtatása; mutációs táblák (SK5a); a `ttsPresence` és `quote` kapu (nem az SK5 hatóköre).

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

## Review #807 (2026-12-10) — a mérés ugyanazt ítéli, mint az éles út; a riport azonosítómentes

Leletek (Codex, Copilot, Vercel; mind helyességi → ebben a PR-ban javítva):
- C1 Nyitóblokk (PRRT_kwDOQlQ6gc6-j34V, -j_1j): az `openingForm` jelenléte nem bizonyítja a nyitómesét — az éles kapu a
  `STUDIO_LESSON_OPENER` kapcsolóból kap 0 vagy 2 blokkot, ez a futással nincs mentve. A mérő 0 ÉS 2 nyitóblokkal is ítél; egyező
  ítélet → az számít; eltérő → „nem dönthető”: kimarad a variety-nevezőből, és a riport külön számolja (`varietyOpenerUndetermined`).
- C2 Release-nevező (-j34c, -j_0e): a release-kapu MINDEN lekért kiadott leckén fut (a `sections` nélküli / nem tömb is — a kapu
  sémaellenőrzése bukásként számolja); a `publishedLessons` az összes sor. A szerkezeti előszűrés csak a variety / sourceCoverage kapunál marad.
- C3 Bankjelölés (-j_08): ha a futás `bankRules` jelölése létezik, a release-kapu megkapja (hiányzó verzióval is — élesben ez szándékos bukás).
- C4 Időzóna (-j_z9): a `created_at` időzóna nélküli UTC-időpont — konverzió nélkül formázva (`Z` utótaggal).
- C5 Normalizálás (B2; -j34k, -j5fJ, -j_2O): a „…” idézet a LEGUTOLSÓ záró jelig (beágyazott pár, záratlan idézet is) kivágva;
  a `tétel (<azonosító>)` és az `érvénytelen kihagyás (<ok>)` zárójeles értéke „(…)”, kivéve a zárt kihagyási oklistát.

Elfogadás: `tests/gate-baseline.test.ts` — beágyazott / záratlan idézet, beágyazott azonosító, bankjelölés verzió nélkül,
nyitóblokk-független ítélet (egyező / eltérő); a C2/C4 a futtató SQL-jében és szűrésében (kód-átnézés + élő futás).

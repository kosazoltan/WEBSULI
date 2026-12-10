# Végrehajtási jegyzet — FOTERV-D3 (forrásfa ≤3 szint, bontással)

Terv: docs/specs/2026-12-02-foterv-d3-fa-3-szint.md

## Lépések

1. Docs (ez a fájl + terv).
2. RED: `tests/source-visual-tree-split.test.ts` — 4 és 5 szintű bemenet, kereszthivatkozás, betöltés.
3. Kód: `shared/source-visuals.ts` (`SOURCE_VISUAL_TREE_DEPTH = 3`, `splitSourceDecisionTree`, bekötés a `sanitizeSourceVisuals`
   és a `visualsOfSourceFiles` útjába, sémaverzió 3); a régi „4 szintig érvényes” teszt és a sémaverzió-teszt igazítása;
   prompt-lenyomatok frissítése.

## Mérések

- RED (`91561475`): `tests/source-visual-tree-split.test.ts` → 0/6 (a korlát 4, nincs bontás, sémaverzió 2).
- Kód után: `source-visual-tree-split` 6/6; a forrásleltár / fedettségi kapu / kapcsoló / kivágás / normalizálás / fa-kártya /
  változatosság tesztfájljai 106/106; `single-run-engine.test.ts` 79/79 (a sémaverzió-teszt 3-ra igazítva).
- `npx tsc --noEmit -p .` 0, `npm run check:test` 0, eslint a változott fájlokra tiszta.
- Prompt-lenyomatok: a `tests/source-visuals-flag.test.ts` rögzített értékei a KI állapotú kérésekre vonatkoznak (a leltár
  szerződése csak BE állapotban kerül a kérésbe) — változatlanul zöldek, frissítés nem kellett.
- Ütközés #810-zel: a #810 `C1: 4 szintű döntési fa` tesztje `sourceVisualSchema.parse`-szal 4 szintű forrástételt épít, ez e PR
  után dob; a később beolvadó PR igazítja (a forrástétel ≤3 szintű, a 4 szintű csak a blokk).

## Eltérés a tervtől

Nincs.

## Review #820 (12-10) — R7–R8 végrehajtás
1. RED: `source/tests/source-visuals.test.ts` — azonosító-ütközés (szülő, másik tétel, betöltő), 5 ágú csomópont.
2. Kód: `source/shared/source-visuals.ts` — `splitSourceDecisionTree(fields, reserved)`, előzetes `nodeSchema`-ellenőrzés.
3. Ellenőrzés: célzott teszt, typecheck, lánc.

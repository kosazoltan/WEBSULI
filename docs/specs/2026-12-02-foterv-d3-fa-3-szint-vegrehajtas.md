# Végrehajtási jegyzet — FOTERV-D3 (forrásfa ≤3 szint, bontással)

Terv: docs/specs/2026-12-02-foterv-d3-fa-3-szint.md

## Lépések

1. Docs (ez a fájl + terv).
2. RED: `tests/source-visual-tree-split.test.ts` — 4 és 5 szintű bemenet, kereszthivatkozás, betöltés.
3. Kód: `shared/source-visuals.ts` (`SOURCE_VISUAL_TREE_DEPTH = 3`, `splitSourceDecisionTree`, bekötés a `sanitizeSourceVisuals`
   és a `visualsOfSourceFiles` útjába, sémaverzió 3); a régi „4 szintig érvényes” teszt és a sémaverzió-teszt igazítása;
   prompt-lenyomatok frissítése.

## Mérések

(kitöltendő a futások után)

## Eltérés a tervtől

Nincs.

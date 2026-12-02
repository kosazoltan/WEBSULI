# J5b-2 — Brain Rot Visszalopás-párbaj — végrehajtás

Terv: docs/specs/2026-12-02-j5b2-brainrot-visszalopas.md

Ág: `feat/jatek-j5b2-visszalopas` (alap: `feat/jatek-j5b1-brainrot-rival`, #802), munkafa `.claude/worktrees/j5b2`.
Feladat-DB: P015-J5B2.

## Lépések
1. docs (ez + terv).
2. RED: `tests/brainrot-stealback.test.ts` — mért bukás.
3. Kód: `rival.ts` konstansok, mag (`duel`, `openDuel`, `applyDuelOutcome`, `cancelDuel`, hash), meghajtó (kérés,
   0,35 lassítás), sim (gombos válasz), lap (gombos mód, feliratok, probe).
4. `STEAL_BACK_RANGE` sim-méréssel (20 seed).
5. Kapuk: célzott tesztek, tsc, check:test, eslint, helyi e2e `brainrot-play` → preflight → lánc a központi sorba.

## Eltérés a tervtől
- „≤ 3 egység”: a mostani koordinátában 1 u = a tábla rövidebb oldala, így 3 u mindig teljesülne; a távolság mért
  konstans (lásd Mérés).

## Mérés
(kitöltve a hangolás után)

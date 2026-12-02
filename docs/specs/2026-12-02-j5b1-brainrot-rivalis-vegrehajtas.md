# J5b-1 — Brain Rot rivális tolvaj — végrehajtás

Terv: docs/specs/2026-12-02-j5b1-brainrot-rivalis.md

Ág: `feat/jatek-j5b1-brainrot-rival`, munkafa `.claude/worktrees/jatek-j5b1`. Feladat-DB: P-015.

## Lépések
1. docs (ez + terv).
2. RED: `tests/brainrot-rival.test.ts` (R1–R6, a még nem létező `rival.ts` / `brainRotWon` / `rival` kapcsoló) + a
   `tests/brainrot-sim.test.ts` rivális-blokkja (R4, R7) — mért bukás: modul-hiány / hiányzó állapot.
3. Kód: `rival.ts`, a mag bekötése (`st.rival`, lépés, `applyOutcome` rossz ág, `won`, `hash`), meghajtó + sim kapcsoló,
   lap (elem, HUD, felirat, eredmény, probe, `brainRotWon`).
4. Konstansok hangolása a sim-méréssel (20 seed; erős / átlagos / gyengébb / kérdés nélküli) — a mért számok ide.
5. Kapuk: célzott tesztek, `npx tsc --noEmit -p .`, `npm run check:test`, eslint, helyi e2e `brainrot-play` (sorosan,
   `nehez.sh`), preflight → lánc a központi sorba.

## Eltérés a tervtől
- A forrásterv a J5b-t egy szeletnek írja; itt négy szelet (indoklás a tervben). A győzelmi szabály a fordulók nélkül:
  „7 lény ÉS több a riválisnál” (a forrásterv „több lény a riválisnál” szabálya a fordulókkal, J5b-4-ben teljes).

## Mérés
(a 4. lépés kitölti)

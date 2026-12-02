# J5b-3 — Brain Rot Arany lény — végrehajtás

Terv: docs/specs/2026-12-02-j5b3-brainrot-arany-leny.md

Ág: `feat/jatek-j5b3-arany-leny` (alap: `feat/jatek-j5b2-visszalopas` → #802), munkafa `.claude/worktrees/j5b3`.
Feladat-DB: P015-J5B3.

## Lépések
1. docs. 2. RED `tests/brainrot-golden.test.ts`. 3. Kód: mag (`golden`, ritmus, ×3, `questionBandFor`), sim, lap.
4. Sim-mérés (a J5b-1/2 küszöbök). 5. Kapuk → preflight → lánc a központi sorba.

## Eltérés a tervtől
- „érték ×3” = pont ×3; a darabszám (győzelem) 1 — indoklás a tervben (R2).
- A „provider `fresh({ band })`” helyett a lap saját tétel-választója kapja a megemelt sávot (a lap `fresh`-e eddig is a
  saját adaptív sávját használta, nem a director `band`-jét).

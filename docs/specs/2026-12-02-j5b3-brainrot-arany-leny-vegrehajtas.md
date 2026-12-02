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

## Mérés (2026-12-02, sim 20 seed, rivális + Arany lény, 400 s keret)

| játékos | győzelem | Arany lény / menet | megemelt sávú kérdéses menet | párbajos menet |
|---|---|---|---|---|
| erős | 20/20 | 3 (mind) | 18/20 | 7 |
| átlagos | 18/20 | 3 (mind) | 14/20 | 5 |
| gyengébb | 3/20 | 3 (mind) | 13/20 | 9 |
| 3–4. évf. | 18/20 | 3 (mind) | 13/20 | 2 |

A kérdés alatti lassítás miatt a 90 s menetben a világidő ~70 s — így menetenként 3 Arany lény (20, 40, 60 s). A J5b-1
küszöbök (erős ≥ 17, átlagos ≥ 10, gyengébb ≥ 3 és nem mind, 3–4. évf. ≥ 12) és a J5b-2 párbaj-küszöbök teljesülnek.
A J5a arany lenyomat változatlan (a `hash()` csak Arany lénynél bővül).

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

## Mérés (2026-12-02, sim 20 seed, rivális bekapcsolva, 400 s keret)
Oszlopok: győzelem / párbajos menetek / párbajok / visszaszerzett lények.

| `STEAL_BACK_RANGE` | erős | átlagos | gyengébb | 3–4. évf. |
|---|---|---|---|---|
| 0 (nincs párbaj) | 20 / 0 / 0 / 0 | 18 / 0 / 0 / 0 | 4 / 0 / 0 / 0 | 14 / 0 / 0 / 0 |
| 0,3 | 20 / 4 / 5 / 5 | 18 / 1 / 1 / 0 | 4 / 2 / 2 / 0 | 14 / 3 / 3 / 2 |
| **0,5 (választott)** | 20 / 6 / 8 / 8 | 18 / 4 / 5 / 3 | 4 / 7 / 7 / 2 | 14 / 4 / 4 / 3 |
| 0,7 | 20 / 9 / 13 / 13 | 18 / 4 / 5 / 3 | 4 / 11 / 12 / 4 | 14 / 4 / 4 / 3 |

Következtetés: a rivális szabad lopásai többnyire akkor történnek, amikor a vadász lényt visz / kérdésen van (akkor nincs
párbaj), ezért 0,3-nál alig fordul elő (átlagos: 1/20 menet). 0,5 u (álló telefonon ~180 px) a „közelben” még vizuálisan
értelmezhető, és minden játékostípusnál előfordul; 0,7 fölött az átlagosnál nem nő. A J5b-1 győzelmi küszöbei (erős ≥ 17,
átlagos ≥ 10, gyengébb ≥ 3 és nem mind, 3–4. évf. ≥ 12) változatlanul teljesülnek. A sim-teszt küszöbe: erős ≥ 4/20 párbajos
menet és ≥ 2 visszaszerzés, átlagos ≥ 2/20 és ≥ 1.

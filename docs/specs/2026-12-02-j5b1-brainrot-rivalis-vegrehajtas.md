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

## Mérés (sim, 20 seed, `createSimGame({ rival })`, 2026-12-02)
| Konstansok | erős | átlagos | gyengébb | 3–4. évf. | rivális zsákmány (átlagos, medián) |
|---|---|---|---|---|---|
| rivális nélkül (J5a) | 20/20 | 20/20 | 11/20 | 20/20 | – |
| `RIVAL_SPEED` 0,3, vivés 4,5 s | 20/20 | 4/20 | 0/20 | 2/20 | 17 (14–20) — túl erős |
| 0,2, vivés 14 s | 20/20 | 17/20 | 1/20 | 16/20 | 10 — a gyengébb K2 (≥ 3/20) bukik |
| **0,2, vivés 18 s (választott)** | **20/20** | **18/20** | **4/20** | **14/20** | **9 (5–14)** |

A választott hangolással a rivális minden menetben lop, a gyengébb játékos ellen a menetek többségében nyer, a K2 (gyengébb
≥ 3/20, 3–4. évf. ≥ 12/20) a rivális mellett is teljesül; a tesztek ezt rögzítik (`tests/brainrot-sim.test.ts` J5b-1 blokk).

## Ellenőrzés
- `node --import tsx --test tests/brainrot-{rival,sim,core,pacing,physics,tuning}.test.ts` → 98 pass, 0 fail.
- `npx tsc --noEmit -p .` → 0; `npm run check:test` → 0; eslint a változott fájlokra → tiszta.
- Helyi e2e `brainrot-play` (`nehez.sh`, `--workers=1`) → 22 passed (benne az új J5b-1 eset).

## A rivális ismételt mérése a 15 másodperces kérdésekkel (2026-12-17, #806)

A fenti 18 másodperces beállítás a párbaj nélküli változatra vonatkozik. A párbajjal és a hosszabb olvasási idővel a gyengébb játékos 20 menetből kettőt nyert. A rivális a 79 szabad lopásból 67 alkalommal akkor ért célba, amikor a játékos már lényt vitt.

A 22,5 másodperces vivési idővel és a szabad kéz megvárásával a gyengébb játékos 7/20, majd további 14/80 menetet nyert. Az átlagos játékos 12/20, majd 47/80 menetben párbajozott. A módosított rivális és a párbaj közös ellenőrzésén 115 egységteszt sikerült. A négy játékostípus adatait és a próbák sorrendjét a [párbaj mérési naplója](2026-12-02-j5b2-brainrot-visszalopas-vegrehajtas.md) tartalmazza.

# J5b-3 — Brain Rot: Arany lény (P-015 harmadik szelete)

Forrás: `docs/specs/2026-11-16-jatekok-jatekelmeny-vegrehajtas.md` „J5b” 4. pont; szeletelés:
`docs/specs/2026-12-02-j5b1-brainrot-rivalis.md` (J5b-3 sor). Feladat-DB: P015-J5B3. Függ: J5b-1 (#802) és J5b-2 (ág
`feat/jatek-j5b2-visszalopas`) — ez az ág a J5b-2-re épül (ugyanazok a mag-sorok; egymás melletti ágak ütköznének).

## Követelmények
- R1 J5b-módban (a `rival` kapcsolóval együtt) a világidő minden `GOLDEN_EVERY_MS` (20 s) határán egy Arany lény születik
  (`golden: true`, `golden` esemény), ha nincs már élő Arany lény; ha a pool tele, a következő lépésben újra próbál.
  Rivális nélkül (J5a-mód) nincs Arany lény — a J5a-tesztek változatlanok.
- R2 Érték ×3: a ketrecben megtartott / visszalopott Arany lény pontja `xp × GOLDEN_VALUE (3) × kombó-szorzó`, a kérdés
  nélküli megtartásé `xp × 3`. A győzelembe (lény-darabszám) egynek számít (értelmezés: „érték” = pont; a darabszám a
  rivális-győzelem mércéje, a J5b-4 fordulói erre épülnek).
- R3 Nehezebb kérdés: az Arany lényhez kért kérdés a sávból `band + GOLDEN_BAND_BOOST (0,2)` (≤ 1) szerint választ —
  `questionBandFor(state, band)`; a lap a tétel-választóba (`pickGradeQuiz`, szóbank) ezt adja, a sim rögzíti.
- R4 A rivális az Arany lényt is lophatja (darabszámra 1).
- R5 Determinizmus: az Arany lény a világ RNG-jéből, a `hash()` tartalmazza a `golden` jelzőt.
- R6 Lap: az Arany lény arany keretes (`data-golden="true"`, `br-golden` osztály, „×3” felirat), születéskor „Arany lény!”
  felirat; probe: `goldenAlive`, `goldenSpawned`.

## Elfogadás
- [ ] `tests/brainrot-golden.test.ts`: R1 (20 s ritmus, egyszerre egy, J5a-módban nincs), R2 (×3 pont, darab 1), R3
  (sáv + 0,2, plafon 1), R5.
- [ ] `tests/brainrot-sim.test.ts`: rivális mellett menetenként ≥ 3 Arany lény születik; a J5b-1/J5b-2 küszöbök zöldek.
- [ ] Helyi e2e `brainrot-play`: az Arany lény megjelenik (`data-golden`).

## Nem cél
Fordulók / Tolvajkirály (J5b-4).

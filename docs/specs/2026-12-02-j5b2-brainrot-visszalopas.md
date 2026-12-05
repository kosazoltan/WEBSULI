# J5b-2 — Brain Rot: Visszalopás-párbaj (P-015 második szelete)

Forrás: `docs/specs/2026-11-16-jatekok-jatekelmeny-vegrehajtas.md` „J5b” 3. pont; szeletelés:
`docs/specs/2026-12-02-j5b1-brainrot-rivalis.md` (J5b-2 sor). Feladat-DB: P015-J5B2. Függ: J5b-1 (#802, még nem a mainen —
ez az ág a #802 ágáról indul).

## Követelmények
- R1 Kiváltás: ha a rivális egy SZABAD lényt lop el (`stepRival` találat), és a vadász ekkor a rivális közelében van
  (`dist(vadász, rivális) ≤ STEAL_BACK_RANGE`), nem visz lényt, nincs folyamatban másik párbaj, és a menet kérdéses (nem
  `directCatch`), a mag párbajt nyit: `st.duel = { creatureId, kind, questionId: -1 }`, `duel` esemény. A lopás ettől még
  megtörténik (`rival.caught + 1`, `rivalSteal`).
- R2 A meghajtó a függő párbajhoz kérdést kér (`request("trigger")`, a vitt lény szabálya szerint: megoldás-kijelzés alatt
  várakozik; ha a director `CARRY_RESOLVE_MS`-ig nem ad kérdést, a párbaj elmarad — `cancelDuel`).
- R3 Megjelenéskor a párbaj-kérdés NEM nyit ketrecet (`core.openDuel(id)`); a lap gombos módban (`InlineQuestion
  mode="buttons"`) mutatja, a sim a gombra bök (`ui.pick`).
- R4 Nyitott párbaj alatt a világ `STEAL_BACK_SLOW_MO = 0.35` szorzóval fut (a director közös `slowMo`-ja 0,6 marad).
- R5 Kimenet (`applyDuelOutcome`): jó → a lény a játékosé (`caught + 1`, `rival.caught − 1`, kombó + pont, `stealBack`
  esemény); rossz / lejárat → a riválisnál marad (`duelLost` esemény, további büntetés nincs); megszakítva → a riválisnál
  marad. Lezárt menetben nem ír.
- R6 Párbaj alatt (függő vagy nyitott) a vadász nem kap el új lényt (egy kérdés egyszerre).
- R7 Determinizmus: a `hash()` tartalmazza a párbaj állapotát; arany visszajátszás változatlanul egyező.
- R8 Lap: `onShow` / `onOutcome` a párbajt a ketrec-kérdéstől elválasztja; `mode` = `"buttons"` párbaj alatt; felirat
  „Visszalopás!” (nyitáskor) / „Visszaloptad!” (jó). Probe: `duel` (`null` | `"pending"` | `"open"`), `stealBacks`.

## Konstansok (mérve, végrehajtási jegyzet)
`STEAL_BACK_RANGE` — a forrásterv „≤ 3 egység”-e a mostani egységben (u = a tábla rövidebb oldala) az egész tábla lenne;
a sim-mérés alapján 0,3 u (lásd végrehajtási jegyzet).

## Elfogadás
- [ ] `tests/brainrot-stealback.test.ts`: R1 (közel / távol / vitt lény / kérdés nélkül), R3 (nincs ketrec), R4 (0,35),
  R5 (jó / rossz / megszakítva), R6, R7.
- [ ] `tests/brainrot-sim.test.ts`: rivális mellett a párbaj előfordul (20 seed, átlagos játékos ≥ 1 párbaj a menetek
  többségében), a J5b-1 győzelmi küszöbök változatlanul teljesülnek.
- [ ] Helyi e2e `brainrot-play` zöld.

## Nem cél
Arany lény (J5b-3), fordulók / Tolvajkirály (J5b-4).

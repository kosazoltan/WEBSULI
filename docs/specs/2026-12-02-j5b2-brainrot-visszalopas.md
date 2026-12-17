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
a végleges mérés alapján 0,4 u (lásd R12 és a végrehajtási jegyzet).

## Elfogadás
- [x] `tests/brainrot-stealback.test.ts`: R1 (közel / távol / vitt lény / kérdés nélkül), R3 (nincs ketrec), R4 (0,35),
  R5 (jó / rossz / megszakítva), R6, R7.
- [x] `tests/brainrot-sim.test.ts`: rivális mellett a párbaj előfordul (20 seed, átlagos játékos ≥ 1 párbaj a menetek
  többségében), a J5b-1 győzelmi küszöbök változatlanul teljesülnek.
- [ ] Helyi e2e `brainrot-play` zöld.

## Nem cél
Arany lény (J5b-3), fordulók / Tolvajkirály (J5b-4).

## Egyesítés a kézbeállítással és a válaszidővel (2026-12-16)

- R9. A gombos párbajban a szünet nem fogyasztja az időt. A játékos az előjelzés után legalább 15 másodpercig válaszolhat, és a hosszabb olvasási idő is megmarad. A joystick a választott kéz oldalán marad.
- R10. Ha a teljes kérdés a kuponba már nem fér bele, a lopás megmarad, a párbaj elmarad, a vadász újra szabad. Ez nem szakíthatja meg az előző válasz kijelzését. Új menetben az előző párbaj azonosítója nem válthatja gombosra a ketrec visszajelzését.
- A #806 négy észrevételét a szorzó maximuma, a párbaj válaszáért járó kuponbónusz és a megoldás alatt látható gombok kezelik. A közös időzítés és a többi játék változatlan.

## R11. A rivális újabb vadászata (2026-12-17)

A vadász nem kérhet visszalopási párbajt, ha már lényt visz. A rivális által elvitt szabad lények többsége ebbe az időszakba esik. A rivális a hibás ketrecből elszökött lényt is megkapja. A kétféle zsákmány együtt a gyengébb játékosnak kevés lehetőséget hagy a felzárkózásra.

A rivális szabad lopás után a 90 másodperces alapmenet negyedéig, 22,5 másodpercnyi világidőn át vigye a lényt. A tempója, a párbaj hatótávja, a hét lény és a rivális megelőzésének követelménye változatlan. Az időzítés, a kupon és a kézbeállítás változatlan. A négy játékostípus meglévő győzelmi küszöbeit és a megnyert párbajokat ugyanazokon a magokon, majd további 80 magon is ellenőrizzük.

A 22,5 másodperces beállítás első próbáján az első 20 magon az erős játékos 20, az átlagos 19, a gyengébb 4, a negyedikes 20 menetet nyert. Ugyanebben a sorrendben 8, 3, 1 és 4 párbajt nyertek. A gyengébb játékos 100 magon 5 helyett 17 menetet nyert. Az átlagos játékos az első 20 menetből 5-ben párbajozott. A teszt küszöbe teljesült, a többségi cél ekkor még nyitott maradt.

## R12. Párbaj a menetek többségében (2026-12-17)

A rivális tovább követi a legközelebbi szabad lényt, és a vivési ideje is telik. Amíg a vadász lényt visz vagy párbajozik, a rivális vár az újabb szabad lopással. Amikor a vadász felszabadul, csak az akkor elérhető szabad lényt lophatja el. A lopás pillanatában mért távolság legfeljebb 0,4 u lehet a párbajhoz, egy 360 képpont széles álló telefonon ez 144 képpont. A rossz ketrecből elszökött lény továbbra is a riválisé. A teszt az átlagos játékos legalább 11/20 menetében kérjen párbajt.

A végleges mérésben az átlagos játékos 12/20, majd további 47/80 menetben párbajozott, így mindkét mintában elérte a többséget. A gyengébb játékos 7/20, majd 14/80 menetet nyert. Mind a 115 BrainRot-egységteszt sikerült.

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

## Helyi egyesítés (2026-12-16)

1. A #905 és #906 változásaival együtt ellenőrizzük a jobbkezes vezérlést, a végleges kérdésidőt és a #806 javításait.
2. A valódi kérdésvezérlővel próbáljuk ki a gombos párbajt a kupon határán és szünettel. A 17 másodperces kupon már kevés, a 18 másodpercesbe a rövid kérdés belefér.
3. A meghajtó különböztesse meg az előző megoldás kijelzését a kupon miatti elutasítástól. A lap új menetében töröljük az előző párbaj azonosítóját. Célzott egységteszt és a főághoz viszonyított eltérések ellenőrzése után a teljes helyi kapu a központi folyamatban következik.

## A rivális újabb vadászatának mérése (2026-12-17)

1. A 15 másodperces minimumot tartó ágon a gyengébb játékos 20 menetből kettőt nyert. Tizenkétszer elérte a hét lényt, és egyetlen kérdése sem járt le. A rivális 160 lényt kapott a rossz válaszokból. További 79 szabad lopásából 67 a lényt vivő vadász mellett történt, amikor a visszalopás nem elérhető.
2. A vivési szünetet a szimulációban a szabad lopás után változtattuk. A 20 másodperces próbában a gyengébb játékos 2/20 menetet nyert. A 22,5 másodperc, az alapmenet negyede 4/20 győzelmet hozott. A választott értéket a játékban is beállítjuk.
3. A tényleges játékbeállítással megismételjük a négy játékos mérését és az összes brainrot egységtesztet. Az azonosító brain-rot-steal, a menet felső időkorlátja 400 másodperc. A runSimSeeds első húsz magja az elfogadási minta. A következő nyolcvan magot külön közöljük. Az évfolyam 7, a fiatal játékosnál 4.

Az R11 első, még várakozás nélküli próbájában a párbajoknál a nyert és az összes párbaj száma szerepel.

| Játékos | Győzelem 18 mp mellett | Győzelem 22,5 mp mellett | Párbajos menet 22,5 mp mellett | Párbajok 22,5 mp mellett | Győzelem további 80 magon, 18 mp | Győzelem további 80 magon, 22,5 mp | Párbajok további 80 magon, 22,5 mp |
|---|---|---|---|---|---|---|---|
| Erős | 20/20 | 20/20 | 8/20 | 8/8 | 80/80 | 80/80 | 20/21 |
| Átlagos | 19/20 | 19/20 | 5/20 | 3/5 | 72/80 | 78/80 | 15/26 |
| Gyengébb | 2/20 | 4/20 | 7/20 | 1/7 | 3/80 | 13/80 | 10/16 |
| Negyedikes | 15/20 | 20/20 | 5/20 | 4/6 | 70/80 | 75/80 | 10/15 |

A gyengébb játékos első 20 menetében 79-ről 60-ra csökkent a rivális szabad lopásainak száma. Így a vadász menetenként átlagosan közel egy lénnyel kevesebb hátrányt kapott ebből a forrásból. Az átlagos játékos 5/20 párbajos menete eléri a tesztben rögzített 2/20 küszöböt, de a terv eredeti többségi célja ekkor még nyitott maradt.

A source könyvtárban a node --import tsx --test --test-concurrency=1 --test-reporter=spec tests/brainrot*.test.ts parancsot a nyolc fájlnévvel futtatva mind a 114 teszt sikerült. A tesztek és a küszöbök változatlanok.

## A többségi cél ellenőrzése (2026-12-17)

A rivális mozgása folytatódjon a ketrec és a párbaj alatt. A szabad lopással várja meg a foglaltság végét. Ellenőrizzük, hogy a ketrec kérdése érintetlen marad, és a lopás csak a későbbi helyzetből indulhat. A 22,5 másodperces vivéssel az átlagos játékosnak 0,35 u mellett 8/20 és 37/80, 0,4 u mellett 12/20 és 47/80, 0,5 u mellett 17/20 és 63/80 menetében volt párbaja az előzetes próbában. A legkisebb kipróbált, mindkét mintában többséget adó távolságot választottuk.

A végleges 0,4 u hatótáv és 22,5 másodperces vivés mellett, az R11-ben leírt azonos magokon a párbaj oszlopok a nyert és az összes párbajt mutatják.

| Játékos | Győzelem | Párbajos menet | Párbaj | Győzelem további 80 magon | Párbajos menet további 80 magon | Párbaj további 80 magon |
|---|---|---|---|---|---|---|
| Erős | 20/20 | 13/20 | 18/19 | 80/80 | 49/80 | 64/71 |
| Átlagos | 20/20 | 12/20 | 16/22 | 76/80 | 47/80 | 45/66 |
| Gyengébb | 7/20 | 9/20 | 6/13 | 14/80 | 49/80 | 38/67 |
| Negyedikes | 19/20 | 12/20 | 13/19 | 76/80 | 49/80 | 60/79 |

Az átlagos játékos 59/100 menetben párbajozott, és 88 párbajból 61-et nyert. A gyengébb játékos 21/100 menetet nyert. A rivális a 400 menetben egyszer sem lopott szabad lényt, amíg a vadász lényt vitt. A szimulációs teszt az átlagos játékostól immár legalább 11/20 párbajos menetet vár. A célzott teszt védi a ketrec kérdését, és azt is ellenőrzi, hogy párbaj után a közben eltávolodott lényt a riválisnak újra utol kell érnie. Az R11 parancsával a nyolc fájl mind a 115 tesztje sikerült. Teljes kapu és E2E ebben a mérésben nem futott.

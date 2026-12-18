# J5b-1 — Brain Rot: rivális tolvaj (P-015 első szelete)

Forrás: `docs/specs/2026-11-16-jatekok-jatekelmeny-vegrehajtas.md` „J5b — rivális tolvaj, Visszalopás-párbaj, Arany lény,
fordulók, Tolvajkirály” (1834. sortól), 2. pont. Feladat-DB: P-015.

## Miért szelet
A J5b öt önálló mechanikát kér (rivális, Visszalopás-párbaj, Arany lény, három forduló + fejlesztés-kártyák, Tolvajkirály).
Egy PR-ban ez a mag (`core.ts` 1179 sor), a lap (1801 sor) és a szimulációs elfogadás egyszerre változna — a skill 3. szabálya
szerint szeletelünk. Ez az első szelet a többi alapja: a rivális entitás nélkül egyik további mechanika sem építhető.

| Szelet | Tartalom | Állapot |
|---|---|---|
| J5b-1 (ez) | rivális tolvaj: mozgás, lopás, a rossz ketrecből szökött lény a riválisé, győzelem = 7 lény ÉS több a riválisnál | ez a PR |
| J5b-2 | Visszalopás-párbaj (`request("trigger")`, `slowMo: 0.35`, gombos mód) | feladat-DB: P015-J5B2 |
| J5b-3 | Arany lény (20 mp-enként, `band + 0,2`, ×3 érték) | feladat-DB: P015-J5B3 |
| J5b-4 | fordulók 90/60/60 + fejlesztés-kártyák + Tolvajkirály + döntetlen-hosszabbítás, J9 2–5 perc | feladat-DB: P015-J5B4 |

## Követelmények (J5b-1)
- R1 `client/src/lib/brainRot/rival.ts` (tiszta modul, DOM nélkül): a rivális a legközelebbi SZABAD lény felé megy egyenes
  vonalban, az aréna szélén csúszik (a pozíció az arénába szorítva); tempója a nehézség-sáv (`band` 0..1) szerint ±20%
  (`RIVAL_SPEED · (0,8 + 0,4·band)`), mindig a vadász alapsebessége alatt.
- R2 Lopás: ha a rivális egy szabad lényt elér (`RIVAL_REACH + lény sugara`), a lény az övé (eltűnik, `rival.caught + 1`,
  `rivalSteal` esemény); utána `RIVAL_CARRY_MS`-ig viszi (nem vadászik) — így a lopási tempó felülről korlátos.
- R3 A rossz ketrecből / lejárt kérdésből szökött lény a riválisé (`rival.caught + 1`, `rivalSteal` esemény a `lost` után).
  Az élettartam miatt elszökött (`missed`) lény NEM a riválisé.
- R4 Győzelem rivális mellett: `caught ≥ CLEAR_CATCHES` ÉS `caught > rival.caught` (`brainRotWon`). Rivális nélkül a régi
  szabály (`caught ≥ CLEAR_CATCHES`) változatlan.
- R5 A rivális a menet első `RIVAL_START_MS` (5 s, a tanító szakasz) után lép be.
- R6 Determinizmus: a rivális véletlen nélkül mozog; a `hash()` tartalmazza a rivális helyét és zsákmányát (arany visszajátszás).
- R7 Kapcsoló: `createBrainRotCore({ rival })` / `createBrainRotDriver({ rival })` / `createSimGame({ rival })`, alap: ki — a
  meglévő J5a-sim- és mag-tesztek változatlanok; a lap BEKAPCSOLVA indítja.
- R8 Lap: a rivális látható (`data-testid="br-rival"`, 🦹, a rAF írja a helyét), a HUD-on „Rivális” számláló
  (`br-rival-count`), lopáskor „A rivális elvitte!” felirat; az eredményképernyőn a rivális zsákmánya és — ha a rivális
  miatt nincs győzelem — „A rivális több lényt szerzett!” üzenet; a pályanyitás / napi jutalom a `brainRotWon`-t használja.
  Teszt-API probe: `rivalCaught`, `rivalXY`.

## Elfogadás (J5b-1)
- [ ] `tests/brainrot-rival.test.ts`: célválasztás, tempó-sáv, falcsúszás, lopás + vivési szünet, R3, R4, R5, determinizmus.
- [ ] `tests/brainrot-sim.test.ts` rivális-blokk (20 seed): az erős játékos ≥ 17/20, az átlagos ≥ 50% győzelem rivális
  mellett; a rivális minden menetben lop (≥ 1); kérdés nélküli módban rivális mellett is van vereség; arany visszajátszás.
- [ ] A meglévő J5a-sim / mag / lejátszás-tesztek zöldek (rivális nélkül változatlanok).
- [ ] Lap: `br-rival` látható, `rivalCaught` a probe-ban (helyi e2e `brainrot-play` célzott futás).

## Nem cél
Visszalopás, Arany lény, fordulók, Tolvajkirály (J5b-2..4). A rivális ketrecei / bázisa nincs (a lény eltűnik).

## A rivális a visszalopás bevezetése után (2026-12-17, #806)

A szabad lény követése és az elvétele két külön lépés. Ha a vadász lényt visz vagy éppen párbajozik, a rivális követheti a célt, de várnia kell az elvétellel. Amint a játékos felszabadul, az akkor elérhető lény és az aktuális távolság számít. A rossz ketrecből elszökött lény továbbra is a rivális zsákmánya. Szabad lopás után a rivális 22,5 másodpercnyi világidőn át viszi a lényt. A visszaszerzés és a 0,4 egységes távolság feltételeit a [párbaj terve](2026-12-02-j5b2-brainrot-visszalopas.md) rögzíti.

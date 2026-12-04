# Párbaj 3–4 fős szoba: kilépés a visszavágó alatt ne ragassza be a maradókat (M-1, kanban #73, P-018) — 2026-12-01

Terv-forrás: `docs/specs/2026-11-19-websuli-potlasok-terv.md` M-1 (#73): „WHEN egy játékos kilép a visszavágó alatt THEN a maradók
szobája új visszavágót indíthat, vagy érthető üzenettel zárul.” Az `MP_MODE` admin-pilot ELŐTT kötelező, ha
`MP_ROOM_MAX_PLAYERS > 2` (a kanban-kártya megjegyzése).

## Mért hiba (`source/shared/duel/room-machine.ts`, friss main)
- `removePlayer` (558. sor): visszavágó közben BÁRMELY fél kilépése / kirúgása `rematch.status = "left"`-re zár, a létszámtól
  függetlenül. 3–4 fős szobában a maradó 2–3 játékos ezután nem indíthat: a `rematch` esemény `NOT_ENOUGH_PLAYERS`-t ad (855.),
  a `ready` hatástalan (a `left` állapotban no-op), új belépő nem jöhet (`matchNo > 0` → `ROOM_STARTED`) — a szoba beragad.

## EARS
- WHEN 3–4 fős szobában a visszavágó-kérés alatt egy NEM kérő játékos kilép (vagy kirúgják), és legalább 2 játékos marad THEN a
  kérés él tovább; ha a maradók már mind elfogadták, a visszavágó azonnal indul.
- WHEN a KÉRŐ lép ki, és legalább 2 játékos marad THEN a kérés „lejárt” (`expired`) lesz: bárki újra kérhet (érthető, meglévő
  szöveg: „… most nem válaszolt — ha kéred, nyomd meg újra a Visszavágót!”).
- WHEN a kilépés után 2-nél kevesebb játékos marad THEN a régi viselkedés: `left` („… kilépett — a visszavágó most elmarad.”).
- 2 fős szobában (alapértelmezés, `MP_ROOM_MAX_PLAYERS=2`) a viselkedés változatlan.

## Megoldás
- `removePlayer`: a `left` csak a maradó (nem kilépett) létszám < `RT_MIN_PLAYERS` esetén; a kérő kilépésénél `expired`; a
  lobby-ági eltávolítás után `startRematchIfAccepted`.

## Ellenőrzés
- `tests/rt-room-rematch-34.test.ts` (a reduktoron, valódi kérdés-szolgáltatóval) + a meglévő `rt-room-machine.test.ts` táblája.

# JATEK-VEZERLO-OLDALCSERE — jobbkezesnek a joystick JOBBRA, a tűz- és minden egyéb gomb BALRA

Feladat: JATEK-VEZERLO-OLDALCSERE (tulajdonos #380, 2026-12-11: „Cseréld meg a jobb és a baloldal vezérlőit, joystickot és
egyebeket” — a feltétel, „a befejezett futás után”, teljesült).

## Gyökérok

A JK-spec (`2026-11-26-jatek-kezesseg.md`, `client/src/game-engine/handedness.ts`) a jobbkezes alapot „joystick balra, akció- /
segédgombok jobbra” elrendezésként valósította meg. Ez ellentétes a K-045 / P-006 tulajdonosi követelménnyel: a joystick a jobb
kézé, a tűzgomb a bal kézé. A K-045 / P-006 tévesen „kész”.

## Szabály

- R1 Jobbkezes (alap): a joystick / tárcsa a képernyő JOBB oldalán, a tűz-, ugrás-, bomba-, lerak/bányász és minden más
  akciógomb a BAL oldalon. Balkezes: tükrözve (joystick bal, gombok jobb). Mind az öt joystickos játékban: Galaktikus Aszteroida,
  Kockavadász, Cunami-futás, Brainrot-lopás, Tornádóvadász.
- R2 A tárolt preferencia (`websuli.game.hand`, Tornádó `settings.leftHanded`) jelentése változatlan (a játékos keze) — nincs
  migráció; csak az elrendezés fordul.
- R3 Kockavadász két hüvelykujjas vezérlés: a körbenézés a joystickkal ELLENTÉTES oldalon indulhat (`isLookZone`): jobbkezesnél a
  JOBB 40% a joystické, körbenézés a bal 60%-on; balkezesnél tükrözve.
- R4 A szünet-, kérdés- és egyéb segédelemek nem fedhetik a joystickot / gombokat egyik kézbeállításnál sem (a meglévő
  átfedés-ellenőrzések mindkét kézre zöldek).

## Elfogadás

- A1 `tests/game-handedness.test.ts`: `isLookZone` az R3 szerint.
- A2 `tests/game-handedness.spec.ts` (E2E, telefon): mind az öt játékban jobbkezesnél a joystick a jobb, balkezesnél a bal
  oldalon; a gombok az ellenkező oldalon; nincs átfedés.
- A3 K-045 / P-006 tétel-állapot javítva (feladat-DB esemény).

## Kiegészítés 2026-12-15
Az aktív játék szünete és a kérdés fejlécének kezelőgombjai a joystickkal szemben legyenek. A súgó az aktuális beállítást mutassa. A választás újratöltés és játékváltás után is maradjon meg. A válaszok és a pályacélok helyét továbbra is a játékszabály határozza meg.

# G-15a CPU — Aszteroida: hosszú feladatok 4× CPU-lassításon (P021-G15A-CPU, kanban #85 K.4/8)

Dátum: 2026-12-02. Szülő: P-021 (`docs/specs/2026-11-19-websuli-potlasok-terv.md` G-15a); a J6a végrehajtási jegyzet
NOT DONE pontja (K.4/8: 4×-es CPU-lassításon 6–16 db 50–125 ms-os hosszú feladat 40 mp alatt).

## Mért gyökérok (előtte, origin/main build, `measure-game-frames.mjs --game space-asteroid-quiz --cpu 4`)
1. Az indítás utáni ELSŐ képkocka 443–575 ms-os hosszú feladat (minden futásban), utána ~0,6 s-nál még egy 155–194 ms-os:
   a menüben a jelenet nem rajzol, ezért minden program és az utófeldolgozás első valódi rajzolása az indítógomb után történik.
2. A shader-előmelegítés (`compileAsync`) takarítása `dispose()`-olta az előmelegítő anyagokat — a three.js az utolsó
   felhasználó anyag felszabadításakor a programot is törli, így az előmelegítés hatása elveszett.
3. A fordítás önmagában nem elég: a WebGL-meghajtó (ANGLE / D3D11) a végleges shader-változatot az első RAJZHÍVÁSKOR készíti
   (mérve: a ~10,6 s-os, minden futásban jelentkező ~200 ms-os képkocka a fordított, de még nem rajzolt elemeké).
4. A rejtett elemeket (válasz-kristályok) a `compile` nem fordítja (csak a láthatókat).

## Cél / EARS
- WHEN a játékos az indítógombot megnyomja THEN az első játék-képkocka nem fordít és nem készít shader-változatot (a munka a
  menü olvasási idejében, tétlen időben megtörtént).
- WHEN a jelenet felépült THEN az előmelegítő csoport anyagai élnek (nem `dispose`), a csoport egyszer valódi rajzolással
  (teljes utófeldolgozás, elhanyagolható méretben) rajzolódik, majd rejtett; a vászon azonnal törlődik.
- WHEN a menü megjelenik THEN az indítógomb megjelenése nem késik (az előmelegítő rajzolás 1,5 s-mal a fordítás után fut).

## Nem cél
- A sziklák / lövedékek poolja (P021-G15A-POOL, külön PR). A közös kérdés-sáv első rajzának költsége (P016-G6 #86).
- A 4×-es lassítás alatti állandósult képkocka-költség (bloom + ~63 rajzhívás) csökkentése — mért maradék, lásd végrehajtás.

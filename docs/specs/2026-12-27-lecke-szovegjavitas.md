# Jóváhagyott szövegjavítás strukturált leckéken

**Cél:** az öt ingyenes lecke átnézett és a tulajdonos által 2026-12-27-én jóváhagyott szövegjavításai modellhívás nélkül, pontosan a jóváhagyott formában kerüljenek be. Az éles futtatás az összevonás után, külön lépésben történik.

## Döntések
- A javításlista leckénként tartalmazza a helyet, a mostani és az új szöveget, valamint a törlendő kvízkérdéseket: `source/scripts/content-fix/fixes/ingyenes-leckek-2026-12-27.json`.
- A kvíz, a feladatok és a módszerek elemei azonosító szerint keresendők, nem sorszám szerint.
- Ha a tárolt lecke bármelyik helyen eltér a lista „mostani” szövegétől, az adott leckén semmi nem íródik. Minden lecke ellenőrzése lefut az első írás előtt.
- Az írás a meglévő javítási úton megy (`applyStructuredImprovement`): ugyanazok a kapuk, teljes mentés, verziólépés, játékkérdések frissítése egy tranzakcióban. Leckénként külön tranzakció.
- A fejezetek kisfilmje a fejezet szövegéhez kötött: a módosult 14 fejezeté magától eltűnne. A filmek szövegét egyenként összevetettük az újjal: 9 továbbra is
  igaz, ezeket a lista `keepClips` mezője tartja meg. 5 film a régi, hibás állítást mondja (kivonás 3., óra 7., bolygók 2., 5. és 8. fejezet), ezek eltűnnek.
- Visszaállítás: admin felület, Mentések.
- Csak meglévő admin azonosítójával futtatható.

## Korlátok
- A tudástérkép fogalom-meghatározásai nem változnak: egy későbbi újragyártás visszahozhatja a régi állításokat.
- Az 5 eltűnő film nem készül el magától, újragyártása fizetős futás.
- Mentésből visszaállított leckénél a 9 megtartott film tűnik el, amíg a javítás újra le nem fut.

## Elfogadás
- X1: csak a felsorolt helyek változnak; másodszori futásnál nincs teendő.
- X2: eltérő szöveg, eltérő kérdés, nem létező hely, félig javított vagy a javítás után hibás lecke → hiba, írás nélkül.
- X3: a lista öt külön leckét javít, minden tétele valódi változás.
- X4 (adatbázis): az ellenőrzés nem ír; az írás ment, verziót léptet és a címet is átírja; a mentés visszaállítható.
- X5 (adatbázis): a megtartott fejezet kész filmje él tovább, a többi módosulté nem; megszakadt futás után pótolható.

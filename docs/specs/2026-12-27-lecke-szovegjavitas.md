# Jóváhagyott szövegjavítás strukturált leckéken

**Cél:** az öt ingyenes lecke átnézett és a tulajdonos által 2026-12-27-én jóváhagyott szövegjavításai modellhívás nélkül, pontosan a jóváhagyott formában kerüljenek be. Az éles futtatás az összevonás után, külön lépésben történik.

## Döntések
- A javításlista leckénként tartalmazza a helyet, a mostani és az új szöveget, valamint a törlendő kvízkérdéseket: `source/scripts/content-fix/fixes/ingyenes-leckek-2026-12-27.json`.
- A kvíz, a feladatok és a módszerek elemei azonosító szerint keresendők, nem sorszám szerint.
- Ha a tárolt lecke bármelyik helyen eltér a lista „mostani” szövegétől, az adott leckén semmi nem íródik. Minden lecke ellenőrzése lefut az első írás előtt.
- Az írás a meglévő javítási úton megy (`applyStructuredImprovement`): ugyanazok a kapuk, teljes mentés, verziólépés, játékkérdések frissítése egy tranzakcióban. Leckénként külön tranzakció.
- Visszaállítás: admin felület, Mentések.
- Csak meglévő admin azonosítójával futtatható.

## Korlátok
- A tudástérkép fogalom-meghatározásai nem változnak: egy későbbi újragyártás visszahozhatja a régi állításokat.
- A megváltozott szövegek hangja nem készül el magától, azt a javítás után újra kell gyártani.

## Elfogadás
- X1: csak a felsorolt helyek változnak; másodszori futásnál nincs teendő.
- X2: eltérő szöveg, eltérő kérdés, nem létező hely, félig javított vagy a javítás után hibás lecke → hiba, írás nélkül.
- X3: a lista öt külön leckét javít, minden tétele valódi változás.
- X4 (adatbázis): az ellenőrzés nem ír; az írás ment, verziót léptet és a címet is átírja; a mentés visszaállítható.

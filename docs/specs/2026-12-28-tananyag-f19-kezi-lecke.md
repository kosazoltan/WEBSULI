# Spec: Kézzel írt lecke feltöltése

> Dátum: 2026-12-28 · Szerző: Claude, Kósa Zoltán megbízásából · Állapot: JÓVÁHAGYVA (tulajdonos, 2026-12-28: a 10. osztályos próbalecke „Mindkettő mehet”)
> Előfeltétel: docs/specs/2026-12-28-tananyag-f18-kezdo-kor.md

## 1. Cél

A saját vázlatból, kézzel megírt lecke (elsőként a 10. osztályos másodfokú egyenlet) ugyanabba az alakba és ugyanazokon a szövegellenőrzéseken át kerüljön be, mint a Stúdió leckéi, gépi gyártás és gyártási költség nélkül.

## 2. NEM cél

- Élesítés: a lecke tanári átnézés és külön tulajdonosi igen után tölthető fel.
- A Stúdió gyártási sorának vagy kapuinak módosítása.
- A leckeszöveg a repóban: a repó nyilvános, a lecke fizetős lesz.

## 3. Érintett területek

- Új: `server/studio/hand-lesson.ts`, `scripts/content-fix/publish-hand-lesson.mts`, tesztek
- Módosul: `server/studio/pipeline-store.ts` (`PublishInput.silent`)

## 4. Rögzített döntések

1. Bemenet: egy lecke-JSON és a fogalmak listája (azonosító, név, meghatározás). A program ezekből jóváhagyott tudástérképet, leckét és anyagot hoz létre a meglévő mentési és közzétételi úton.
2. Csak hibátlan lecke jut be: séma, feladatbank-méret, mintaválaszok pontozása, számolások, és minden fogalomnak szerepelnie kell a tanításban.
3. A tárolt lecke eredete a térképen: „kézzel írt lecke, saját vázlatból”.
4. A feltöltés nem küld értesítő levelet a feliratkozóknak (`silent`).
5. Ugyanaz a lecke kétszer nem tölthető fel. Félbemaradt feltöltés után nem marad árva térkép vagy lecke.

## 5. Elfogadási kritériumok

- H1: próbamódban semmi nem íródik; hibás lecke, hiányzó vagy fölös fogalom elutasítva, a hiba megnevezve.
- H2: feltöltés után a lecke látszik a listában, `by-file` úton megnyílik, a térkép jóváhagyott; másodszor nem tölthető fel.
- H3: ha a közzététel elakad, a térkép és a lecke is eltűnik.

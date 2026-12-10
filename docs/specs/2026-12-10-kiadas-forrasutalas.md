# Kiadási kapu: a forrásra utaló fordulat kitisztítása leállítás helyett (KIADAS-FORRASUTALAS)

Tulajdonos (#361/#362, 2026-12-10): a tananyaggyártás ne álljon meg; mindent javítani kell, azonnal.

## Mért állapot (élő DB, 12-10)

- A kiadási kapu (`release`, enforce) a gyerek elé kerülő szövegben tiltja a forrásfájlra utalást (`source-file`: „PDF”, „a forrás
  szerint”, „a feltöltött anyag / forrás / dokumentum / fájl / tananyag”) és a nyers URL-t (`raw-url`). Bukásnál a futás
  javítóforduló NÉLKÜL leáll, a lecke piszkozat marad.
- 12-04: „monda eredetmonda – a forrás szerint a települések” (misconceptions[4]) → leállt. 12-10: „Minden madár tud repülni — a forrás
  szerint csak többségük …” (misconceptions[0]) → leállt; egyszeri adatjavítással (a fordulat törlése) és folytatással közzétéve.
  Egyetlen fordulat miatt veszett el egy teljes, kifizetett gyártás.

## Követelmények

- R1 `scrubSourceReferences(lesson)` (release-gate.ts): a gyerek elé kerülő szövegmezőkben (a gépi mezők — `MACHINE_KEYS` — kimaradnak)
  - „a forrás szerint” fordulat törlése (mondat elején: a következő betű nagybetűs lesz; mondat közben a körülötte álló gondolatjel /
    vessző is megy), a mondat többi része változatlan;
  - „a feltöltött anyag / forrás / dokumentum / fájl / tananyag” → „a tananyag” (a rag megmarad: „a feltöltött anyagban” →
    „a tananyagban”);
  - nyers URL törlése (zárójeles URL a zárójellel együtt); a dupla szóköz egyre zárul.
  - A „PDF” szó NEM tisztul (a jelentése nem állítható vissza gépileg) — az továbbra is kapu-hiba.
  - Visszaadja a módosított leckét és a módosított mezők számát; a bemenetet nem módosítja.
- R2 Az egyfutásos gyártás a kiadási kapu ELŐTT lefuttatja; ha módosított, a lecke a tisztított változat (mentésre és kapura is), és
  napló- és figyelmeztetés-sor: „Forrásra utaló fordulat kitisztítva: N mező”.
- R3 A tisztított lecke a kiadási kapun `source-file` / `raw-url` hiba nélkül megy át (a mért két mondaton is).

## Elfogadás

- RED → GREEN: a mért két mondat, mondat eleji fordulat, ragozott „feltöltött anyagban”, zárójeles URL, gépi mező (`sourceUrl`, `id`)
  érintetlen, „PDF” marad és a kapu jelzi; az engine a kapu előtt hívja (forrásszöveg-őr a meglévő engine-tesztek mintájára).

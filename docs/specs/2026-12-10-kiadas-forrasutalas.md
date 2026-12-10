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

## Review #875 (2026-12-10)

- R5 Szóhatár: „a forrás szerinti …” nem attribúció, marad.
- R6 Nyers URL félkövérben (`**url**`) — a záró `**` nem tűnik el; az üres `****` kimarad.
- R7 Az idézőjelek („…”, "…") közötti szöveg érintetlen (az irodalmi idézet-kapu a hiteles szöveggel vetette össze).
- R8 Ha a mező CSAK a fordulatból / URL-ből áll, az eredeti marad (a kiadási kapu jelzi; nem kerül ki üres mező).
- R9 Toldalék a „tananyag” tőhöz: forrást / fájlt → tananyagot, forrással / fájllal → tananyaggal; a mondat eleji „A” megmarad.
- R10 A fordulat utáni vessző / gondolatjel is elmegy („Ez, a forrás szerint — fontos.” → „Ez fontos.”).
- Nem változik (indoklás a szálakban): a forrásra hivatkozó helyesbítés a fordulat nélkül is a lecke állítása marad (a gyerek elé
  forrás-utalás nem kerülhet); a takarítás a lektor UTÁN, determinisztikusan fut, és csak ezeket a fordulatokat / URL-eket érinti
  (napló + figyelmeztetés a mezők számával).

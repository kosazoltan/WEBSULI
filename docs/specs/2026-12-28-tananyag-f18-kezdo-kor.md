# Spec: Koppintós lecke az 1–2. osztálynak

> Dátum: 2026-12-28 · Szerző: Claude, Kósa Zoltán megbízásából · Állapot: JÓVÁHAGYVA (tulajdonos, 2026-12-28: a vázlat „Mindkettő mehet”)
> Előfeltétel: `elofizetes/f15-teljes-csomag`

## 1. Cél

Az 1–2. osztályos gyerek még lassan olvas és nem gépel. Kapjon olyan leckét, amelyet hallgat, néz és koppint: egyszerre egy feladat, legfeljebb négy nagy gomb, hibánál a kép segít.

## 2. NEM cél

- A 3–12. osztályos leckék és a Stúdió gyártási sora nem változik.
- Tartalom élesítése. A leckeszöveg nem kerül a repóba (a repó nyilvános, a lecke fizetős lesz), és tanári átnézés után, külön igennel tölthető fel.
- Új adattábla, új nyilvános végpont, gépi tartalom-előállítás.

## 3. Érintett területek

- Új: `shared/tap-lesson.ts` (alak és ellenőrzés), `shared/tap-round.ts` (a kör menete, a szülői mondat), `client/src/tap-lesson/*` (lejátszó, képek), `server/tap-lessons.ts`, `scripts/content-fix/publish-tap-lesson.mts`
- Módosul: `client/src/pages/Preview.tsx`, `client/src/components/FileCard.tsx`, `server/routes.ts` (`/dev/:id`), `server/improveAsync.ts`

## 4. Rögzített döntések

1. **Tárolás:** `html_files`, `content_type = 'kezdo'`, a `content` a lecke JSON-ja. Így a lista, a keresés, a tartalomzár, a nézettség és a mentés változatlanul működik.
2. **Feltöltés:** csak a parancssori eszköz ír; az admin feltöltő űrlap és az MI-javító nem fogadja el ezt a fajtát.
3. **Számok:** a program ellenőrzi a szövegben álló egyenlőségeket, a számos feladat helyes gombját és azt, hogy a kép ugyanannyit mutat. Hamis állítással a lecke nem tölthető fel és nem nyílik meg.
4. **Hiba:** az első hibás koppintás után a rossz gomb elhalványul, a kép csoportonként megszámol; a második után a helyes válasz látszik. Piros X és „rossz” felirat nincs.
5. **Felolvasás:** a „Kezdjük!” gomb után minden feladat magától elhangzik, és újra meghallgatható. A hang kikapcsolható. Ha nincs hang, a szöveg akkor is olvasható.
6. **Szülő:** a kör végén egy mondat mondja meg, mi ment nehezen. Ugyanez megy a meglévő eredményküldésen (`/api/material-result`), összevárva: több körből egy levél lesz.
7. **Haladás:** a megszerzett csillagok csak ezen az eszközön (`websuli.lesson.tap.<azonosító>`).

## 5. Elfogadási kritériumok

- K1: hamis egyenlőség, rossz helyes gomb, eltérő kép, ismétlődő azonosító vagy válasz: a lecke elutasítva, a hiba megnevezi a feladatot.
- K2: első jó koppintás, egy hiba utáni jó és két hiba helyesen számít; a szülői mondat a nehéz feladatokat nevezi meg.
- K3: 360 képpontos telefonon nincs vízszintes görgetés, minden válaszgomb legalább 64 képpont magas, és a feladat gombjai görgetés nélkül látszanak.
- K4: végigjátszott kör: csillag, szülői mondat, egy eredményküldés; újratöltés után a csillag megmarad.
- K5: zárt lecke tartalma nem megy ki; a `/dev/:id` nem adja ki a nyers JSON-t; az MI-javító 400-zal elutasít.
- K6: a feltöltő próbamódban nem ír; élesben egy sort ír, ugyanazzal a címmel másodszor nem.

## 6. Kockázat

- Tanár és gyerek még nem próbálta: feltöltés előtt mindkettő kell.
- Magyar gépi hang nélküli eszközön a meglévő hangtartalék szól; hálózat nélkül csend van, a szöveg marad.

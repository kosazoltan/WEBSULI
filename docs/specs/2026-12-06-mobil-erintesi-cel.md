# MOBIL-ERINTESI-CEL — legalább 44×44 px érintési célok és megnevezett ikon-gombok telefonon

Szülő: MOBIL-TANULOUT-ELO (élő mobil végigjárás, lelet K2). Feladat-DB: `MOBIL-ERINTESI-CEL`.

## Probléma (mért, élő websuli.vip, 2026-12-06, 360×640 és 390×844, vendég)

A gyerek elsődleges választói kicsik (`D:/tmp/mobil-ut/leletek.md` K2, futás-JSON `metrics.small` / `metrics.unlabeled`):

| hely | elem | mért méret |
|---|---|---|
| főoldal | évfolyam-chip („3.” … „9.”) | 33×24 |
| főoldal | „Prog.”, „Gimi felv.” | 51×24, 72×24 |
| főoldal | „Mind” | 51×28 |
| főoldal | keresőmező, Frissítés | 270×32, 50×32 |
| főoldal | kártya Kedvelés | 48×24 |
| leckefejléc | „Vissza” | 98×36 |
| leckefejléc | Előző / Következő tananyag | 34×44 |
| leckefejléc | megosztás (`button-share-mobile`) | 50×36, **elérhető név nélkül** |
| lecke | kiegészítő mező („Hiányzó rész 1/2”) | 112×30 |

A WCAG 2.5.5 / platformajánlás (Apple HIG, Material) érintési célja legalább 44×44 px; a képernyőolvasó a címke nélküli
megosztás-gombot nem tudja megnevezni.

## Cél

- 640 px alatti szélességen (Tailwind `sm` alatt) a fenti vezérlők doboza legalább 44×44 px.
- Minden gomb a főoldalon és a leckefejlécben elérhető névvel rendelkezik (a megosztás-gomb `aria-label`-t kap).
- 640 px felett a megjelenés változatlan (a mai, sűrűbb asztali méretek maradnak).

## Nem cél

- A lecke-futtató többi blokkja és a játékok (külön tételek, ahol kell).
- Vizuális újratervezés: csak a minimális doboz nő, a szín, a betű és az ikon marad.

## Viselkedés (EARS)

1. AMIKOR a nézetablak 640 px-nél keskenyebb, a `touch-target` osztályú vezérlő `min-height` és `min-width` értéke 44 px,
   tartalma középre igazítva.
2. AMIKOR a nézetablak legalább 640 px széles, a `touch-target` osztály hatástalan.
3. A mobil megosztás-gomb elérhető neve „Link megosztása” (másolás után is).

## Megoldás

- `source/client/src/index.css`: `@media (max-width: 639px) { .touch-target { min-height: 44px; min-width: 44px;
  justify-content: center; } }` — a `min-*` felülírja a kisebb `h-*` magasságot, az asztali méret érintetlen.
- A `touch-target` osztály: `UserFileList.tsx` („Mind”, évfolyam- és csoport-chip, keresőmező, Frissítés),
  `LikeButton.tsx` (mindkét állapot), `Preview.tsx` fejléc (Vissza, Előző, Következő, megosztás + `aria-label`),
  `pdf-view-header.tsx` (Vissza), `try-blocks.tsx` (kiegészítő mező).

## Elfogadás

- Unit: `source/tests/touch-target.test.ts` — a CSS-szabály csak 640 px alatt él és 44 px; a PDF-fejléc Vissza, a Kedvelés-gomb
  és a kiegészítő mező hordozza az osztályt (szerveroldali renderelés).
- E2E (360×640, isMobile + hasTouch): `source/tests/mobile-touch-targets.spec.ts` — a főoldal eszközsorának és kártyáinak
  vezérlői, valamint a leckefejléc gombjai legalább 44×44 px-esek, és minden látható gomb elérhető névvel rendelkezik;
  1366×768-on a „Mind” és az évfolyam-chip mérete változatlan (≤ 32 px magas).

# MOBIL-SZAM-NEVELO — helyes névelő és rag a szám előtt („az 58-ból”, „a 98-ból”)

Szülő: MOBIL-TANULOUT-ELO (élő mobil végigjárás, lelet K3). Feladat-DB: `MOBIL-SZAM-NEVELO`.

## Probléma (mért, élő websuli.vip, 2026-12-06)

Minden lecke Feladatok és Kvíz fülének fejléce fix szöveggel írja a számot: „15 feladat a 58-ből” (helyesen „az 58-ból”),
„a 56-ből” (az 56-ból), „a 54-ből” (az 54-ből), „a 59-ből” (az 59-ből), „25 kérdés a 98-ből” (a 98-ból). Helyes csak véletlenül
(„a 97-ből”, „a 104-ből”). Bizonyíték: `D:/tmp/mobil-ut/leletek.md` K3, `g5-390-07-feladatok.png`, `g5-390-08-kviz.png`.

Ugyanez a minta (kódban mérve): a kisfilm fejléce „N. kisfilm a {n}-ből” (`Clip2Player.tsx`, `CodeClipPlayer.tsx` — pl. „a 5-ből”,
„a 13-ből”), a villámkártyák képernyőolvasó-címkéje „a(z) {n}-ból” (`try-cards.tsx` — pl. „a(z) 4-ból”).

## Cél

- Egy tiszta, megosztott függvény adja a számjeggyel írt nemnegatív egész elé a határozott névelőt (a/az) és az elöljárói
  ragot (-ból/-ből), a kiejtett alak szerint.
- A fenti négy felület ezt használja.

## Szabály

- Névelő: „az”, ha a kiejtett alak magánhangzóval kezdődik: 1 (egy), 5 (öt), 50–59 (ötven…), 500–599 (ötszáz…), 1000–1999 (ezer…),
  5000–5999, 50 000–59 999, 500 000–599 999, 1 000 000–1 999 999 (egymillió…) stb.; egyébként „a” (pl. 10, 100, 2000, 100 000).
- Rag: az utolsó kiejtett szó hangrendje: egy/kettő/négy/öt/hét/kilenc → -ből, három/hat/nyolc → -ból; tíz/negyven/ötven/hetven/
  kilencven → -ből, húsz/harminc/hatvan/nyolcvan → -ból; száz → -ból; ezer → -ből; millió/milliárd → -ból; nulla → -ból.

## Nem cél

- Más ragok (-nál/-nél, -tól/-től), tizedes törtek, negatív számok, szöveges számnevek.
- Tananyag-szöveg (generált lecketartalom) javítása.

## Elfogadás

- Unit: `source/tests/hu-number.test.ts` — táblázatos esetek (0, 1, 2, 3, 4, 5, 8, 10, 13, 20, 25, 30, 40, 50, 54, 56, 58, 59, 97, 98, 100,
  104, 500, 1000, 1500, 2000, 1 000 000).
- Forrásőr ugyanebben a tesztben: a négy felület nem tartalmaz fix „a {…}-ből” / „a(z) {…}-ból” mintát.
- E2E (mobil 390×844): `source/tests/lesson-count-article.spec.ts` — a szabványos 7.4-es bank (59 feladat / 98 kérdés, `standardFusionFixture`): „15 feladat az 59-ből”, „25 kérdés a 98-ból”.

# Pontozó szórend- és ragozástűrés — végrehajtás

Terv: docs/specs/2026-12-06-pontozo-szorend.md

Feladat-DB: `PONTOZO-SZOREND-MERES` · Ág: `fix/pontozo-szorend` · Munkafa: `.claude/worktrees/szorend`

## Mérés (0 USD, csak-olvasó)

- Export: közzétett leckék anyagonként legfrissebb változata, `begin read only; … rollback;` (psql `json_agg` → JSON-fájl,
  a repón kívül). 272 lecke, 16 159 feladat, 1 474 `requiredPhrases`-os feladat.
- Mérőszkript: `source/scripts/measure/pontozo-szorend-meres.mts --in <export> --out <eredmény>` — a valódi
  `evaluateOpenAnswer` fut a mintaválasz determinisztikus változatain (családok a szkript fejkommentjében).
- Nyelv-címke a méréshez a pontozótól FÜGGETLENÜL: lecke-cím / kérdés (angol, francia…) + idegen funkciószó a kifejezésben.

## Lépések

1. Docs (ez + a terv).
2. RED: `tests/pontozo-szorend.test.ts` — mért pozitív és negatív esetek.
3. Javítás: `phraseHit` magyar, darabonként sorrend-független ága (tagmondat + ablak), `accentAgrees` / `ee_accentOk`
   véghangzó-nyúlás, `unitPresent` ragozott betűs egység.
4. Utómérés ugyanazon az exporton (előtte / utána táblázat lent).

## Eltérés a tervtől (az első utómérés után)

Az első változat (minden magyar darab szabadon mozog, ablak + 4) a negatív mérésben új teljes pontokat adott: „a kenyér a
búza alapanyaga” (birtokos csere), „páratlan szám összege” (állítmány helyett jelző), „Péter nem sportol” (tagadás az
ablakban), „nitrátion 3 NO” (szám). Ezért: a ragtalan darabok sorrendje kötött, a tagadás és a kötőszó az ablakban tilt, a
tagadott darab nem találat, a számos kifejezés szigorú, az ablak + 3, a nyelvet / kiejtést / átírást kérő kérdés szigorú.
A terv (2–7. pont) ennek megfelelően pontosítva.

## Eredmény (ugyanazokon a változatokon, előtte → utána)

| Család | Rossz kimenet | Előtte | Utána |
| --- | --- | --- | --- |
| F1 magyar, mechanikus teljes megfordítás (+) | részpont | 217 / 238 | 168 / 238 |
| F2 ragozott tulajdonnév (+) | részpont | 46 / 95 | 2 / 95 |
| F3 ragozott mértékegység (+) | részpont | 63 / 73 | 8 / 73 (rövidítés: A, Pa — szándékosan szigorú) |
| S0 saját mintaválasz (+) | részpont | 4 / 16 159 | 0 / 16 159 |
| Buszok, eredeti rubrika, 10 helyes (+) | teljes pont | 1 / 10 | 7 / 10 |
| Buszok, 6 felcserélt + 3 hiányos (−) | teljes pont | 0 / 9 | 0 / 9 |
| F1 idegen nyelvű megfordítva (−) | teljes pont | 20 / 980 | 21 / 980 |
| F1k kötött magyar megfordítva (−) | teljes pont | 21 / 259 | 33 / 259 |
| N1 felcserélt párosítás (−) | teljes pont | 129 / 811 | 129 / 811 |
| N2 hiányzó kulcsszó (−) | teljes pont | 58 / 2 172 | 59 / 2 172 |
| N3 hibás érték / más szó ragozott egységgel (−) | teljes pont | 17 / 142 | 19 / 142 |

A 16 új negatív teljes pont kézzel átnézve: 12 F1k ugyanazt a párosítást adja (vagy a rubrika maga sorolja fel a fordított
alakot, pl. „előbél garat”), 1 F1 egy angol lecke magyar magyarázó kifejezése, 1 N2 helyes kihagyásos alak („a Kőszegi- és a
Soproni-hegység”), 2 N3 olyan minta, amelyben a helyes érték másodszor is szerepel ragozva. Fordított jelentést egyik sem fogad el.

Mutációs próba a kódcommit után: 13/13 őr-mutáció bukást ad a `tests/pontozo-szorend.test.ts`-en; az `ee_accentOk`
mutációja a paritás-tesztet buktatja.

## Az ismétlések ellenőrzése

1. A `source/tests/pontozo-szorend.test.ts` fájlban időkorlátos próbával ellenőrizd a távoli,
   a hiányos és a válasz végén érvényesen átrendezett ismétlődő darabokat.
2. A `source/shared/lesson-experience-score.ts` fájlban az `orderFreePhraseHit` tagmondatonként
   jegyezze meg a sikertelen állapotokat. Minden lépés egy teljes darabot vagy egy engedélyezett
   köztes szót fogyasszon el, a háromszavas korlát és a tagadás figyelembevételével.
3. A `source` könyvtárban futtasd a `node --import tsx --test tests/pontozo-szorend.test.ts tests/lesson-html-score.test.ts tests/scorer-corpus.test.ts` parancsot.
   Minden eset legyen zöld. A `git diff --check` maradjon üres.

Az answer-value modulban a számos eredmény mértékegysége az adott számhoz tartozzon. Az ellentmondásokat próba előtt és után mérjük az egyiptomi napév és Samu példáján. Az összes kiadott mintát és az átalakított ellenpéldákat hasonlítsuk a főághoz.

# P-029-TABLA-ARITMETIKA — táblázatos / szöveges törtművelet-hiba felismerése

Feladat: `P-029-TABLA-ARITMETIKA` (szülő: P-029). Eredet: S10 mérés (`D:/tmp/s10/JELENTES.md` 2.3).

## Probléma (mérve)

A törtek-forrás táblázatában szándékos hiba volt: `3/4 | 6/8 | 9/16 | 12/16` a „bővítve 2-vel / 3-mal / 4-gyel” oszlopok
alatt (helyesen 9/12). A hiba szó szerint a lecke tananyagába került: „A 3/4 táblázatbeli alakjai …: 2-vel: 6/8; 3-mal: 9/16;
4-gyel: 12/16.” Ok: a számolási ellenőrző (`falseArithmeticClaims`) és a forrás-helyesbítés (`sourceArithmeticClaim`) csak
`kifejezés = érték` alakot lát; a „bővítve k-val: c/d” szerkezetet, a táblázatsort és a fejléces táblázatot nem. A tananyag
(3. állomás) szövegén számolási kapu egyáltalán nincs (csak a bank tételein).

## Megoldás

Új tiszta modul: `server/studio/tools/fraction-operation-claims.ts`.

1. **Szöveg** (`fractionOperationClaims(text)`): tagmondatonként (sor / mondatvég), ha a tagmondatban bővítés /
   egyszerűsítés / „alakja(i)” / „egyenlő” kulcsszó áll, minden `k-val[:=→] c/d` tétel (magyar ragváltozatok: 2-vel, 3-mal,
   4-gyel, 5-tel, 8-cal, 10-zel, 100-zal; számnév: hárommal …) ellenőrzött a tagmondatban ELŐTTE álló, nem-tétel törtek
   bármelyikéhez: bővítésnél `c = a·k, d = b·k`, egyszerűsítésnél `a = c·k, b = d·k`, „alakja” módban bármelyik. Csak akkor
   hiba, ha EGYIK előző tört sem ad igaz olvasatot (több alaptörtes mondat nem riaszt hamisan).
2. **Táblázatsor** szövegben: `a/b | ×k | c/d` (× x · * → bővítés, : ÷ → egyszerűsítés).
3. **Fejléces táblázat** (`fractionTableClaims(headers, rows)`): a fejléc-cella `k-val` / `×k` → az oszlop szorzója; a sor
   alaptörtje az első, szorzó nélküli oszlop törtje. Ugyanez fut a `|`-os szöveges táblázaton, a HTML `<table>`-n
   (`htmlFractionOperationClaims`) és a lecke táblázat-blokkján (`animate` + `params.headers/rows`).
4. **Forrás-helyesbítés**: a fogalom idézete csupa törtből álló táblázatsor (`3/4 | 6/8 | 9/16 | 12/16`), és a fogalom
   neve/meghatározása bővítést / alakokat / egyenlő törteket említ → minden cella értéke az első cellával egyenlő kell legyen;
   az eltérő cella `arithmetic` alapú helyesbítés (helyes alak a számláló vagy nevező szorzójából: 9/16 → 9/12).

## Bekötés

- `falseArithmeticClaims` a végén a szöveges törtművelet-ellenőrzés eredményét is visszaadja → a bankcsomag
  (`arithmeticClaimProblems`) és a katalógus-ellenőrzés is látja.
- `arithmeticSourceCorrections`: a 4. pont szerinti helyesbítés, ha a soron nincs `=`-es hamis állítás.
- Egyfutás 3. állomás (`validateLesson`): `lessonFractionOperationProblems(lesson)` — a tanítás szövege (explain, example)
  és a táblázat-blokkok; hiba esetén javító forduló (mint a fedettségi kapu).

## Elfogadás

- RED: az S10 lecke mondata, a „3/4 bővítve 3-mal: 9/16”, „12/16 egyszerűsítve 4-gyel: 3/8”, a `3/4 | ×3 | 9/16` sor, a
  fejléces `|`-táblázat, a HTML `<table>` és a forrásidézet mind hibát ad; a helyes változatok nem.
- A S4a negatív kontroll (`tests/arithmetic-false-alarms.test.ts`, 28 teszt) zöld marad; a S10 13 helyes mintája 0 riasztás.
- Hamis riasztás nélkül: több alaptörtes mondat, kulcsszó nélküli „3-mal: 9/16”, a forrás helyes sorai (1/2, 2/3).
- Nincs fizetős gyártás; a hatás a következő mérésen (S-sorozat) igazolandó.

## Kapcsolat P-029 S4b-vel

Az S4b (`2026-11-18-tananyag-gyartas-minoseg-vegrehajtas.md` 575.: idézet-áthelyezés, zárt világ-lista, szókeret-mondat,
telemetry.fixReasons) más témájú — ez a szelet NEM fedi, az S4b nyitott marad.

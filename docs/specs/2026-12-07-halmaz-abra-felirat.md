# Halmazábra (és a többi feliratos ábra): a feliratok nem csúszhatnak össze (2026-12-07)

Feladat-DB: `HALMAZ-ABRA-FELIRAT-ATFEDES` (prio 1). Tulajdonosi utasítás (2026-12-07, #348, szó szerint): „A tananyagokban nézd át
az ábrákat, mert van több darab olyan halmaz ábra, aminek a szövegek összecsúsznak. Értékelhetetlen, láthatatlan, tanuló számára
haszontalan. Ezt javítsd meg!”

## Kiváltó ok (élő adat, csak olvasva, 2026-12-07)
- A publikált leckék (274, verziónként a legújabb publikált) 2717 `animate` ábrát tartalmaznak; ebből 66 `venn` (45 leckében),
  960 `illustration` (a modell SVG-je), 243 `numberLine`, 235 `barChart`, 82 `cycle`, a többi HTML-alapú (process, timeline, …).
- A halmazábrát a `VennAnim` rajzolja (`source/client/src/lesson-runtime/blocks/explanatory-visuals.tsx`), a paramétereit a
  `vennParamsSchema` (`source/shared/lesson-visual-params.ts`) olvassa.

## Gyökérok (a kódból — a felmérés számai a végrehajtási jegyzetben)
- Rögzített koordináták egy 360 egységes `viewBox`-ban, sortörés nélkül: a két halmaznév középre igazítva x = 110 és x = 250
  pontban, 15-ös félkövér betűvel — 140 egység jut kettőjüknek, egy ~16 betűnél hosszabb név a másikba és a keretből kicsúszik.
- Az alaphalmaz (bal alsó sarok) és az „egyik sem” érték (jobb alsó sarok) ugyanazon az alapvonalon áll — a mért élő adaton nem
  ütközött (0 eset), de 40 karakteres alaphalmaznál a geometria ütközést enged; háromhalmazos ábrán a C halmaz neve (alul középen)
  ugyanide esik.
- Szöveges tartományérték (a szerződés 20 karakterig engedi) egy sorban, a tartomány szélességének (≈ 80 egység) kétszeresével.
- A szigorú paraméter-séma (halmaznév ≤ 30, alaphalmaz ≤ 40 karakter) a RAJZOLÓBAN is érvényes: a régebben publikált, hosszabb
  nevű ábrák egyáltalán nem jelennek meg (a rajzoló `null`-t ad) — „láthatatlan”.
- A generálás nem oka az átfedésnek: a szerződés szerinti (≤ 30 karakteres) nevek is ütköznek a rögzített elrendezésben.

## Cél
1. Teljes élő felmérés gépi észlelővel, valódi renderben (a lecke-futtató mérőoldala, Playwright, 360 és 1366 px): minden SVG-s
   ábra feliratainak páronkénti átfedése (karakterfutásonként, `getExtentOfChar`), kilógás az ábrából, 11 px alatti betű, 3:1 alatti
   kontraszt; HTML-ábrán a kilógó / levágott szöveg. Lista: `D:/tmp/halmaz-abra/lista.md` + `.json` + `kepek/` (a repón kívül).
2. Determinisztikus halmazábra-elrendezés (`venn-layout.ts`, tiszta függvény): halmaznév a körökön KÍVÜL, saját oszlopban,
   tördelve; betűcsökkentés 15 → 14 (alsó határ, ≈ 11,4 px 360 px-en), utána a sáv nő; tartományérték a saját tartománya közepén,
   tördelve, ha nem fér: számozott jelölő + jelmagyarázat az ábra alatt; alaphalmaz tördelve, helyet hagy az „egyik sem” értéknek;
   a `viewBox` lefelé nő a szöveggel. A rajzoló a hosszabb (publikált) neveket is elfogadja (`readVennParams`), a gyártási
   szerződés szigorú marad.
3. A már publikált leckék adatírás nélkül javulnak (a rajzoló változik, az adat nem).
4. Újramérés a helyi buildre ugyanazokkal a valós ábrákkal: előtte / utána számok és képek (`D:/tmp/halmaz-abra/utana/`).

- Oszlopdiagram (`BarChartAnim`, ugyanez a hibaosztály — a felmérés 44 hibásat talált): a kategóriafelirat a sáv szélességétől
  függetlenül 10 betűnél vágva, középre igazítva — 5–10 oszlopnál a sáv 32–63 egység, a nevek egymásba és a keretből kicsúsznak;
  a 12 karakternél hosszabb mértékegység (pl. „% (testtömeg)”) miatt 17 diagram, egy 30 karakternél hosszabb felirat miatt 1 nem
  rajzolódik ki. Ezért a javítás a `bar-layout.ts`-sel erre is kiterjed (szöveg a saját sávjában, egész szavas tördelés, 15 → 14;
  ha nem fér: számozott oszlopok + jelmagyarázat).

## Nem-cél
- Élő adatbázis-írás, újragyártás, fizetős modellhívás.
- A modell által rajzolt `illustration` SVG-k kódból javítása (az a lecke adata): ezek külön listát kapnak javítási javaslattal.
- A többi ábrafajta rajzolójának átírása — ha a felmérés ott is hibát talál, külön feladat-DB tétel (mért számokkal).
- A `?visuals=1` mérőlecke és a `tests/explanatory-visuals.spec.ts` módosítása (zöld maradjon).

## Elfogadás
- RED → GREEN unit (`tests/venn-labels.test.ts`): a felmérés legrosszabb valós esetei (fixture: `shared/fixtures/venn-labels.ts`)
  + 300 generált eset — kirajzolódik; nincs átfedés; minden sor a nézetben; halmaznév körön kívül; tartományérték a saját
  tartományában; betű ≥ 14 egység; ami nem fér, a jelmagyarázatban olvasható.
- Célzott E2E (`tests/venn-labels.spec.ts`, `?venn-long=1`) 360 és 1366 px-en zöld: páronként átfedésmentes, kilógás nélküli
  feliratok, legkisebb betű ≥ 11 px, kontraszt ≥ 3:1, halmaznév körön kívül, nincs vízszintes görgetés.
- Felmérés előtte / utána: a halmazábrák hibás darabszáma 0-ra csökken (a mért számok a végrehajtási jegyzetben).

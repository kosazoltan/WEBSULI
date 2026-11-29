# PDF-FEJLEC — a PDF-néző fejlécében olvasható legyen a cím (FELADAT#268, P-017)

## Háttér (élő QA-kör, 2026-11-29)

Playwright-mérés a `https://websuli.vip/materials/pdf/8eca0ab6-…` oldalon (asztali 1366, mobil 390):

- **L1 (asztali + mobil):** a cím (`[data-testid=text-pdf-title]`) színe `rgb(248, 250, 252)`, a fejléc háttere
  `rgb(255, 255, 255)` (`bg-card`). A `body` a sötét, kozmikus téma világos szövegszínét adja tovább, a fejléc
  viszont a világos kártyaszínt kapja → a cím fehér alapon szinte láthatatlan.
- **L2 (mobil 390):** a cím 70 px széles („8. Osz…”), mert a bal blokk `flex-1 min-w-0` zsugorodik, a jobb oldali
  gombsor (osztály-címke, kedvelés, megosztás) pedig egy sorban marad vele; a `flex-wrap` sosem lép életbe.

## Döntés

1. A PDF-oldal gyökere (betöltés, hiba, nincs PDF, normál nézet) explicit `text-foreground` színt kap, a fejléc
   `text-card-foreground`-ot — a szöveg színe a saját hátteréhez tartozó tokenből jön, nem a `body`-ból öröklődik.
2. A fejléc külön komponens (`client/src/pages/pdf-view-header.tsx`, `PdfViewHeader`): mobilon a bal blokk
   (Vissza + cím) teljes szélességű (`basis-full`), a gombsor a következő sorba törik és jobbra igazodik (`ml-auto`);
   `sm` felett a régi egysoros elrendezés marad (`sm:basis-0 sm:flex-1`).
3. A néző magassága mobilon a magasabb fejléchez igazodik (`h-[calc(100dvh-7rem)]`), hogy ne legyen dupla görgetés.

## Elfogadás

- E1: a renderelt fejléc gyökerén `text-card-foreground` van, a címen nincs öröklött világos szín (statikus render).
- E2: a bal blokk mobilon `basis-full`, `sm` felett `sm:flex-1`; a gombsor `ml-auto` (statikus render).
- E3: élőben (Playwright, 390 px) a cím szélessége ≥ 200 px, a cím színe és a fejléc háttere közti kontraszt ≥ 4,5;
  asztalin (1366) a kontraszt ≥ 4,5 és a fejléc egy sorban marad.
- E4: konzolhiba és 4xx/5xx nincs az oldalon (harmadik fél telemetriáját kivéve, azt a P-017 külön szelete kezeli).

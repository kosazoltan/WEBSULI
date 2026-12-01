# PDF-FEJLEC — a PDF-néző fejlécében olvasható legyen a cím (FELADAT#268, P-017)

## Háttér (élő QA-kör, 2026-11-29)

Playwright-mérés a `https://websuli.vip/materials/pdf/8eca0ab6-…` oldalon (asztali 1366, mobil 390):

- **L1 (asztali + mobil):** a cím (`[data-testid=text-pdf-title]`) színe `rgb(248, 250, 252)`, a fejléc háttere
  `rgb(255, 255, 255)` (`bg-card`). A `body` a sötét, kozmikus téma világos szövegszínét adja tovább, a fejléc
  viszont a világos kártyaszínt kapja → a cím fehér alapon szinte láthatatlan.
- **L2 (mobil 390):** a cím 70 px széles („8. Osz…”), mert a bal blokk `flex-1 min-w-0` zsugorodik, a jobb oldali
  gombsor (osztály-címke, kedvelés, megosztás) pedig egy sorban marad vele; a `flex-wrap` sosem lép életbe.

## Cél

A PDF-néző fejlécében a dokumentum címe minden képernyőn olvasható legyen (kontraszt, szélesség), és a néző a fejléc
alatti teljes látható magasságot töltse ki, külső oldalgörgetés nélkül.

## Nem cél

- A pdf.js-néző (`ReactPdfViewer`) saját eszköztárának átrajzolása, a 400 px-es minimális magassága.
- A kedvelés / megosztás működésének változtatása; a többi oldal (főoldal, `/preview`) színkezelése.
- Sötét téma bevezetése a PDF-oldalon.

## Érintett fájlok

`source/client/src/pages/pdf-view.tsx`, új `source/client/src/pages/pdf-view-header.tsx`, új
`source/tests/pdf-view-header.test.ts`.

## Edge case-ek

- Leírással rendelkező anyag (két szövegsor a címblokkban) → a fejléc magasabb; a néző rugalmasan a maradékot kapja.
- `dvh`-t nem ismerő böngésző → `h-screen` (100vh) tartalék.
- 400 px-nél alacsonyabb maradék magasság (fekvő telefon) → a néző minimális magassága miatt oldalgörgetés marad (nem cél).
- 9–12. / 0. osztály → szürke címke (változatlan).

## Döntés

1. A PDF-oldal gyökere (betöltés, hiba, nincs PDF, normál nézet) explicit `text-foreground` színt kap, a fejléc
   `text-card-foreground`-ot — a szöveg színe a saját hátteréhez tartozó tokenből jön, nem a `body`-ból öröklődik.
2. A fejléc külön komponens (`client/src/pages/pdf-view-header.tsx`, `PdfViewHeader`): mobilon a bal blokk
   (Vissza + cím) teljes szélességű (`basis-full`), a gombsor a következő sorba törik és jobbra igazodik (`ml-auto`);
   `sm` felett a régi egysoros elrendezés marad (`sm:basis-0 sm:flex-1`).
3. Az oldal képernyő-magas oszlop (`h-screen h-dvh flex flex-col`; a `100vh` a tartalék, a `100dvh` felülírja, ahol
   támogatott), a néző területe `flex-1 min-h-0` — nincs a fejléc magasságára épülő `calc()`, így a leírás vagy a
   tördelés nem okoz túlcsordulást (review #689).

## Elfogadás (EARS)

- E1: a renderelt fejléc gyökerén `text-card-foreground` van, a címen nincs öröklött világos szín (statikus render).
- E2: a bal blokk mobilon `basis-full`, `sm` felett `sm:flex-1`; a gombsor `ml-auto` (statikus render).
- E3: élőben (Playwright, 390 px) a cím szélessége ≥ 200 px, a cím színe és a fejléc háttere közti kontraszt ≥ 4,5;
  asztalin (1366) a kontraszt ≥ 4,5 és a fejléc egy sorban marad.
- E5: AMIKOR a PDF-oldal betölt, AKKOR a gyökér `h-screen h-dvh flex flex-col`, a néző területe `flex-1 min-h-0`, és a
  forrásban nincs `calc(100vh-…)`/`calc(100dvh-…)` fejléc-levonás; minden oldalállapot saját `text-foreground` színt kap.
- E6: beolvadás ELŐTT a PR Vercel-előnézetén Playwright-mérés (1366 + 390): cím szélessége, kontraszt, oldal-túlcsordulás.
- E4: konzolhiba és 4xx/5xx nincs az oldalon (harmadik fél telemetriáját kivéve, azt a P-017 külön szelete kezeli).

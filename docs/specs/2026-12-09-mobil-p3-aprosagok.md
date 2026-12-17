# MOBIL-P3-APROSAGOK — négy apró mobil/szöveghiba (élő bejárás N3–N6, 2026-12-08)

Forrás: élő tanulói bejárás telefonméretben (MOBIL-TANULOUT-ELO, 390×844 és 360×640, Chromium + érintés-emuláció),
P3 leletek N3–N6.

## Probléma (mérve)

1. **N3 — nyelvtan a Feladatok bevezetőjében:** „A nem teljes pontos válaszokat egy mesterséges intelligencia is átnézi.”
   Minden lecke Feladatok fülén látszik, ha a döntőbíró be van kapcsolva (`LessonExperienceView.tsx` Feladatok-bevezető,
   `HtmlLessonTasks.tsx` bevezető). Helyesen: „nem teljesen pontos”.
2. **N5 — a főoldali kereső 12 px-es:** `input-search` `font-size: 12px` (mérve 360 és 390 px-en, `UserFileList.tsx`
   `text-xs`). iOS Safari a 16 px alatti beviteli mezőnél fókuszkor ránagyít, és a lap nagyítva marad.
3. **N6 — hat fülnél a ragadós fülsor 100 px magas 360×640-en:** a nyelvleckék (Kiejtés + Ismétlés fül) `nav.fusion-tabs`-a
   ≤480 px-en 3×2 rácsba tördel (`lesson-experience.css` és `lesson-design.css` `[data-tabs="6"]`), mért magasság 100 px =
   a látótér 15,6 %-a görgetés közben.
4. **N4 — ábrafelirat:** „A három rendhagyó igék párja” (3. o. angol, „I Built a Little Snowman”). Repóban nincs (sem fixture,
   sem sablon): csak az élő DB lecke-JSON-jában — lecke `c97b1d45-6236-4a41-8540-9e4721ff92f9` (v2, közzétett), tananyag
   `a26c14c0-e9e8-42a9-9cc5-c9e2294e9169`, mező `sections[5].blocks[2].caption`. Ez a PR NEM írja át (tartalom, a lecke-javító
   úton javítandó: „A három rendhagyó ige párja: …”).

## Megoldás

1. A két felhasználónak látható szövegben „teljes pontos” → „teljesen pontos” (a böngészős döntőbíró-teszt elvárt szövege is).
   A `shared/`, `server/` és a kódkommentek „teljes pontos (helyes) válasz” kifejezése szakkifejezés (= teljes pontszámú), nem
   látható — nem változik.
2. A kereső mobilon (<640 px) 16 px, asztalon marad a sűrű 12 px (`text-xs`). A szabály az `index.css` `.home-toolbar-search`
   blokkjában van, nem a komponens className-jében: a MOBIL-ERINTESI-CEL ág ugyanazt a className-sort írja át (git-ütközés
   lenne). A magasság a MOBIL-ERINTESI-CEL feladaté (külön ág), itt nem változik.
3. ≤480 px-en hat fülnél a fülsor EGY sor, vízszintesen görgethető (`display: flex; overflow-x: auto`; scroll-snap nélkül —
   a Chromium a programozott görgetést is a legközelebbi snap-pontra igazítja, és a kiválasztott fül félig kilógott),
   a fülek a tartalmuk szerint szélesek, az ikon a felirat mellett, a fül legalább 44 px magas → a fülsor ~54 px. Fülváltáskor
   (pl. a Tananyag „Kiejtés” belépőjéről) a kiválasztott fül a sávon belül látható helyre gördül.

## Nem-célok

- A kereső magassága / a chipek érintési célja (MOBIL-ERINTESI-CEL), a 4- és 5-fülös elrendezés, az asztali nézet.
- Az élő lecke tartalmának javítása (N4) — a fő session a lecke-javító úton végzi.
- A szakkifejezés („teljes pontos helyes válasz”) átírása a gyártó/pontozó kódban.

## Szélső esetek

- 320 px: a hat fül nem fér ki egy sorban — a sáv görgethető, a lap maga nem lóg ki vízszintesen.
- Fekvő telefon (max-height 480): marad a meglévő 44 px-es sor-elrendezés.
- Billentyűzetes fülváltás (nyilak): a kiválasztott fül a sávon belül látható helyre kerül.
- 4/5 fül: változatlan (a szabály csak `[data-tabs="6"]`-ra hat).

## EARS

- **R1:** A Feladatok-bevezető és a HTML-lecke szöveges feladatainak bevezetője a „nem teljesen pontos válaszokat” alakot
  mutatja; a „nem teljes pontos válaszokat” alak a kliens UI-szövegében nem fordul elő.
- **R2:** HA a kijelző 390×844 vagy 360×640, AKKOR a főoldali kereső számított betűmérete ≥ 16 px.
- **R3:** HA a lecke hat fület mutat és a kijelző 390×844, 360×640 vagy 320×740, AKKOR a fülsor egy sor, magassága ≤ 56 px,
  minden fül ≥ 44 px magas és ≥ 44 px széles, a lap nem görgethető vízszintesen, és minden fül a sávban elgörgetve teljesen
  a látótérbe hozható.
- **R4:** AMIKOR a tanuló olyan fülre vált, amely a sávban a látható részen kívül van, AKKOR a sáv úgy gördül, hogy a
  kiválasztott fül látható legyen.

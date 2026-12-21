# Illusztráció: a 4,5:1 alatti feliratszín igazítása elrejtés helyett (2026-12-07)

Feladat-DB: `ILLUSZTRACIO-KONTRASZT-REJTES`. Tulajdonosi döntés (űrlap 2026-12-07 19:00, szó szerint): „Igen, javítsd a színeket
4,5:1-ig, az ábra maradjon”. Előzmény: a `HALMAZ-ABRA-FELIRAT-ATFEDES` élő felmérése (960 publikált illusztrációból 17 hibás,
ebből 15 egyáltalán nem jelenik meg — a tanuló nem látja).

## Kiváltó ok (élő adat, csak olvasva, 2026-12-07)
- 15 publikált, modell által rajzolt illusztráció (8 lecke) fehér feliratot tesz a rajzoló-paletta közepes tónusú kitöltéseire:
  tégla `#b5651d` (fehérrel 4,34:1), víz `#3b82c4` (fehérrel 4,06:1), növény `#4f9d4a` (fehérrel 3,36:1).
- A megjelenítő (`IllustrationAnim`, `CardArt`) a kliensen UGYANAZZAL a tisztítóval (`sanitizeIllustration`) fut, mint a gyártás.
  A kontraszt-őr (`enforceIllustrationContrast`) a 4,5:1 alatti feliratot csak két szín közül javíthatja: sötét tinta `#0f172a`
  vagy fehér. E középtónusokon egyik sem éri el a 4,5-öt (`#b5651d`: fehér 4,34, tinta 4,13; `#3b82c4`: tinta 4,40), az utómérés
  (`illustrationTextProblems`) ezért az EGÉSZ ábrát elveti, a megjelenítő `null`-t ad.
- Számítás: a tinta (#0f172a, relatív fénysűrűség ≈ 0,0086) és a fehér metszéspontjában a legjobb elérhető arány ≈ 4,23:1; tiszta
  feketével / fehérrel ≈ 4,58:1. Tehát bármely átlátszatlan háttéren létezik ≥ 4,5:1-es szín, csak a két rögzített szín kevés.

## Cél
1. A MEGJELENÍTŐBEN (publikált adat nem íródik): ha a szigorú utómérés csak a feliratkontraszt miatt bukna, a 4,5:1 alatti felirat
   színe determinisztikusan igazodik — OKLCH-világosság léptetése a jobb kontrasztot adó vég (fekete / fehér) felé, a színezet (hue)
   megtartásával, a színdússág csak a színtérbe férésig csökken —, amíg a tényleges háttér ellenében ≥ 4,5:1 (WCAG AA normál szöveg).
   A meglévő szabály a nagy szöveget nem különbözteti meg (minden feliratra 4,5:1) — ez marad.
2. Ami már megfelel, változatlan: a ma is átmenő ábrák kimenete bájtra azonos (az igazítás csak a szigorú elutasítás helyett fut).
3. Ha az igazítás sem ad ≥ 4,5:1-et, vagy nem kontraszt az ok (pl. nem támogatott feliratpozíció), marad a mai viselkedés (az ábra
   nem jelenik meg), de a kliens naplózza (`console.warn`, az okokkal).
4. A gyártási (új ábrákra vonatkozó) szigorú szabály változatlan: `sanitizeIllustration` alapértelmezésben (szerver, paraméter-kapu,
   `visualParamProblems`) ugyanúgy elutasít — a modell továbbra is javítást kap. Ugyanaz az elv, mint a halmazábra-javításnál
   (bb28d3b5): a megjelenítő ne a gyártási szabályt alkalmazza a régi ábrákra.
5. Sötét és világos téma: az illusztráció saját, témától független papíron jelenik meg (`ILLUSTRATION_PAPER`, `currentColor` →
   papírtinta), így az igazított szín mindkét témában ugyanaz; ezt unit (mindkét téma-felülettel mérve) és E2E (`colorScheme`
   light/dark) is ellenőrzi.

## Nem-cél
- Élő adatbázis-írás, újragyártás, fizetős modellhívás.
- A rajzoló-paletta vagy a gyártási prompt módosítása (a modell a palettán fehér feliratot választ — a gyártási kapu ezt már most is
  visszadobja; ha kell, külön tétel).
- Nem-szöveges elemek (vonal, körvonal) 3:1-es szabálya — változatlan.

## Elfogadás
- RED → GREEN unit (`tests/illustration-contrast-display.test.ts`): a 15 élő eset (fixture: `shared/fixtures/illustration-contrast.ts`)
  ma elrejtve → megjelenítési módban látható, minden felirat ≥ 4,5:1 mindkét téma-felületen; gyártási módban továbbra is elutasítva;
  300 generált színpár: az eredmény ≥ 4,5:1, a színezet megmarad, a már megfelelő szín változatlan; generált ábrákon a ma átmenő
  kimenet bájtra azonos.
- Hibainjektálás a javítás commitja után (tiszta fán, visszaállítva): a teszt saját állításán bukik.
- Célzott E2E (`tests/illustration-contrast.spec.ts`, `?illustration-contrast=1`) 360 px-en, világos és sötét módban: az érintett
  leckék ábrái kirajzolódnak, minden felirat ≥ 4,5:1 a ténylegesen alatta lévő kitöltéshez.
- Élő előtte / utána mérés (csak olvasva, 0 USD) a 15 érintett ábrán és 50 véletlen illusztráción: a 15-ből 15 látható, ≥ 4,5:1;
  a mintán nincs regresszió. Számok a végrehajtási jegyzetben, képek a repón kívül (`D:/tmp/illusztracio-kontraszt/`).

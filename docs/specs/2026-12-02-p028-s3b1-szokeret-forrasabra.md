# P-028 S3b-1 — a forráshoz kötött ábra szövege nem számít a lecke szókeretébe

Feladat: `P-028-S3B1` (szülő: P-028). Forrás: `docs/specs/2026-11-18-tananyag-gyartas-minoseg-vegrehajtas.md` „S3b — Szókeret,
szerző, lektor, bank a forrástételekkel” 1. pont. Az S3b-t négy PR-ra bontjuk (S3b-1 szókeret, S3b-2 szerző + lektor, S3b-3 bank,
S3b-4 a fedettségi kapu élesítése); ez az első.

## Miért (diák-érték)

A lecke terjedelmi keretét (`lessonLengthBudget`) a program a Tananyag lap LÁTHATÓ szavaiból méri; túllépésnél egy rövidítő
fordulót kér a szerzőtől (`engine.ts` `shortenLesson`), ami a magyarázó prózát vágja. A forrás saját táblázata / szabálydoboza /
összehasonlító kártyája / döntési fája (a vizuális leltár tétele, `sourceVisualId`-val a leckében) adat, nem magyarázat: egy 300
szavas forrástábla ma 300 szóval kevesebb magyarázatot hagy a diáknak, vagy fölösleges (fizetős) rövidítő kört indít. A forrás
táblája ne szorítsa ki a tanítást.

## Viselkedés (EARS)

- **E1** — WHEN a lecke `animate` blokkja `table` / `ruleBox` / `compareCards` / `pictureCards` / `decisionTree` fajtájú ÉS a
  `sourceVisualId`-ja a futás leltárában létező tétel, THE szókeret-mérés SHALL a blokk szövegét kihagyni.
- **E2** — THE látható szószám (`visibleWords`) SHALL változatlanul mindent számolni; a kerethez mért szám külön mező
  (`budgetWords`, `measureLesson`).
- **E3** — IF a `sourceVisualId` nem létező tétel (a modell kitalálta), vagy a blokk nem a fenti öt fajta (pl. `example` a forrás
  feladatával, `illustration`), THEN a szöveg a keretbe számít (a kitalált azonosító nem kerülőút a keret alól).
- **E4** — WHILE a forrásvizuál-kapcsoló KI (üres leltár), THE mérés SHALL bájtra a mai számot adni; a rövidítő kérés szövege
  változatlan, ha nincs kihagyott szó.
- **E5** — WHEN 2000 + 300 szó (forrástábla) mellett a keret 2160, THE motor SHALL rövidítő fordulót NEM indítani, és
  `length_over_budget` jelzést nem adni.

## Nem cél

Szerző / lektor prompt (S3b-2), bank (S3b-3), kapu élesítése (S3b-4). A `lesson-metrics` többi mutatója változatlan.

## Elfogadás

- `tests/lesson-budget-words.test.ts` (új): E1–E4 tiszta függvényen + E5 a motoron (`STUDIO_SOURCE_VISUALS=on`, a térkép
  leltárában egy táblatétel).
- `tests/lesson-metrics.test.ts`, `tests/single-run-engine.test.ts` zöld; `npx tsc --noEmit -p .`, `npm run check:test`.

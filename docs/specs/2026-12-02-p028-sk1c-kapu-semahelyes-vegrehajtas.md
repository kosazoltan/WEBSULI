# P-028 SK1c — végrehajtás

Terv: docs/specs/2026-12-02-p028-sk1c-kapu-semahelyes.md

1. docs. 2. RED: `source/tests/source-coverage-schema.test.ts` (a hibás paraméterű tábla / fa ma „megjelent”). 3. Kód:
`whyNotShown` a fajtában illő blokkokból kiveszi a `sourceVisualProblems`-es ábrát. 4. `tests/source-coverage-gate.test.ts`
teljes futás (a meglévő elvárások közül a ki nem rajzolható blokkra mért régi hiány-ok változhat — a végrehajtási jegyzetben
tételesen), tsc, check:test, eslint, preflight.

## Eltérés a tervtől (mért ok)

- **`pictureCards` alsó határa 2 → 1** (`shared/lesson-visual-params.ts`). A forrásleltár képes tétele (`pictureCard`, 1–16 kártya)
  és a feladat képei (`exercise.pictures`) 1 elemesek is lehetnek (élő leltár 2026-12-02: 4 egyképes feladat; a szintetikus HM-fixtúra
  12 egykártyás tétele). A 2-es alsó határ miatt ezek SOHA nem jelenhettek meg a diáknak (a lejátszó elrejtette a blokkot), a kapu
  mégis „megjelent”-et mondott. Az SK1c után a kapu ezt helyesen hiánynak mérné — a valódi javítás az, hogy az egy kártya kirajzolható
  legyen. A megjelenítő (`PictureCardsAnim`) a kártyákat rácsban sorolja, egy kártyára is működik. Az S2b-1 V29 tesztje
  (`tests/lesson-tree-cards.test.ts`) ennek megfelelően: 1 kártya érvényes, 0 kártya hiba.
- A HM-fixtúra rajza (`SVG`) és a `source-coverage-gate.test.ts` `<svg/>` rajza nem ment át az illusztráció-tisztítón (nincs felirat)
  — a lejátszó ezeket sem rajzolta volna ki; feliratos rajzra cserélve.
- A `source-coverage-gate.test.ts` azon elvárásai, amelyek ki nem rajzolható bemenettel (üres fejléc, 120 karakternél hosszabb cella,
  `tone` nélküli szabálydoboz, `children` kulcsú fa, svg nélküli kártya) a régi hiány-okot rögzítették, az új okra („a hivatkozó ábra
  paraméterei hibásak”) változtak, illetve a bemenet érvényesre javult (`tone: "rule"`, ≤ 120 karakteres cella), ahol a teszt célja
  más volt (előtag-egyezés, többszörös hivatkozás).

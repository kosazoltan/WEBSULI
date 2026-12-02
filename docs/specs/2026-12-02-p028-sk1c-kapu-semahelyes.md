# P-028 SK1c — a fedettségi kapu csak a kirajzolható forrásábrát számolja megjelentnek

Feladat: `P-028-SK1C` (szülő: P-028). Forrás: `docs/specs/2026-11-18-tananyag-gyartas-minoseg-vegrehajtas.md` S3b fejléce —
„Teendő az S2a független review-jából (J9, SK1c) — a fedettségi kapu `enforce` élesítése ELŐTT kötelező”.

## Miért (diák-érték)

A forrás-fedettségi kapu (`server/studio/gates/source-coverage-gate.ts`) a `table` / `ruleBox` / `compareCards` / `pictureCards` /
`decisionTree` hivatkozó blokkjait engedékeny olvasóval (`readTableParams` …) méri. A lecke lejátszója (`LessonRuntime.tsx:323`)
viszont a `sourceVisualProblems(block)` szerint hibás paraméterű blokkot NEM rajzolja ki (pl. 21 soros tábla, ismeretlen kulcs,
4 szintű döntési fa). Így a kapu „megjelent”-et mond egy ábrára, amelyet a diák soha nem lát — a kapu élesítése (S3b-4) után
ez egy hiányos leckét engedne ki.

## Viselkedés (EARS)

- **C1** — WHEN egy tételre hivatkozó `animate` blokk a fenti öt fajta egyike ÉS `sourceVisualProblems(block)` nem üres, THE
  kapu SHALL a blokkot a hűségmérésből kihagyni (ugyanaz a döntés, mint a lejátszóé).
- **C2** — IF a tételre hivatkozó, fajtában illő blokkok mind ilyenek, THEN a hiány oka: „a hivatkozó ábra paraméterei hibásak — a
  lecke nem rajzolja ki (…első ok…)”.
- **C3** — Érvényes blokk mellett a hibás blokk nem rontja és nem javítja az ítéletet; a nem-ábra blokkok (`example` / `try` /
  `check`) és a többi ábrafajta változatlanul mérődnek.

## Mutációk (teszt)

21 soros tábla; ismeretlen kulcs a táblán; 4 szintű döntési fa; a szabálydoboz 9 pontja; érvényes párja mindegyiknek → megjelent.

## Nem cél

A kapu módja (`report` marad; az `enforce` az S3b-4). A forrásleltár fájának 4 szintje ↔ a megjelenítő 3 szintje: FOTERV-D3
(tulajdonosi döntés) — ez a szelet csak azt rögzíti, hogy a ki nem rajzolható fa nem „megjelent”.

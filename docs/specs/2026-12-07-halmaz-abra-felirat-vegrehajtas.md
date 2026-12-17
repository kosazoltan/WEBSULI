# HALMAZ-ABRA-FELIRAT-ATFEDES — végrehajtás

Terv: docs/specs/2026-12-07-halmaz-abra-felirat.md

## Lépések

1. Mérőeszköz + RED: `?visual-audit=1` és `?venn-long=1` mérőmód (`LessonRuntimeProbe.tsx`), közös mérőfüggvény
   (`source/tests/helpers/figure-label-geometry.ts`), felmérő (`source/tests/visual-label-audit.audit.ts`,
   `source/playwright.visual-audit.config.ts`), unit (`source/tests/venn-labels.test.ts`), E2E (`source/tests/venn-labels.spec.ts`),
   fixture (`source/shared/fixtures/venn-labels.ts`).
2. Kód: `source/client/src/lesson-runtime/blocks/venn-layout.ts` (tiszta elrendező), `VennAnim` átírása, `readVennParams`
   (`source/shared/lesson-visual-params.ts`).
3. Ellenőrzés: célzott unit + E2E helyben (nehez.sh), `npm run check`, `npm run check:test`, eslint a változott fájlokra,
   `git diff --check`, preflight; felmérés újra a javított kódra.

## Jegyzet

- Élő export (csak olvasva, `begin read only; … rollback;`): `D:/tmp/halmaz-abra/visuals-live.json` (2717 ábra, 274 lecke).
- Felmérés kimenete a repón kívül: `D:/tmp/halmaz-abra/{lista.md,lista.json,kepek/,utana/}`.

## Mérés / ellenőrzés (2026-12-07)

Élő felmérés (0 USD, csak olvasva; 274 publikált lecke, 2613 SVG/HTML-ábra — a 91 scene3d és 13 sourceImage nem felirat-ábra;
360 és 1366 px, valódi lecke-futtató; `tests/visual-label-audit.audit.ts`):

| fajta | ábra | hibás ELŐTTE | hibás UTÁNA |
|---|---|---|---|
| venn (halmazábra) | 66 | 21 (13 átfedés, 8 nem rajzolódott ki, 1 kilógás) — 19 lecke | 0 |
| barChart | 235 | 44 (26 átfedés, 18 nem rajzolódott ki, 8 kilógás) — 31 lecke | 0 |
| illustration (modell-SVG, lecke-adat) | 960 | 17 (15 elrejtve a kontraszt-őr miatt, 1 átfedés, 1 apró betű) | 17 → `ILLUSZTRACIO-KONTRASZT-REJTES`, `ABRA-EGYEB-FELIRAT` |
| numberLine | 243 | 3 | 3 → `ABRA-EGYEB-FELIRAT` |
| timeline | 184 | 2 (hiányzó `events` — adathiba) | 2 → `ABRA-EGYEB-FELIRAT` |
| labeledShape | 27 | 2 (csúcsbetű 10,8 px) | 2 → `ABRA-EGYEB-FELIRAT` |
| többi (process, cycle, table, …) | 1157 | 0 | 0 |
| **össz** | 2613 | **89** (61 lecke) | **24** (16 lecke) |

- A table / decisionTree első körben mért „HTML-kilógás” (24) a mérő hamis jelzése volt (képernyőolvasós `sr-only` szöveg és
  vízszintesen görgethető táblázat) — a mérő javítva, a fenti számok már ezzel készültek (előtte és utána ugyanaz a mérő).
- RED unit: `node --import tsx --test tests/venn-labels.test.ts` (régi rajzoló) → pass 0, fail 12; GREEN → pass 12, fail 0
  (6 halmaz + 5 oszlopdiagram valós legrosszabb eset + 300 generált halmazábra-eset).
- RED E2E (régi rajzoló, `playwright.cycle-labels.config.ts tests/venn-labels.spec.ts`, NEHEZ_KIZAR) → 2 failed („minden ábra
  kirajzolódik”: 3/11 hiányzott); GREEN (a teljes cycle-labels konfiguráció: körforgás + magyarázó ábrák + új spec) → 8 passed.
- Lista és képek: `D:/tmp/halmaz-abra/lista.{md,json}`, `kepek/` (előtte), `utana/` (utána).
- Próbahiba a javítás commitja után (tiszta munkafán, visszaállítva): a halmaznév oszlop-igazítása kivéve → unit fail 6/12
  (E2 „Nagy-Britannia” × „Királyság”); az oszlopfelirat-tördelés feltétele kivéve → fail 2/12.
- `npx tsc --noEmit -p .` → 0 hiba; `npm run check:test` → rc 0; eslint a változott fájlokra → tiszta; `git diff --check` → tiszta;
  célzott unit-csomag (venn-labels, lesson-visual-params, source-coverage-gate, studio-author-catalog, visual-kind-plan,
  cycle-layout, lesson-source-visual-kinds) → 94 pass, 0 fail.
- Külön tételek (a maradék 24 hibás ábra): `ILLUSZTRACIO-KONTRASZT-REJTES` (15 rejtett illusztráció, a kontraszt-őr 4,34–4,40:1-nél
  az egész ábrát elveti), `ABRA-EGYEB-FELIRAT` (számegyenes 3, timeline 2 adathiba, labeledShape 2 × 10,8 px, illusztráció 2).

# Végrehajtás: TGM S6c-2a — a négy leíratlan ábrafajta sávszínű megjelenítője

Terv: docs/specs/2026-11-29-tgm-s6c2a-sav-abrak.md

Ág: `feat/tgm-s6c2a-sav-abrak`, munkafa `.claude/worktrees/tgm-s6c2a` (a főágról). Feladat: P-030.

## Lépések

1. Docs-commit (ez a fájl + a terv).
2. RED: `tests/variety-visuals.test.ts` — L2 / L3 / L4 / szerep-tónus a tiszta logikán; a `ANIMATE_REGISTRY` négy fajtája
   `vv-figure`-t rajzol, kódba írt szín nélkül; a `.vv-*` CSS-szabályok hexa színt nem tartalmaznak; tűrés hibás paraméterre.
   `tests/variety-visuals.spec.ts` (böngészős, a `?kinds=1|max` mérőleckén, négy nézet).
3. Kód: `shared/variety-visual-layout.ts`, `client/src/lesson-runtime/blocks/variety-visuals.tsx`, `animate-blocks.tsx` (a négy régi
   megjelenítő helyett az új), `lesson-design.css` (`.vv-*`), `LessonRuntimeProbe.tsx` (`?kinds=`).
4. Ellenőrzés: `node --import tsx --test tests/variety-visuals.test.ts tests/lesson-tree-cards.test.ts tests/animate-try-kinds.test.ts`,
   `npx tsc --noEmit -p .`, `npm run check:test`, eslint az új fájlokon, `tests/no-lookbehind-client.test.ts`; böngészős mérés
   helyben a `variety-visuals.spec.ts`-sel.

## Eltérés a tervtől

- A régi S6c-v2 szóépítője tiszta betű-szórészekből összeolvasta az eredményt; a vak kör L2 lelete szerint ez hamis szót ad (magyar
  illeszkedés), ezért itt összeolvasás egyáltalán nincs — eredmény csak a modell `result` mezőjéből (a mező az S6c-2b szerződésében
  kerül a promptba).
- A tónusokat a meglévő `sv-tone-*` osztályok adják (a forrás-ábrák kontraszttal mért jelző-tokenjei), új tokenpár nem kell.

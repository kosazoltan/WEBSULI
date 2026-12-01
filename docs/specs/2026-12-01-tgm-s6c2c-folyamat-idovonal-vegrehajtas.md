# Végrehajtás: TGM S6c-2c — folyamat / idővonal új megjelenése jelölt leckén, kisfilm L5

Terv: docs/specs/2026-12-01-tgm-s6c2c-folyamat-idovonal.md

Ág: `feat/tgm-s6c2c-folyamat-idovonal`, munkafa `.claude/worktrees/p030s6c2c` (origin/main 2e5ca358). Feladat: P-030-S6C2C.

## Lépések

1. Docs-commit (terv + ez a fájl).
2. RED: `tests/variety-flow.test.ts` (renderToStaticMarkup): jelölt → `data-style="v2"`, számozott lépések / időpont; jelöletlen →
   a főágon rögzített markup bájtra; kisfilm-panel jelölt környezetben → régi DOM; kódba írt szín nincs az új megjelenítőben.
   `tests/variety-flow.spec.ts` (Playwright) a mérőleckén.
3. Kód: `blocks/variety-visuals.tsx` (két új megjelenítő), `blocks/animate-blocks.tsx` (választás), `clips/clip2-overlays.tsx`
   (`null` környezet a panelben), `lesson-design.css` (`.vv-steps`, `.vv-timeline`), `LessonRuntimeProbe.tsx` (`?flow=`).
4. Ellenőrzés: egységteszt, `tests/variety-visuals.test.ts`, a kisfilm-tesztek, tsc, check:test, eslint; helyi Playwright a
   `variety-flow.spec.ts`-re és a `variety-visuals.spec.ts`-re (`nehez.sh`), képernyőképek; preflight; lánc (`LANC_NO_MERGE=1`).

## Eltérés a tervtől

- A szülőterv a régi ág `variety-visuals.tsx` 134–169. sorát jelöli alapnak; a régi `TimelineVisual` 12 eseménynél, a
  `ProcessVisual` 8 lépésnél levágott — itt minden elem megjelenik (tartalom nem veszhet el), a hosszt a CSS tördeli.
- L5 megoldása: a kisfilm panelje (fix 16:9 magasság, `overflow: hidden`) a régi, tömör megjelenítőt kapja, nem az újat
  átméretezve — a panel magassága így a főágéval azonos marad.

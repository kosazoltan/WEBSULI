# TGM S6c-2b — a négy ábrafajta a gyártó promptjában (végrehajtás)

Terv: docs/specs/2026-11-29-tgm-s6c2b-abrak-prompt.md

Ág: `feat/tgm-s6c2b-abrak-prompt`. Munkafa: `.claude/worktrees/p030s6c2b`. Feladat-DB: P-030-S6C2B.

## Lépések

1. docs (ez a két fájl).
2. RED: `tests/variety-visual-advertising.test.ts` — B1, B2, B3, K1.
3. Kód: `shared/lesson-visual-params.ts` (sémák, példák, szerződés, `visualParamsContract(sourceVisuals, variety)`),
   `server/studio/step-io.ts` (a futás változatossági állapota a négy helyen; az ajánlósor leírása). A
   `tests/visual-kind-plan.test.ts` V23 BE-ága szándékosan változik (a BE prompt a szerződéssel bővül).
4. Futtatás: az új teszt + `visual-kind-plan`, `source-visual-advertising`, `source-visuals-flag`, `studio-author-catalog`,
   `lesson-visual-params`, a változatosságot BE-kapcsoló prompttesztek, `npm run check:test`, `tsc`, eslint a módosított fájlokon,
   `tests/no-lookbehind-client.test.ts`.

## Eltérés a tervtől

- Nincs (a séma külön táblája a tervben indokolva).

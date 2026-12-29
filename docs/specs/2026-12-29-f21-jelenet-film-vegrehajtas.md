# F21 — végrehajtás

1. `shared/film-scene.ts` (séma, idő, kapuk, szóillesztés), `shared/film-draw.ts` (rajz). Teszt: `film-scene.test.ts`.
2. Közös hangút kiemelve: `narrateSteps`, `storeNarration`, `meteredVoices` (`lesson-clips-code.ts`). Teszt: a meglévő kisfilmtesztek változatlanul.
3. `server/lesson-films-prompt.ts`, `server/lesson-films.ts`, `ClipDeps.direct`. Teszt: `lesson-films.test.ts`.
4. Bekötés: `makeAndStoreCodeClip(job.film)`, `runClipRound`, `LESSON_FILM`.
5. Lejátszó: `client/src/lesson-runtime/clips/film/`. Teszt: `lesson-film.spec.ts` (valódi böngésző, asztali és 360 px).
6. `touched-tests` → `gate:push` → külön ág. Összevonás és élesítés külön tulajdonosi engedéllyel.

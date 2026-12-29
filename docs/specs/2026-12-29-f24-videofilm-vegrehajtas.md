# F24 — végrehajtás

1. `shared/lesson-movie.ts`: séma, kapuk, kulcsjelenetek, lejátszási tempó. `servedClipSchema`: v2, v3, v5.
2. `ClipDeps.movie` és `makeVideo` (`lesson-clips-providers.ts`): két árszint, mért díj, képkockák az ellenőrzéshez, leállításvédelem.
3. `server/lesson-movies-prompt.ts`, `server/lesson-movies.ts`. Teszt: `lesson-movies.test.ts` (csonk szolgáltatókkal).
4. Bekötés: `makeAndStoreCodeClip(job.film)`, `lessonGetsFilms` (v5), költségnapló (`mediaUsd`), `scripts/ops/elo-proba.mjs`.
5. Lejátszó: `client/src/lesson-runtime/clips/movie/`. Teszt: `lesson-movie.spec.ts` (valódi böngésző, asztali és 360 px).
6. F21 rajzoló törlése. `touched-tests` → `gate:push` → külön ág. Összevonás és élesítés külön tulajdonosi engedéllyel.

Terv: `docs/specs/2026-11-30-kisfilm-kodbol-k2.md`

# Végrehajtás — KISFILM-KODBOL K2: kliens-lejátszó

1. Docs (terv + ez a jegyzet).
2. RED teszt-commit: `tests/code-clip-player.test.ts` (minden változatból teljes megjelenés, minden áttűnésnek recept, a vegyes lista
   szakaszai, a kiszolgált séma v2/v3), `tests/lesson-clips-code.spec.ts` (Playwright: három család WebGL-színpada, felirat,
   lépésváltás, lusta betöltés — a lejátszó-modul csak kattintásra kérődik —, vegyes lista, telefon `look=low`).
3. Kód: `client/src/lesson-runtime/clips/code/` (engine, worlds, visuals, look, fx, text, fonts, CodeClipPlayer + css),
   `clip-runs.ts`, `ClipContext.tsx` (lusta lejátszó, vegyes lista, kódos banner), `Clip2Player.tsx` (`onDone`), `useLessonClips.ts`
   (`servedClipSchema`), `shared/clip-scene.ts` (`servedClipSchema`, `isCodeClip`), `shared/lesson-clip.ts` (válasz-típus v2 | v3),
   `client/public/fonts/clip/` (Barlow Condensed 300/700, Titan One, Baloo 2 + OFL), `playwright.lesson-clips.config.ts` (testMatch).
4. Ellenőrzés: egyfájlos tesztek, Playwright (`CLIP_SHOTS=D:/tmp/kk2-shots`), vision-ellenőrzés egyedi képkockákon, `vite build`
   (a `CodeClipPlayer` külön csomagrész, a `three.module` csak dinamikusan), tsc, check:test, eslint, no-lookbehind-client.

## Eltérés a tervtől
- A HUD (szerepcímke, pöttyök, érmék, szintlépés) DOM-réteg a vászon fölött (élesebb, olcsóbb), nem WebGL-UI-színtér.
- A vision a filmes változat háttér nélküli címkéit kicsiben gyengén olvashatónak találta → kis display-szöveg félkövér, háttér
  nélküli skinnél sötét körvonal + árnyék.

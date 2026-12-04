# JATEK-WEBGL-HELYREALLITAS — végrehajtás

Terv: docs/specs/2026-12-03-jatek-webgl-helyreallitas.md

1. RED: `space-asteroid-play.spec.ts` (natív visszaállítás → magától újraépül), `brainrot-play.spec.ts` (visszaállítás → 3D),
   `scripts/qa/gate-e2e.test.mjs` (egy projekt, kifejezett SwiftShader).
2. Kód: `useThreeScene.ts` (`webglcontextrestored` → újraépítés), `SpaceAsteroidQuiz.tsx` (visszaállításkor új jelenet),
   `playwright.config.ts` (egy projekt, `--use-angle=swiftshader --enable-unsafe-swiftshader`).
3. Ellenőrzés: tsc, check:test, eslint; az érintett specek 10× sorban (1 munkás), majd teljes `gate:full`.
Mérőeszköz (nem kerül a repóba): önálló Playwright-próba friss böngészőkkel (lost/restored időpontok).

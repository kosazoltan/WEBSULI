Terv: `docs/specs/2026-12-01-jatek-aprohibak.md`

# Játék-apróhibák (G-4) — végrehajtás

1. RED: `client/src/game-engine/game-test-hooks.ts` (`GameForcePatch.raiderAt`), `client/src/lib/speedMath/core.ts`
   (`forceRaiderAt(nx, ny)` teszt-kampó, a játékmenet nem hívja), `client/src/pages/SpeedQuizMath.tsx` (a `forceState` kezeli);
   `tests/speed-math-play.spec.ts`: „#111” eset — a jó drón közepére fosztogató, majd valódi érintés a drón közepére → válasz.
   Mérés a javítás előtt: bukik (a lenyomás lövés lett, `questionsAnswered` nem nő).
2. GREEN: `SpeedQuizMath.tsx` — a drón `pointerTapHandlers`-éből az `onDown: raiderUnderFinger` kikerül (a segéd és a
   `RAIDER_CORE_PX` is, ha más nem használja).
3. #141: `tests/brainrot-sim.test.ts` `returnCapReached` kommentje.
4. Ellenőrzés: `speed-math-play.spec.ts` teljes, `npx tsc --noEmit -p .`, `npm run check:test`, eslint a változott fájlokra, preflight.

Állapot: folyamatban.

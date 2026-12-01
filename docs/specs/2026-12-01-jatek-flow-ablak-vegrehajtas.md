# Flow a burkolt ablakkal (G-5, #134) — végrehajtás

Terv: docs/specs/2026-12-01-jatek-flow-ablak.md

1. RED: `tests/game-flow-paced-window.test.ts` (Brain Rot + Szólétra burkoló, valódi director).
2. Javítás: `questionDirector.ts` (`pace?` + `finish()` flow-jel), `lib/brainRot/pacing.ts`, `lib/wordLadder/pacing.ts`.
3. Ellenőrzés: az új teszt + `brainrot-pacing`, `word-ladder-pacing`, `game-question-director*` tesztek, tsc, check:test, eslint.

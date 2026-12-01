# Végrehajtás: kisfilm — nincs bemutatkozás

Terv: docs/specs/2026-11-29-kisfilm-nincs-bemutatkozas.md

1. `shared/lesson-clip.ts`: `CLIP_SELF_INTRO` + ellenőrzés a `clipDraftProblems`-ben.
2. `server/lesson-clips.ts`: közös promptszabály.
3. Teszt: `tests/lesson-clip.test.ts` (régi kódon 14/1, javítva 61/0 a kapcsolódó csomaggal), tsc 0.

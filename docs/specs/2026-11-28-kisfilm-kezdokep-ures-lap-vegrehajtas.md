# Kisfilm üres lap — végrehajtás

Terv: docs/specs/2026-11-28-kisfilm-kezdokep-ures-lap.md

1. RED: `tests/clip-style.test.ts` — írásos tárgyú leírás → `CLIP_BLANK_SURFACES` a promptban; más jelenet / „booth” → nincs.
2. `shared/clip-style.ts`: `CLIP_WRITING_OBJECT` (szóhatáros minta), `CLIP_BLANK_SURFACES`, a `clipImagePrompt` hozzáfűzi.
3. Ellenőrzés: a kisfilm-tesztek (83/0), tsc 0. Élő igazolás: a következő gyártások `lesson_clips` failed aránya és a Render-napló
   „text: true” sorai (előtte 11 / ~79 seedance-2.0-mini fejezet).

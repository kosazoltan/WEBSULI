# Végrehajtás: kisfilm memóriaőr határ

Terv: docs/specs/2026-11-29-kisfilm-memoriaor-hatar.md

1. `source/server/lesson-clips.ts`: `CLIP_RSS_LIMIT_BYTES = 512 MB`, mért indoklással.
2. `source/tests/lesson-clip-worker.test.ts`: plató- és költségvetés-teszt (régi kódon 39/1, javítva 40/0).
3. Élő ellenőrzés: Render-napló kör-sora a deploy után.

# Kézzel írt lecke feltöltése – végrehajtás

Terv: docs/specs/2026-12-28-tananyag-f19-kezi-lecke.md · Ág: `tananyag/f19-kezi-lecke` (az F18-ra épül)

1. **`tests/hand-lesson-db.integration.ts`:** H1–H3; bejegyzés a párhuzamos futtatóba.
2. **`server/studio/hand-lesson.ts`, `pipeline-store.ts`:** ellenőrzés, térkép, lecke, közzététel, takarítás hibánál.
3. **`scripts/content-fix/publish-hand-lesson.mts`:** `--dry` és éles futás; engedély a `s7-workflow-guard` listában.
4. **Ellenőrzés:** `gate:push`; a 10. osztályos lecke próbafuttatása eldobható adatbázison.

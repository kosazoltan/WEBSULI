# KISFILM-KLIP-HANG-TAROLAS — végrehajtás

Terv: docs/specs/2026-12-06-kisfilm-klip-hang-tarolas.md

## Lépések

1. RED: `source/tests/kisfilm-klip-hang-tarolas.test.ts` — `shared/clip-voice.ts` (formátum, értelmezés, `clipVoiceSatisfies`),
   a kódos és a videós fejezet `voice` eredménye csonkolt hangszolgáltatóval (egy hang, egységesített tartalék, hang nélkül
   NULL), `makeAndStoreCodeClip` a `voice`-t a sorba írja (sikertelen: NULL), az Aoede-áthangoló szűrője
   (`revoiceTodo`), a napló-elemző (`scripts/kisfilm-klip-hang-lib.ts`) eseményei és egyeztetése.
2. Kód: migráció `0052_lesson_clip_voice.sql`, `shared/schema.ts` oszlop, `server/lesson-clips-db.ts` (upsert + rows),
   `server/lesson-clips-providers.ts` (`ttsVoice` a bájtokon), `server/lesson-clips-voice.ts` (rögzítő + összegző),
   `server/lesson-clips.ts` / `server/lesson-clips-code.ts` (eredmény `voice`, upsert), `scripts/kisfilm-ujrahang.mts` (szűrés,
   írás), `scripts/kisfilm-klip-hang-backfill.mts` (+ lib) egyszeri dry-run.
3. Ellenőrzés: egyfájlos tesztek (új + `lesson-clips-code`, `lesson-clip-gemini-hang`, `lesson-clip-worker`), `npm run check`,
   `npm run check:test` (nehez.sh), eslint a változott fájlokra; `git merge-tree` a defr és a #837 ággal; backfill dry-run az élő
   DB-n (csak olvasás); preflight; lánc (generálva, sorba a fő session teszi).

## Eltérés a tervtől

Nincs.

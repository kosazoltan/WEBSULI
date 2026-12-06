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

- Az Aoede-áthangoló a célhang (`gemini/Aoede`) mellett a tulajdonos választotta ElevenLabs-hangokat (`OWNER_CHOSEN_VOICES`:
  Vera, Csaba — döntés 12-02; 12-05: a kész kisfilmek maradnak) is kihagyja: a dry-run szerint 472 meghatározható kisfilm
  ElevenLabs-hangú, ezeket a régi szűrés Aoede-re hangolta volna.
- Az áthangoló a hangot a soron állítja (`row.voice = result.voice`), hogy a #837 `producer` upsert-sorával ne ütközzön.

## Eredmény

- Backfill dry-run (élő DB, csak olvasás, 52 naplófájl, 2400 kész fejezet-esemény): 2338 kész kisfilm (kódos 2019, videós 319);
  kitölthető 1931 — `openai/nova` 1456, `elevenlabs/Csaba` 277, `elevenlabs/Vera` 195, `gemini/Aoede` 3; ismeretlen 407
  (406 nincs helyi napló — szerveren gyártott / régi videós; 1 vegyes hang). Döntések: `D:/tmp/kisfilm-klip-hang/backfill-dry.json`.
- `git merge-tree`: a defr ággal ütközésmentes; a #837-tel csak a `lesson-clips-db.ts` upsert oszloplistája ütközik (unió).
- Élesítés: 0052 tulajdonosi jóváhagyás → merge → deploy → `--write` a backfillel (a fő session indítja).

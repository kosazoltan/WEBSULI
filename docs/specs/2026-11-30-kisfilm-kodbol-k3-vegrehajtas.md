Terv: `docs/specs/2026-11-30-kisfilm-kodbol-k3.md`

# Végrehajtás — KISFILM-KODBOL K3: szerveres kódos gyártás

1. Docs (terv + ez).
2. RED: `tests/lesson-clips-code.test.ts` (kapcsoló + hibrid tárgyak, fejezet → v3 hanggal / hosszal / szóidővel, javító kör és a
   futtatható mező elutasítása, 75 s plafon, tempó + szóidő-skálázás, runClipRound code módban a kész videós érintetlen és v2 + v3
   kiszolgálva, clipTodo kódos / videós esély, forgatókönyv-utasítás, whisper-szóidő szűrés); `tests/clip-scene.test.ts` plafon.
3. Kód: `server/lesson-clips-code.ts` (új), `server/lesson-clips.ts` (servedClipSchema, clipTodo `code`, runClipRound `genMode`,
   `makeAndStoreCodeClip`, `ClipDeps.timings/tempo`), `server/lesson-clips-providers.ts` (whisper-1 szóidő, tempó),
   `server/lesson-clips-tts.ts` (`mp3Tempo`, közös ffmpeg-átalakító), `server/lesson-clips-db.ts` (`CLIP_DB_READ_WRITE`),
   `server/index.ts` (szövegmodell neve), `shared/clip-scene.ts` (plafonok), `scripts/kisfilm-kod-potlas.mts` (új).
4. Ellenőrzés: egyfájlos tesztek, tsc, check:test, eslint; élő DB száraz futás (`--all --dry`: 231 lecke / 2014 fejezet vár);
   valódi szolgáltatós próba egy fejezeten (lásd a terv „Mérés” szakaszát).

## Eltérés a tervtől
- A karakterplafon csökkent (play 620, studio 800, cinema 800; lépésenként 100 / 130 / 140) — mérve 88 s lett az 1000 karakteres.
- A kódos sor `model` mezője `code:<szövegmodell>`.

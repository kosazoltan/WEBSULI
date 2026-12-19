# KISFILM-NYELVI-SZEGMENS-OSSZEVONAS — végrehajtás

Terv: docs/specs/2026-12-12-kisfilm-nyelvi-szegmens-osszevonas.md

1. RED: `source/tests/lesson-clip-nyelvi-nativ-hang.test.ts` — a csak írásjellel elválasztott azonos nyelvű szegmensek egy natív
   hívás; az összefűzés minden része `trim: true`; `MP3_CONCAT_ARGS` `silenceremove` + `areverse` a vágott részre.
2. Kód: `server/lesson-clips-lang.ts` (`nativeSegmentSpeech` összevonás + trim), `server/lesson-clips-tts.ts` (`Mp3Part.trim`).
3. Ellenőrzés: célzott tesztek, nyelvkapu-tesztek, typecheck; 3 helyi minta meghallgatásra; lánc.

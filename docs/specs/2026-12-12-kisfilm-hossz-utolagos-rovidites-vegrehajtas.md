# KISFILM-HOSSZ-UTOLAGOS-ROVIDITES — végrehajtás

Terv: docs/specs/2026-12-12-kisfilm-hossz-utolagos-rovidites.md

1. RED: `source/tests/kisfilm-hossz-utolagos.test.ts` — a hang után 75 s fölötti kódos kisfilm egyszer rövidül és újra hangosodik
   (két hangkör számolva), a használhatatlan rövidítés megtartja a 75 s-os hibát, legfeljebb egy újrapróba.
2. Kód: `source/server/lesson-clips-code.ts` — `CodeClipOpts` (`shortenChat`, `lengthRetry`), a `makeChapterCodeClip` végén a
   tempó utáni hossz mérése → `shortenCodeSays` → egy újrahangosító kör (`lengthRetry: false`), összegzett statisztika;
   `revoiceCodeClip` a valódi szövegmodellt adja `shortenChat`-ként.
3. Ellenőrzés: célzott teszt, a lesson-clips / lesson-clips-code tesztjei, typecheck, lánc; utána a 25 kisfilm élő újrahangja
   (tulajdonosi döntés 12-12, ~5 USD a 40-es keretből), majd a pótlás 3. köre 10 USD-s plafonnal.
4. Kiegészítés (tulajdonosi döntés 12-12 20:1x): RED `source/tests/clip-scene.test.ts` — nyelvi kisfilm 90 s-ig érvényes, 90 s fölött
   nem, a nem nyelvi marad 75 s; kód: `shared/clip-scene.ts` (`totalMsLang`, `codeClipMaxMs`), `server/lesson-clips-code.ts` küszöb.
5. Kiegészítés 2 (#394): RED `clip-scene.test.ts` — 110 s-ig érvényes minden kisfilm, fölötte nem; `kisfilm-hossz-utolagos.test.ts`
   a 110 s fölötti esetre; kód: `shared/clip-scene.ts` `totalMs = 110_000`, `codeClipMaxMs` egységes; utána a 3 maradék újrahangja.

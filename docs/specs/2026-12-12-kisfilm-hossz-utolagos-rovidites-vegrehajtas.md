# KISFILM-HOSSZ-UTOLAGOS-ROVIDITES — végrehajtás

Terv: docs/specs/2026-12-12-kisfilm-hossz-utolagos-rovidites.md

1. RED: `source/tests/kisfilm-hossz-utolagos.test.ts` — a hang után 75 s fölötti kódos kisfilm egyszer rövidül és újra hangosodik
   (két hangkör számolva), a használhatatlan rövidítés megtartja a 75 s-os hibát, legfeljebb egy újrapróba.
2. Kód: `source/server/lesson-clips-code.ts` — `CodeClipOpts` (`shortenChat`, `lengthRetry`), a `makeChapterCodeClip` végén a
   tempó utáni hossz mérése → `shortenCodeSays` → egy újrahangosító kör (`lengthRetry: false`), összegzett statisztika;
   `revoiceCodeClip` a valódi szövegmodellt adja `shortenChat`-ként.
3. Ellenőrzés: célzott teszt, a lesson-clips / lesson-clips-code tesztjei, typecheck, lánc; utána a 25 kisfilm élő újrahangja
   (tulajdonosi döntés 12-12, ~5 USD a 40-es keretből), majd a pótlás 3. köre 10 USD-s plafonnal.

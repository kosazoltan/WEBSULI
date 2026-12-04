# P-033 SK5c — végrehajtás

Terv: docs/specs/2026-12-02-p033-sk5c-kiegeszitos-hely.md

1. docs. 2. RED: `source/tests/release-gate-blanks.test.ts` (K1 bukik a mai `BLANK_KEYS` mellett). 3. Kód:
`server/studio/gates/release-gate.ts` `BLANK_KEYS` bővítése (`problem`, `options[N]`). 4. Célzott tesztek, tsc, check:test,
eslint, preflight; élő újramérés csak olvasva (a csak-`___` miatt bukó leckék száma 23 → 0).

## Eltérés a tervtől

Az SK5 terve a mutációs táblákat a `*.mutations.ts`-be teszi (SK5a, PR #777, még nem a mainen); a mutációk itt a saját
tesztfájlban élnek — a #777 beolvadása után a release mutációs táblájába átvehetők (nem kötelező).

# K5d — végrehajtás

Terv: docs/specs/2026-12-01-k5d-advisory-lock.md

## Lépések

1. RED: `source/tests/db-advisory-lock.test.ts` — egységteszt álkapcsolattal (pooler-csupaszítás, szám/szöveg kulcs, try-mód
   null + lezárás, dobáskor feloldás + lezárás, kapcsolathiba → abort) + hatókör-őr a `server/` fájlokra.
2. Kód: `server/db-advisory-lock.ts` (a `clipLockUrl` ide költözik `directDbUrl` néven); `lesson-clips-db.ts`,
   `lesson-covers.ts`, `routes.ts` átállítása; `lesson-clips-lock-url.ts` törölve, `clip-lock-url.test.ts` az új modulra mutat.
3. Ellenőrzés: egyfájlos tesztek, `tsc`, `check:test`, eslint; lánc.

## Eltérés a tervtől

Nincs.

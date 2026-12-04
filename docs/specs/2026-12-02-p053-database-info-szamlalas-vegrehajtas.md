# Végrehajtási jegyzet — P-053-A database/info számlálás

Terv: docs/specs/2026-12-02-p053-database-info-szamlalas.md

## Lépések

1. Mérés (terv): a handler a teljes `users` táblát és a leckelistát olvassa a két számhoz.
2. RED: `source/tests/admin-db-info.test.ts` (a modul hiányzik).
3. Kód: `admin-db-info.ts` + bekötés `count(*)`-tal.

## Mérések

- RED (`7c71d98b`): `node --import tsx --test tests/admin-db-info.test.ts` → `ERR_MODULE_NOT_FOUND …/server/admin-db-info`.
- Kód után: a teszt 3/3 pass; `npx tsc --noEmit -p .` → 0; `npm run check:test` → 0; eslint a három fájlra → tiszta.

## Eltérés a tervtől

- Nincs.

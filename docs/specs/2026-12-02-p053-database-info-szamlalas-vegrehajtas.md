# Végrehajtási jegyzet — P-053-A database/info számlálás

Terv: docs/specs/2026-12-02-p053-database-info-szamlalas.md

## Lépések

1. Mérés (terv): a handler a teljes `users` táblát és a leckelistát olvassa a két számhoz.
2. RED: `source/tests/admin-db-info.test.ts` (a modul hiányzik).
3. Kód: `admin-db-info.ts` + bekötés `count(*)`-tal.

## Mérések

- (kitöltve a RED / kód commit után)

## Eltérés a tervtől

- Nincs.

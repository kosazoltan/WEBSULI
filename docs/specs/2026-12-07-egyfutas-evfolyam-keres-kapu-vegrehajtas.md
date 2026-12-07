# EGYFUTAS-EVFOLYAM-KERES-KAPU — végrehajtás

Terv: docs/specs/2026-12-07-egyfutas-evfolyam-keres-kapu.md

## Lépések

1. RED: `source/tests/single-run-requested-grade.test.ts` — a mért esetek („2. osztályos …”, „7.-eseknek”, évfolyam nélkül,
   meglévő eltérő térkép, eltérő szerzői `classroom`) a forgatókönyves modellel (0 USD, fizetős hívás nélkül).
2. Kód: `source/server/studio/source-corrections.ts` (`explicitClassroomOf`: `N.-eseknek` alak),
   `source/server/studio/single-run/engine.ts` (forrás-állomás javít, meglévő térképnél megáll, végkapu javít).
3. Ellenőrzés: célzott unit (az új + `single-run-engine`, `owner-instructions-repair`, `audit-2026-09-24`), `npx tsc`,
   `npm run check:test` (nehez.sh), eslint a változott fájlokra, preflight.

## Jegyzet

- Nincs promptváltozás → a `production-prompt-fingerprint` lenyomatok változatlanok.
- Nincs migráció, nincs DB-írás, nincs élő hívás.

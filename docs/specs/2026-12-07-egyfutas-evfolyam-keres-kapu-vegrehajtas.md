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

## Mérés / ellenőrzés (2026-12-07)

- RED (c8e724b6): `node --import tsx --test tests/single-run-requested-grade.test.ts` → 6 fail / 2 pass („7.-eseknek” → undefined;
  2. osztályos kérés + modell 3 → térkép 3; meglévő 3-as térkép nem állt meg; a szerző 7-ese ment ki a kért 2 helyett).
- GREEN (1bc2bd93): ugyanez → 8 pass, 0 fail; `owner-instructions-repair`, `audit-2026-09-24`, `owner-request-injection` → zöld.
- Érintett készlet (32 fájl: `single-run/engine`, `source-corrections`, prompt-lenyomat segéd; nehez.sh) → 413 pass, 0 fail.
- Hibainjektálás a fix commit után (másolat/visszaállítás, a fa utána tiszta): forrás-állomás felülírás nélkül → 3 fail;
  térkép-megállás nélkül → 1 fail; végkapu felülírás nélkül → 2 fail.
- preflight (lint gyors mód: `npm run check`, `npm run check:test`, eslint, three-phase, PR-leírás) → ZÖLD.
- Nem futott: E2E (csak szerveroldali motorváltozás, felület/útvonal nem változott).

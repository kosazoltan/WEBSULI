# Végrehajtás: P-054 J10 (1. lépés) — megőrzési leltár

Terv: docs/specs/2026-12-02-or-j10-megorzesi-leltar.md

Ág: `feat/or-j10-megorzesi-leltar`, munkafa `.claude/worktrees/orj10` (origin/main).

## Lépések
1. Docs-commit (terv + ez a fájl).
2. RED: `source/tests/retention-lib.test.ts` — a még nem létező `scripts/measure/retention-lib.ts`-re.
3. Kód: `retention-lib.ts`, `db-retention-inventory.mts`.
4. Ellenőrzés: célzott teszt, tsc, check:test, eslint; élő futás CSAK OLVASVA (`withReadOnlyDb`, a DATABASE_URL csak erre a
   folyamatra: `D:/tmp/withlivedb.sh`), a kimenet `docs/measurements/2026-12-02-db-retention.json`.
5. Preflight, lánc (`LANC_NO_MERGE=1`).

## Következő lépés (új tétel)
J10 2. lépés: éjszakai invariáns-söprés + a leltár „nő-szabály-nélkül” tábláira megőrzési döntés (tulajdonosi űrlap).

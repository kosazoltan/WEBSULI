# Végrehajtás: P-054 J7 — éles írásőr

Terv: docs/specs/2026-12-02-or-j7-eles-irasor.md

Ág: `feat/or-j7-eles-irasor`, munkafa `.claude/worktrees/orj7` (origin/main).

## Lépések
1. Docs-commit (terv + ez a fájl).
2. RED: `source/tests/prod-write-guard.test.ts` — a még nem létező `scripts/lib/prod-write-guard.ts`-re.
3. Kód: `source/scripts/lib/prod-write-guard.ts`; bekötés `scripts/lib/read-only-db.ts` `withWriteTransaction`.
4. Ellenőrzés: célzott tesztek (`prod-write-guard`, `read-only-db-snapshot`), tsc, check:test, eslint; száraz próba: egy író
   szkript (`catalog/refresh-outcomes.mts --write`) nem létező távoli címmel token nélkül → elutasítás kapcsolódás előtt.
5. Preflight, lánc (`LANC_NO_MERGE=1`).

## Üzemeltetési változás (a merge után)
Éles írás a fenti szkriptekkel ezután: `WEBSULI_PROD_WRITE=<szkriptnév>@<mai nap> npx tsx scripts/... --write`.

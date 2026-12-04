# Végrehajtás: P-054 J5 — borító-újrapróba tartós számlálója

Terv: docs/specs/2026-12-02-or-j5-borito-tartos-szamlalo.md

Ág: `feat/or-j5-borito-tartos-szamlalo`, munkafa `.claude/worktrees/orj5` (origin/main).

## Lépések
1. Docs-commit (terv + ez a fájl).
2. RED: `source/tests/lesson-cover-failures.test.ts` (a `MAX_COVER_FAILURES` export és a tartós kihagyás még hiányzik).
3. Kód: `source/migrations/0050_lesson_cover_failures.sql`, `source/server/lesson-covers.ts` (CoverStore + coverRoundLocked + db-tároló).
4. Ellenőrzés: célzott tesztek (`lesson-cover-failures`, `lesson-cover-auto`), tsc, check:test, eslint; száraz próba: a migráció
   és a db-tároló SQL-je eldobható Postgresen (docker), éles DB nélkül.
5. Preflight, lánc (`LANC_NO_MERGE=1`).

## Kockázat / tudnivaló a merge-hez
A migráció a központi deploykor fut az éles DB-n (additív `CREATE TABLE IF NOT EXISTS`, adat nem változik).

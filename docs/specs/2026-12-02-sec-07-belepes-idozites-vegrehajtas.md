# SEC-07 végrehajtás

Terv: docs/specs/2026-12-02-sec-07-belepes-idozites.md

1. RED: `tests/password-check.test.ts`.
2. Kód: `server/lib/password-check.ts`, `server/auth.ts` LocalStrategy.
3. Ellenőrzés: célzott teszt + admin-access-source-guard, tsc, check:test, eslint, preflight.

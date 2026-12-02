# SEC-04b-4 végrehajtás

Terv: docs/specs/2026-12-02-sec-04b-zod4.md

1. RED: `tests/sec-04b-zod4.test.ts` (lock-padló: minden zod ≥ 4.6.7).
2. Kód: `package.json` / `package-lock.json` (zod 4.6.7, drizzle-zod 0.8.3, zod-validation-error 5, @hookform/resolvers 5),
   az API-törések javítása (spec 1–5. pont).
3. Ellenőrzés: saját `node_modules` (`npm ci`, NEM junction), tsc, check:test, teljes `npm test` (nehez.sh), build, eslint,
   `npm audit --omit=dev`, preflight, lánc.

# SEC-04b-2 végrehajtás

Terv: docs/specs/2026-12-02-sec-04b-nodemailer-10.md

1. RED: `tests/sec-04b-nodemailer.test.ts` (lock-padló 10.6.2 + streamTransport-küldés + gmail feloldás).
2. Kód: `package.json` (`nodemailer ^10.6.2`, `@types/nodemailer` ki), `package-lock.json`.
3. Ellenőrzés: saját `node_modules` (`npm ci`) a munkafában (NEM junction), tsc, check:test, eslint, a levél-tesztek,
   `npm audit --omit=dev`, preflight, lánc.

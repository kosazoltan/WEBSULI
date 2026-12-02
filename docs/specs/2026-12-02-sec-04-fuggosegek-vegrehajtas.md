# SEC-04 végrehajtás

Terv: docs/specs/2026-12-02-sec-04-fuggosegek.md

1. RED: `tests/dependency-cve-floor.test.ts` (a lockfájl verzió-padlói).
2. Kód: `package-lock.json` (`npm audit fix --package-lock-only`), `package.json` (`ws` ^8.23.1).
3. Ellenőrzés: saját `node_modules` (`npm ci`) a munkafában, tsc, teljes `npm test`, build, preflight.

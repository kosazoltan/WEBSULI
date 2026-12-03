# SEC-04b-1 végrehajtás

Terv: docs/specs/2026-12-02-sec-04b-ws-override.md

1. RED: `tests/sec-04b-ws-override.test.ts` (az engine.io-client `ws`-e ≥ 8.23.1 + override jelen).
2. Kód: `package.json` `overrides.engine.io-client.ws = ^8.23.1`, `package-lock.json` (`npm install --package-lock-only`).
3. Ellenőrzés: saját `node_modules` (`npm ci`) a munkafában (NEM junction), `tests/rt-gateway.test.ts`, tsc, check:test,
   `npm audit --omit=dev`, preflight, lánc.

# SEC-08 végrehajtás

Terv: docs/specs/2026-12-02-sec-08-hibauzenet.md

1. RED: `tests/error-response.test.ts`.
2. Kód: `server/lib/error-response.ts`, `server/index.ts`.
3. Ellenőrzés: célzott + őr-tesztek (`D:/tmp/secaudit/precheck.sh`), tsc, check:test, eslint, preflight.

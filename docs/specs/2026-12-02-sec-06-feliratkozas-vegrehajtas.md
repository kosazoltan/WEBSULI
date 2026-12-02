# SEC-06 végrehajtás

Terv: docs/specs/2026-12-02-sec-06-feliratkozas.md

1. RED: `tests/subscribe-email.test.ts` (HTTP: új vs. duplikált cím azonos válasz; bemenet-ellenőrzés; DB-hiba 500).
2. Kód: `server/subscribe-email.ts` (`createSubscribeEmailHandler`), `server/routes.ts` bekötés.
3. Ellenőrzés: célzott teszt, tsc, check:test, eslint, preflight.

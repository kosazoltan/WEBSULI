# SEC-03 végrehajtás

Terv: docs/specs/2026-12-02-sec-03-dontobiro-ip-napi.md

1. RED: `tests/arbiter-ip-limits.test.ts` — invariáns (IP-napi ≤ globális 10%), HTTP-próba a napi korlátra, bekötés az index.ts-ben.
2. Kód: `server/arbiter/limits.ts` (`ARBITER_IP_LIMITS`, `createArbiterLimiters`), `server/index.ts` bekötés.
3. Ellenőrzés: célzott teszt, tsc, check:test, eslint, preflight.

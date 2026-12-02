# P-054 J8b — végrehajtási jegyzet

Terv: docs/specs/2026-12-02-or-j8b-push-bongeszo-e2e.md

1. docs (terv + mért spike).
2. RED: `tests/push-endpoint.test.ts` (e2e-módú extra gazda) + `tests/push-subscribe-browser.spec.ts` (a feliratkozás 400-at kap).
3. Kód: `server/lib/push-endpoint.ts`, `playwright.config.ts`.
4. Ellenőrzés: célzott node-teszt, a böngészős spec helyben (`nehez.sh`, eldobható DB), tsc, check:test, eslint, preflight.

Függés: #791 (az ág arról indul). Eltérés a tervtől: a valódi push-fogadás helyett CDP `deliverPushMessage` (mért ok a tervben).

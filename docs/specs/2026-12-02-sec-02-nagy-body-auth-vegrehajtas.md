# SEC-02 végrehajtás

Terv: docs/specs/2026-12-02-sec-02-nagy-body-auth.md

1. RED: `tests/body-limits.test.ts` — hamis sütivel, nem admin kérésre a nagy parser nem választható; valódi HTTP-próba
   (express, a két szakasz) 2 MB-os testtel: nem admin → 413, admin → feldolgozva.
2. Kód: `server/lib/body-limits.ts` (`isLargeBodyRoute`, `needsLargeBody(req, isAdmin)`, `createBodyParsers`),
   `server/index.ts` (korai szakasz), `server/app-routes.ts` (késői szakasz a `setupAuth` után).
3. Ellenőrzés: célzott tesztek, `npx tsc --noEmit -p .`, `npm run check:test`, eslint, preflight.

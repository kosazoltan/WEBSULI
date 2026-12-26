# P-018 többjátékos hibanapló — végrehajtási jegyzet

Terv: docs/specs/2026-12-02-p018-mp-hibanaplo.md

1. docs: terv (E1–E8) + ez a jegyzet.
2. RED: `source/tests/mp-error-log.test.ts` — a modul hiánya miatt bukik.
3. Kód: `server/realtime/mp-error-log.ts` (osztályozás, összesítő, pg-író, összesítő-lekérdezés), `metrics.ts` (reject → napló,
   `fault`), `gateway.ts` (megszakított meccs), `routes/mp-error.ts` (`POST /api/mp-error`, admin `GET /api/admin/mp-errors`),
   `app-routes.ts` bekötés, `index.ts` író + percenkénti ürítés (éles ág), kliens `lib/rt/mpErrorReport.ts` + `rtClient.ts`.
4. Ellenőrzés: célzott tesztek (mp-error-log, rt-gateway, rt-routes-guard), `npx tsc --noEmit -p .`, `npm run check:test`, eslint,
   preflight.
Eltérés a tervtől: nincs.

## Beolvasztás előtti ellenőrzés

A közös kódszűrővel fedjük le a böngésző és a szerver határát. A kliens eseménykezelőt, a korlátot, az atomi írás hibáját és az admin jogosultságát ellenőrizzük a mp-error-log, mp-error-route, admin-route-guard és client-csrf-guard tesztekkel. A záró ürítés a meglévő szerverleállási időkerethez igazodjon. A teljes ellenőrzést a koordinátor indítja a főág összevezetése után.

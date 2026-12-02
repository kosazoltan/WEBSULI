# Végrehajtási jegyzet — P-018 MP_MODE admin-pilot (csak admin)

Terv: docs/specs/2026-12-02-p018-mp-admin-pilot.md

## Lépések

1. Docs.
2. RED: `tests/rt-admin-pilot.test.ts` (valódi Socket.IO-harness): vendég / nem admin `join` jegy 403, kézfogás elutasít,
   státusz nem adminnak `enabled: false`, adminnak `true`; `on` módban vendég csatlakozhat.
3. Kód: `server/realtime/ticket.ts` (`canUseRealtime`), `routes/rt.ts` (státusz + jegy), `realtime/gateway.ts` (kézfogás);
   a `rt-gateway.test.ts` két `admin`-módbeli tesztje az új szabályhoz igazítva (dokumentált spec-változás).

## Mérések

- RED (`19cba61a`): `tests/rt-admin-pilot.test.ts` → 1/4 (R2 vendég `join` jegy 200, R3 kézfogás átengedi, R4 státusz
  mindenkinek `enabled: true`; az R5 `on`-mód őr zöld).
- Kód után: 4/4; az összes `rt-*` + párbaj-tesztfájl 250/250.
- `rt-gateway.test.ts`: a D21 admin-módbeli „vendég csatlakozik” teszt dokumentált spec-változással átírva (két admin-fiók
  játszik; vendég / nem admin 403; régi vendégjegy a kézfogáson `FEATURE_DISABLED`), a státusz-teszt admin / nem admin nézettel.
  A harness kapott egy második admin-fiókot (`x-test-user: admin2`), mert ugyanaz a fiók két munkamenetben `ALREADY_IN_ROOM`.
- `npx tsc --noEmit -p .` 0, `npm run check:test` 0, eslint 0 hiba (a figyelmeztetések a meglévő fájlok régi sorai).

## Eltérés a tervtől

- A pilot két ADMIN-fiókkal játszható (egy fiók két böngészőben `ALREADY_IN_ROOM`) — élő kétgépes próbához két admin-fiók kell.


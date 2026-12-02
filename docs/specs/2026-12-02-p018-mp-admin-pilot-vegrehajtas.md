# Végrehajtási jegyzet — P-018 MP_MODE admin-pilot (csak admin)

Terv: docs/specs/2026-12-02-p018-mp-admin-pilot.md

## Lépések

1. Docs.
2. RED: `tests/rt-admin-pilot.test.ts` (valódi Socket.IO-harness): vendég / nem admin `join` jegy 403, kézfogás elutasít,
   státusz nem adminnak `enabled: false`, adminnak `true`; `on` módban vendég csatlakozhat.
3. Kód: `server/realtime/ticket.ts` (`canUseRealtime`), `routes/rt.ts` (státusz + jegy), `realtime/gateway.ts` (kézfogás);
   a `rt-gateway.test.ts` két `admin`-módbeli tesztje az új szabályhoz igazítva (dokumentált spec-változás).

## Mérések

(kitöltendő)

## Eltérés a tervtől

Nincs.

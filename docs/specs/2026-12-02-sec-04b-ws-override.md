# SEC-04b-1 — `ws` a socket.io-client (engine.io-client) alatt: memória-kimerítés DoS (2026-12-02)

Szülő: SEC-04b (BIZTONSAGI-AUDIT, `docs/security/2026-12-02-biztonsagi-audit.md`, SEC-04 maradéka).

## Probléma (mért)
`npm audit --omit=dev` (2026-12-02): `ws` **magas** — „Memory exhaustion DoS via unbounded automatic pong responses”
(`>=8.0.0 <8.23.0`). A közvetlen `ws` függőség (és az `engine.io` szerver példánya) a SEC-04 után már 8.23.1, de az
`engine.io-client@6.6.8` saját `ws ~8.21.0` tartománya miatt egy második példány marad: `node_modules/engine.io-client/node_modules/ws@8.21.3`.
Az npm audit javaslata (`socket.io-client@4.2.0`, „major”) valójában visszalépés — a legfrissebb `engine.io-client` (6.6.8)
is `ws ~8.21.0`-t kér, tehát a csomag frissítése nem javít.

Ki éri el: a Node-oldali socket.io-kliens (`tests/support/rt-harness.ts`, `tests/rt-gateway.test.ts`,
`scripts/measure/rt-load-smoke.mts`) — a böngésző a natív WebSocketet használja, a szerver kódja nem hívja. Valós
kockázat alacsony, de a javítás olcsó és a lockfájlt tisztán tartja.

## Döntés
- `package.json` `overrides`: `"engine.io-client": { "ws": "^8.23.1" }` — ugyanazon a főverzión (8.x) belül, a ws 8.21 → 8.23
  API-változás nélküli. Az `engine.io` / `socket.io-adapter` alatti példányokat a SEC-04 (#776, `npm audit fix`) emeli.
- A közvetlen `ws` függőség `^8.21.3` → `^8.23.1` (ugyanaz a sor, mint a SEC-04 PR-ban (#776) — azonos változás, ütközés
  nélkül olvad; e nélkül a főágon a felső szintű példány is 8.21.3 maradna).
- Őr-teszt (`tests/sec-04b-ws-override.test.ts`): az `engine.io-client` által feloldott `ws` (beágyazott, különben a felső
  szintű) ≥ 8.23.1, és az override megvan.

## Elfogadás
- `npm audit --omit=dev`: a `ws` / `engine.io-client` / `socket.io-client` tétel eltűnik.
- Az rt-kapu tesztjei (`tests/rt-gateway.test.ts`) a saját `npm ci`-s `node_modules`-szal zöldek.

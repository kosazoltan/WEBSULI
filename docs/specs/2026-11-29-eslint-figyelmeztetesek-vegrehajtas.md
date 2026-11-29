# FELADAT#269 — ESLint-figyelmeztetések — végrehajtás

Terv: docs/specs/2026-11-29-eslint-figyelmeztetesek.md

## Lépések

1. RED: `tests/eslint-config.test.ts` — az ESLint `calculateConfigForFile` alapján: `server/**` alatt `no-console` = warn,
   `scripts/**` / `tests/**` alatt ki; a `.mjs` szkriptek és a service worker ismerik a futtatókörnyezet globálisait.
2. `source/eslint.config.js`: `no-console` ki a CLI-/teszt-fájlokra; Node- / service-worker- / böngésző-globálisok.
3. Mechanikus javítások a `scripts/**` és `tests/**` alatt (`prefer-const`, `no-unused-vars`, `no-useless-escape`,
   `no-useless-assignment`) — a kizárt fájlok kihagyásával.
4. Utána mérés szabályonként → a terv „Utána mérés” szakasza + feladat-DB esemény.
5. Ellenőrzés: `npm run lint`, `npm run check`, `npm run check:test`, `npm test`.

## Eltérés a tervtől

- Nincs.

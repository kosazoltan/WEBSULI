# Párbaj Visszavágó gomb (#111 második fele) — végrehajtás

Terv: docs/specs/2026-12-01-parbaj-visszavago-gomb.md

1. RED: `tests/duel-online.spec.ts` (a visszavágó-kérés lépése): B koppintása után a gomb a helyén, letiltva, „elküldve”.
2. Javítás: `DuelOnline.tsx` eredmény-gombsor feltétele és várakozó állapota.
3. Ellenőrzés: `duel-online.spec.ts`, `duel-bot.spec.ts`, tsc, check:test, eslint.

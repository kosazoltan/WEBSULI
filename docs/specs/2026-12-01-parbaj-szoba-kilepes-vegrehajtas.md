# Párbaj 3–4 fős szoba, kilépés a visszavágó alatt (M-1, #73) — végrehajtás

Terv: docs/specs/2026-12-01-parbaj-szoba-kilepes.md

1. RED: `tests/rt-room-rematch-34.test.ts` — 3 fős befejezett meccs; A kér; C kilép → a kérés él, B elfogad → visszaszámlálás;
   a kérő kilép → `expired`, B újra kérhet; 2 fős szobában változatlanul `left`.
2. Javítás: `shared/duel/room-machine.ts` `removePlayer`.
3. Ellenőrzés: az új teszt + `rt-room-machine`, `duel-rules`, `duel-local`, `duel-bot-sim`; tsc, check:test, eslint.

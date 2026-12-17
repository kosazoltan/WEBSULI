# FLAKE-RT-GATEWAY — végrehajtás

Terv: docs/specs/2026-12-13-flake-rt-gateway.md

1. RED (mérve, nem commitolt próba): a t6 után `await sleep(2500)` → `ROOM_NOT_FOUND` (`D:/tmp/rtgw-probe-2500.log`).
2. Kód (csak teszt):
   - `source/tests/support/rt-harness.ts`: `clock: { offsetMs, fixedMs }`, `now = (fixedMs ?? Date.now()) + offsetMs`;
   - `source/tests/rt-gateway.test.ts`: Ú1/Ú2 — `h.clock.fixedMs = Date.now()` a t6 előtt, a végén `null`;
     a minden játékost végigjátszató `playMatch`-tesztek ablaka `ALL_ANSWER_WINDOW_MS` (30 s).
3. Ellenőrzés: a próba a javított teszten zöld; `rtgw-meres.sh` 8 futás × 20 szál terhelés main vs. ág; typecheck; `rt-*`
   tesztek; lánc.

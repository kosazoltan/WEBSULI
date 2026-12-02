# Kérdés-óra plafon (#114) — végrehajtás

Terv: docs/specs/2026-12-02-kerdes-ora-plafon.md

1. docs.
2. RED: `tests/game-clock-cap.test.ts` (mérve: 4 fps 6000 / 2000 ms, 7 fps 6000 / 3500 ms).
3. Kód: `loop.ts` `capFrameMs`; meghajtók + Szólétra / PlayLab lap.
4. Kapuk: célzott unit + sim tesztek, tsc, check:test, eslint, preflight → lánc (LANC_NO_MERGE=1).

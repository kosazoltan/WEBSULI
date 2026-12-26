# E2E-PARHUZAMOS — végrehajtás

Terv: docs/specs/2026-12-14-e2e-parhuzamos.md

1. RED: repo-lock több hely (szerzés, várakozás, elavult, öröklés), E2E nehez nem kizárólagos alapból.
2. Kód: `scripts/qa/repo-lock.mjs` (+ `.d.mts`), `scripts/qa/gate-e2e.mjs`, `scripts/qa/e2e-harness-lock.mjs`, `scripts/qa/ci-local.mjs` (öröklés).
3. Ellenőrzés: a három tesztfájl + `gate:gyors`, lánc.

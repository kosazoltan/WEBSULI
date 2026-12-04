# E2E-GPU-FELSZABADITAS — végrehajtás

Terv: docs/specs/2026-12-03-e2e-gpu-felszabaditas.md

1. RED: `scripts/qa/gate-e2e.test.mjs` — `releaseGpu` viselkedése + a hívás helye a `main()`-ben (a függvény hiányában bukik).
2. Kód: `scripts/qa/gate-e2e.mjs` — `GPU_MODELS`, `releaseGpu()` (injektálható `run`), hívás `acquireLock()` után.
3. Ellenőrzés: `node --test scripts/qa/gate-e2e.test.mjs`, eslint a változott fájlokra, valódi `ollama ps/stop` próba.

Ütközés: a `gate-e2e.mjs`-t az E2E-REPO-ZAR szelet (sa-0-492b8fdb) átírja — itt csak egy új függvény és egy hívássor.

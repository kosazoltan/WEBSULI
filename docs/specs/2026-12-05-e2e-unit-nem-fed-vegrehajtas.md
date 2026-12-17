# E2E-UNIT-NEM-FED — végrehajtás

Terv: `docs/specs/2026-12-05-e2e-unit-nem-fed.md`.

1. RED: `scripts/qa/gate-e2e.test.mjs` — futás-egyedi flag (`nehezFlag`), a tartó (`hold`) csak a saját flagjét törli,
   `acquireE2eLocks` mock nehez-zárral (a repózár/E2E csak a nehez-lépés után), `lockedAt` a két zár után; valós
   `nehez.sh` próba ideiglenes `NEHEZ_LOCK`-kal (mindkét irány), a nehez-hely `start` frissítése.
2. Kód: `scripts/qa/gate-e2e.mjs` (`holdNehez` injektálható tartóval, `hold`, `nehezFlag`, `refreshNehezSlots`,
   `acquireE2eLocks`; `main` a két zárat veszi, a végén mindkettőt elengedi).
3. Ellenőrzés: `node --test scripts/qa/*.test.mjs`, `cd source && npm run check && npm run check:test` (nehez.sh alatt),
   `git diff --check`, preflight a PR-leírással.
4. Ráépülő ágak: `fix/e2e-repo-zar` → `perf/e2e-heavy-parhuzam` → `perf/e2e-gpu-mod` merge-committal; mindkét viselkedés
   marad (GPU-n heavy 4w, CPU-n heavy 3w + serial 1w, GPU-bérlet + nehez-zár + repózár).

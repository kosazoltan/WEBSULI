# Végrehajtás: GH-COST-GUARD G1 + G2 + E1

Terv: docs/specs/2026-12-02-gh-g1g2-kapuk.md

1. RED: `scripts/qa/gate-commit.test.mjs` (tiltott minták, méret, lockfile, commit-üzenet), `scripts/qa/gate-evidence.test.mjs`
   (E1 séma, PASS-szabály, HEAD/fa-kötés, kézi szerkesztés elutasítása), `scripts/qa/ci-local.test.mjs` (G2 jobok, retries 1,
   flaky ⇒ BLOCK, ütemező, racsni), playwright-config őr (CI ⇒ throw).
2. Kód: `scripts/qa/{ci-local,gate-commit,gate-evidence,gate-hooks-install,eslint-ratchet}.mjs`, `eslint-baseline.json`,
   `ci-local-platform.json`, `lefthook.yml`, gyökér `package.json` szkriptek, `.gitignore` `.gate/`, `source/playwright.config.ts`.
3. Ellenőrzés: őr-tesztek, `npm run gate:full` mért idővel, `npm run gate:evidence` minta, hookok eldobható klónban.

# FUGGOSEG-MEGELOZES — végrehajtási jegyzet

Terv: docs/specs/2026-12-03-fuggoseg-megelozes.md

## Lépések
1. docs: terv + ez + `docs/security/` (útmutató-másolat, README, felülírás-leltár).
2. RED: `scripts/security/security.test.mjs` (a szkriptek még nincsenek) + `scripts/qa/ci-local.test.mjs` job-lista
   (`overrides`, `trivy` új jobok).
3. Kód: `scripts/security/{lib,trivy-gate,overrides-audit,daily-scan,sbom}.mjs`; bekötés: `ci-local.mjs` (2 job),
   `pre-pr-gate.mjs` (trivy lépés a drága lépések előtt), `pre-push-gate.mjs` (a `scripts/security` tesztjei),
   gyökér `package.json` `security:*`; `audit-gate.mjs` `--package-lock-only` (mért: elavult `node_modules` 3 fantom tételt
   adott); `.gitleaksignore` (11 ellenőrzött hamis);
   `.github/dependabot.yml`.

## Eltérés a tervtől
- Az ág a #847-re épül (P1): a trivy-kapu a main lockján (20 találat) bukna.
- Az árva `tar` override törlése a P1-be került (a G1.7 kapu lock-változás nélkül nem enged `package.json`-változást).

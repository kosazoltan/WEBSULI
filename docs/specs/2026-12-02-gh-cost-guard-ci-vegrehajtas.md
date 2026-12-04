# GH-COST-GUARD v2 CI — végrehajtási utasítás

Terv: docs/specs/2026-12-02-gh-cost-guard-ci.md

## Lépések

1. docs-commit: terv + ez a fájl + a spec másolata (`GITHUB_KOLTSEGVEDELEM_AGENT_SPEC.md`, repó-gyökér).
2. RED-commit: `scripts/qa/gate-workflows.test.mjs`, `scripts/qa/verify-evidence.test.mjs`, `scripts/qa/ci-docs-only.test.mjs`
   (a modulok még nincsenek / a régi workflow-k A1, A2, A11, A13 FAIL) — mért bukással.
3. Kód-commit:
   - `scripts/qa/workflow-yaml.mjs` (minimális YAML-olvasó a workflow-szerkezethez, függőség nélkül),
     `scripts/qa/gate-workflows.mjs` (A1–A13 + actionlint), `scripts/qa/verify-evidence.mjs`, `scripts/qa/ci-docs-only.mjs`;
   - `package.json`: `gate:workflows`;
   - `.github/workflows/ci.yml` átírás, új `ci-docs.yml`, `auto-review.yml`, `render-settings.yml`;
   - az elavult őr-tesztek igazítása: `e2e-shards.test.mjs` / `e2e-quarantine.test.mjs` (CI-kötés helyett: a ci.yml NEM
     futtat E2E-t), `gates/windows-target.test.mjs` (nincs Windows-futó; a natív próba helyben), `source/tests/auto-review-workflow-guard.test.ts`;
   - `AGENTS.md` + `.hermes.md`: R12 blokk, a kiszorított részletek `docs/agent-szabalyok.md`-be;
   - `.github/copilot-instructions.md`: R7 tiltások.
4. Ellenőrzés: `npm run gate:workflows` (actionlint-tel) PASS mind a 4 workflow-n; `node --test` az érintett `scripts/qa`
   tesztekre; `node --import tsx --test tests/context-diet-guard.test.ts tests/auto-review-workflow-guard.test.ts` (source/);
   `npm run check:test`; preflight.
5. PR draftként, leírásban `JÓVÁHAGYÁS-KELL: workflow`, becslés előtte / utána; lánc a LÁNC-SORBA.

## Eltérés a tervtől

- Alap: origin/main (nem a #842 — tulajdonosi döntés 18:06, a CI kikapcsolva a PR elkészültéig).
- A „Playwright E2E” (verify-evidence) MINDIG fut, draft PR-en is (a #842 review-lelete: skipped kötelező check = hiba a helyi
  merge-kapuban) — eltérés az R5.4-től, az audit `ALWAYS_RUN_JOBS`-ában rögzítve.
- A DB-integrációs job is kikerült a CI-ből (R2.5); a helyi `gate:pr` futtatja.
- A `ci-docs.yml` jobneve dinamikus (vegyes PR-on `docs-noop: …`), workflow-neve „CI (docs)” (közös concurrency-csoport elkerülése).
- AGENTS.md: a terv szerinti „Lezárt csatornák / Git-higiénia” szakasz nem létezik; helyette a „Repó-szabályok” tömörítése.
- Kiegészítés (E2E-LOCAL-MODEL-USE): S12 blokk az AGENTS.md-be + `.hermes.md`; `gate:workflows` S2.2 ellenőrzés RED → kód.
- Kiegészítés 2 (audit + tulajdonosi döntés): spec 2.1.0 / 1.1.0 másolat + R12/S12 blokk; ci.yml: unit-tests → unit-evidence
  (`--check unit`), a háromfázis-job tesztjei → `scripts/qa/local-suite.json`; auto-review least privilege; gate:workflows R7.1 +
  job-szintű írás = PASS; repo-rules R7.1 DENY; őr-tesztek igazítva. Sorrend: docs → RED (új tesztek a régi kódon) → kód.
- Review-szálak (#844): Codex P1 ×2 → a bizonyíték-ellenőrző az átmeneti módú (`mód: ÁTMENET`, nincs E1 / gate:full) szakaszt
  elutasítja, a „Unit Tests” a `unit` mellett az `integration` (test:learning-db) PASS sort is megköveteli (Docker nélküli
  NOT RUN = bukás); Vercel ×2 → a ci-docs a `previous_filename`-t is besorolja; az A7 az `include` elemeket is számolja.
- Integráció a #846 után (2026-12-03): merge `origin/main` (ütközés: `package.json` scriptek — a main sorai + `gate:workflows`);
  RED: `ci-local.test.mjs` (three-phase a `local-suite.json`-ból, ci.yml nélkül) + `local-suite.test.mjs` (E2E-konfiglisták
  egyezése) → kód: `ci-local.mjs` `localSuiteSteps`. Utána `npm run gate:full` + `gate:evidence` a fejen.
- Tulajdonosi utasítás 2026-12-03: E2E-spec 1.2.0 (S6 repónkénti zár `e2e-<repo-slug>.lock`, S6.7 erőforrás-keret, S6.8 izoláció)
  — a gyökérbeli másolat 1.2.0; az AGENTS.md / `.hermes.md` S12-blokk E2E-sora az új szöveg; a 12 288 B-os keret a
  „Repó-szabályok” kapu/Git/mutató sorainak tömörítésével marad (12 272 B). A megvalósítás (gate-e2e repózár) külön PR: E2E-REPO-ZAR.

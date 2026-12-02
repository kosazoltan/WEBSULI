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

(kitöltés a végrehajtás végén)

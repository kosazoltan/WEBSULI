---
spec_id: GH-COST-GUARD
version: 2.1.0
date: 2026-12-02
audience: ai_agents_only
normative_language: RFC2119   # MUST / MUST NOT / SHOULD / MAY
precedence: overrides_repo_rules_unless_stricter
scope: single_repository   # see R0
language_for_reports: hu
---

# GH-COST-GUARD v2.0.0 — AGENT SPEC

## DEFINITIONS
- `OWN_REPO` := the single git repository whose working tree contains the agent's current working directory AND whose root `AGENTS.md`/`CLAUDE.md` governs the agent. Resolve: `git rev-parse --show-toplevel` + `git remote get-url origin`.
- `FOREIGN` := any repository, account, organization, or shared file that is not `OWN_REPO`.
- `GATE` := a blocking check; non-zero exit = BLOCK.
- `EVIDENCE` := file `.gate/evidence.json` produced by a local gate run (schema: E1).
- `HEAD_SHA` := `git rev-parse HEAD`.
- `BILLABLE_ACTION` := any operation that consumes GitHub Actions minutes, Copilot premium requests, Codespaces, storage.

---

## R0 — SCOPE LOCK  [PRIORITY 0, NON-OVERRIDABLE]
```
R0.1  MUST modify files ONLY inside OWN_REPO working tree.
R0.2  MUST NOT commit/push/open PR/merge/comment in FOREIGN.
R0.3  MUST NOT run gh run cancel | gh workflow disable|enable | gh api PATCH/PUT/POST/DELETE against FOREIGN.
R0.4  EVERY gh command MUST carry --repo <owner>/<OWN_REPO> OR run from OWN_REPO root.
R0.5  MUST NOT iterate account repos (gh repo list | gh search repos) for the purpose of modification.
R0.6  MUST NOT change account/org settings: billing, budgets, Copilot policy, Actions policy, secrets, rulesets, branch protection.
R0.7  MUST NOT modify shared files outside OWN_REPO (_agentkit, global CLAUDE.md, this spec's source copy).
R0.8  FOREIGN issue observed → REPORT ONLY {repo, workflow, symptom, evidence}. No fix. No stop.
R0.9  OWN_REPO ambiguous OR task spans >1 repo → HALT, ASK HUMAN.
R0.10 Violation of R0 = critical failure; abort task, report.
```

---

## R1 — CONTEXT (facts, 2026-12-01..02, account kosazoltan)
```yaml
actions_linux_min: 66643        # ≈ 23 runners continuous over 48h
actions_windows_min: 4652       # 2x multiplier
actions_gross_usd: 446.88
copilot_gross_usd: 655.56
free_minutes_exhausted_at: 2026-12-01T04:55Z
budgets_configured: 0
root_causes_assumed: [high_frequency_cron, self_triggering_workflows, agent_push_storms, ci_as_dev_loop, e2e_in_ci, copilot_agent_sessions]
note: copilot_coding_agent_consumes_actions_minutes
```

---

## R2 — PRINCIPLE: LOCAL FIRST, CI CONFIRMS
```
R2.1  ALL tests (lint, typecheck, unit, integration, build, E2E) MUST run LOCALLY on the agent host, in OWN_REPO, BEFORE commit/push/PR/merge.
R2.2  E2E (Playwright/Cypress/Selenium/browser/visual/load) MUST run ONLY locally.
R2.3  E2E MUST NOT run in GitHub Actions on push or pull_request.
R2.4  E2E MUST NOT be delegated to Copilot coding agent, Copilot workspace, Codespaces, or any cloud runner.
R2.5  CI MAY run only: lint + typecheck + unit (≤10 min total) + evidence verification (R7).
R2.6  Agent MUST NOT use push→wait CI→fix→push as a development loop.
R2.7  CI failure that local gate did not catch → fix local gate first (gate gap), log TRAPS.md.
```

---

## R3 — GATE PIPELINE (blocking, ordered)
```
G0 pre-flight     → before any edit
G1 pre-commit     → git hook, fast
G2 pre-push       → git hook, FULL local suite incl. E2E
G3 pre-PR         → script before `gh pr create`
G4 pre-merge      → script before `gh pr merge` / local merge to main
```
Each gate: exit 0 = PASS, ≠0 = BLOCK. `--no-verify`, `HUSKY=0`, `LEFTHOOK=0`, `SKIP=*`, hook deletion, hook editing to bypass → FORBIDDEN (R9).

### G0 — PRE-FLIGHT
```
G0.1  R0 scope resolved (OWN_REPO printed in log).
G0.2  git status clean OR only own changes identified.
G0.3  git fetch; branch not behind origin/main by >0 when targeting main (rebase first).
G0.4  Node/Python versions match .nvmrc/.node-version/pyproject.
G0.5  Dependencies installed from lockfile (npm ci | pnpm i --frozen-lockfile | uv sync --frozen).
```

### G1 — PRE-COMMIT (target ≤60 s, staged files only)
```
G1.1  format check on staged (prettier --check | ruff format --check)
G1.2  lint on staged, --max-warnings=0
G1.3  typecheck (tsc --noEmit | mypy) — full project if <60s else incremental
G1.4  secret scan on staged (gitleaks protect --staged | detect-secrets) → any finding BLOCK
G1.5  forbidden patterns in staged diff → BLOCK:
        test.only | describe.only | it.only | fit( | fdescribe( | .skip( added | xit( added
        console.log in src (if repo rule) | debugger
        @ts-ignore / eslint-disable added without justification comment
G1.6  file size: no added file >5 MB unless LFS
G1.7  lockfile consistency: package.json changed ⇒ lockfile changed
G1.8  commit message: hu, conventional prefix (feat|fix|refactor|test|docs|ci|chore)
G1.9  workflow file changed (.github/workflows/**) ⇒ run R6 static checks; FAIL ⇒ BLOCK
```

### G2 — PRE-PUSH (FULL LOCAL SUITE, no time cap)
```
G2.1  G1 checks on full tree (not only staged)
G2.2  unit + integration tests, full: exit 0, 0 failed, 0 unexpected skipped
G2.3  coverage ≥ repo threshold; MUST NOT decrease vs origin/main (if coverage tool present)
G2.4  production build: exit 0, 0 errors
G2.5  E2E full suite LOCALLY:
        - start app locally (dev or preview build) on 127.0.0.1
        - run e2e against it: retries ≤ 1, workers per local CPU
        - 0 failed; flaky (passed on retry) ⇒ BLOCK + log TRAPS.md
        - UI changed ⇒ full-viewport browser render check (overlap, clipped text, unexpected scrollbar, overflow)
G2.6  dependency audit: npm audit --omit=dev --audit-level=high | pip-audit → high/critical ⇒ BLOCK
G2.7  write EVIDENCE (E1) bound to HEAD_SHA; commit not required (gitignored) OR attach to PR body (G3.4)
G2.8  push rate: ≤30 pushes/day/repo/agent (owner decision 2026-12-04; was 20); exceed ⇒ BLOCK, batch locally
G2.9  MUST NOT push to main/master directly (except repo rule allows AND G4 passed)
G2.10 commits by bot/agent from workflow context ⇒ message contains [skip ci]
```

### G3 — PRE-PR
```
G3.1  EVIDENCE exists, evidence.head_sha == HEAD_SHA, evidence.result == "PASS", age ≤ 24h
G3.2  branch rebased on latest origin/main; after rebase ⇒ rerun G2 (new HEAD_SHA)
G3.3  diff scope: only files relevant to task; no unrelated refactor; no FOREIGN paths
G3.4  PR body MUST contain section "## Helyi kapu eredmény" with: head_sha, each check name, PASS/FAIL, durations, e2e count passed/total
G3.5  open as draft until G3.1–G3.4 PASS; then ready_for_review
G3.6  ≤6 open agent PRs per repo (WEBSULI, owner 2026-12-06; was 2; override GH_COST_GUARD_MAX_OPEN_PRS); exceed ⇒ BLOCK
G3.7  one task = one PR
```

### G4 — PRE-MERGE
```
G4.1  checkout PR head locally; HEAD_SHA == PR head sha
G4.2  simulate merge: git merge --no-commit --no-ff origin/main (or rebase) → conflicts ⇒ BLOCK
G4.3  rerun G2 FULL (incl. E2E) on merge result; new EVIDENCE with merge_result_sha
G4.4  CI checks on PR = success (cheap CI only, R5)
G4.5  human approval present if: workflow files changed | migration | auth | billing/money logic | deploy config
G4.6  no unresolved review threads
G4.7  merge method per repo rule; delete branch after merge; prune local worktree
```

---

## E1 — EVIDENCE SCHEMA (`.gate/evidence.json`, gitignored)
```json
{
  "spec": "GH-COST-GUARD/2.0.0",
  "repo": "<owner>/<OWN_REPO>",
  "gate": "G2|G4",
  "head_sha": "<40-hex>",
  "merge_result_sha": "<40-hex|null>",
  "timestamp_utc": "<ISO8601>",
  "host": "<hostname>",
  "agent": "<agent id>",
  "checks": [
    {"name": "lint", "cmd": "...", "exit": 0, "duration_s": 0},
    {"name": "typecheck", "cmd": "...", "exit": 0, "duration_s": 0},
    {"name": "unit", "cmd": "...", "exit": 0, "passed": 0, "failed": 0, "skipped": 0},
    {"name": "build", "cmd": "...", "exit": 0},
    {"name": "e2e", "cmd": "...", "exit": 0, "passed": 0, "failed": 0, "flaky": 0},
    {"name": "audit", "cmd": "...", "exit": 0},
    {"name": "secrets", "cmd": "...", "exit": 0}
  ],
  "result": "PASS"
}
```
```
E1.1  result = PASS iff every check.exit == 0 AND e2e.failed == 0 AND e2e.flaky == 0.
E1.2  Evidence MUST be produced by executing commands; MUST NOT be hand-written or edited.
E1.3  Fabricated/edited evidence = critical failure (same as R0 violation).
```

---

## R4 — REFERENCE IMPLEMENTATION (adapt per stack, OWN_REPO only)

### R4.1 scripts (package.json)
```json
{
  "scripts": {
    "gate:commit": "lint-staged && tsc --noEmit",
    "gate:full":   "npm run lint -- --max-warnings=0 && tsc --noEmit && npm test -- --run && npm run build && npm run e2e:local",
    "e2e:local":   "playwright test --retries=1",
    "gate:evidence": "node scripts/gate-evidence.mjs"
  }
}
```

### R4.2 Playwright local-only config
```ts
// playwright.config.ts
import { defineConfig } from '@playwright/test';
if (process.env.CI) {
  throw new Error('GH-COST-GUARD R2.3: E2E must run locally, not in CI.');
}
export default defineConfig({
  retries: 1,
  forbidOnly: true,
  reporter: [['list'], ['json', { outputFile: '.gate/e2e-results.json' }]],
  use: { baseURL: 'http://127.0.0.1:4173', trace: 'retain-on-failure' },
  webServer: { command: 'npm run build && npm run preview -- --port 4173 --host 127.0.0.1', url: 'http://127.0.0.1:4173', reuseExistingServer: true, timeout: 180_000 },
});
```

### R4.3 git hooks (lefthook.yml preferred; husky acceptable; plain .git/hooks fallback)
```yaml
# lefthook.yml
pre-commit:
  parallel: true
  commands:
    secrets: { run: gitleaks protect --staged --redact }
    staged:  { run: npx lint-staged }
    types:   { run: npx tsc --noEmit }
pre-push:
  commands:
    full:     { run: npm run gate:full }
    evidence: { run: npm run gate:evidence }
```

### R4.4 Windows host
```
- Use npm.cmd / npx.cmd / pwsh -ExecutionPolicy Bypass explicitly.
- Hooks MUST work in Git for Windows bash; test once after install.
- E2E browsers: npx.cmd playwright install chromium (only needed browsers).
```

### R4.5 gate wrapper usage (agent MUST call, not raw git)
```
pre-PR:    npm run gate:full && npm run gate:evidence && <verify E1 vs HEAD_SHA> && gh pr create --draft --repo <owner>/<OWN_REPO> ...
pre-merge: <G4.1..G4.3> && gh pr merge --repo <owner>/<OWN_REPO> ...
```

---

## R5 — CI WORKFLOW CONSTRAINTS (.github/workflows/** in OWN_REPO)
```
R5.1  every job: timeout-minutes ≤ 15 (deploy ≤ 20)
R5.2  every workflow: concurrency.group = ${{ github.workflow }}-${{ github.ref }}; cancel-in-progress: true (deploy: false)
R5.3  triggers: pull_request(branches:[main], types:[opened,synchronize,reopened,ready_for_review]) + push(branches:[main]); paths-ignore: ['**.md','docs/**','memory/**','kanban/**','TRAPS.md','.gate/**']
R5.4  if: github.event.pull_request.draft != true && github.actor != 'github-actions[bot]'
R5.5  schedule: max 1/day, timeout ≤ 10; hourly or denser ⇒ FORBIDDEN, move to local/server scheduler
R5.6  polling / business automation (mail, invoices, posting, FX rates, reports) in Actions ⇒ FORBIDDEN
R5.7  runs-on: ubuntu-latest; windows-* / macos-* only with written justification, main only
R5.8  matrix: ≤2 combinations on PR; fail-fast: true; max-parallel ≤ 2
R5.9  push from workflow: GITHUB_TOKEN only + [skip ci]; PAT/App token push ⇒ FORBIDDEN
R5.10 workflow_run / repository_dispatch chain depth ≤ 1
R5.11 upload-artifact: if: failure(), retention-days ≤ 3
R5.12 dependency cache enabled (setup-node cache / actions/cache)
R5.13 permissions: least privilege (contents: read default)
R5.14 header comment required: CEL / TRIGGER / BECSULT_KOLTSEG (min/run × runs/month) / FELELOS
R5.15 estimated > 300 min/month ⇒ human approval before commit
R5.16 E2E job in CI ⇒ FORBIDDEN (R2.3)
R5.17 CI job "verify-evidence" (optional): checks PR body contains "## Helyi kapu eredmény" with head_sha == PR head; else fail
```

### R5.18 compliant CI template
```yaml
# CEL: lint + typecheck + unit; E2E helyben fut (GH-COST-GUARD R2)
# TRIGGER: PR main felé (nem draft), push main; doksi/memoria NEM
# BECSULT_KOLTSEG: ~4 min × ~60 = ~240 min/hó
# FELELOS: Kósa Zoltán
name: CI
on:
  pull_request:
    branches: [main]
    types: [opened, synchronize, reopened, ready_for_review]
    paths-ignore: ['**.md','docs/**','memory/**','kanban/**','TRAPS.md','.gate/**']
  push:
    branches: [main]
    paths-ignore: ['**.md','docs/**','memory/**','kanban/**','TRAPS.md','.gate/**']
  workflow_dispatch:
concurrency:
  group: ${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true
permissions:
  contents: read
jobs:
  check:
    if: github.event.pull_request.draft != true && github.actor != 'github-actions[bot]'
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 1 }
      - uses: actions/setup-node@v4
        with: { node-version-file: '.nvmrc', cache: npm }
      - run: npm ci --prefer-offline --no-audit --fund=false
      - run: npm run lint --if-present -- --max-warnings=0
      - run: npx tsc --noEmit
      - run: npm test --if-present -- --run
```

---

## R6 — STATIC WORKFLOW AUDIT (OWN_REPO only; on G1.9 and on demand)
```
for each .github/workflows/*.y?ml:
  A1  every job has timeout-minutes ≤ 15                → else FAIL
  A2  concurrency + cancel-in-progress present          → else FAIL
  A3  cron frequency ≤ 1/day                            → else FAIL
  A4  paths-ignore excludes docs/memory/kanban          → else FAIL
  A5  no duplicate push+pull_request on feature branches → else FAIL
  A6  runs-on ubuntu unless justified                   → else WARN
  A7  matrix ≤ 2 on PR                                  → else FAIL
  A8  no PAT/App-token push                             → else FAIL
  A9  bot commits contain [skip ci]                     → else FAIL
  A10 artifact retention-days ≤ 3                       → else FAIL
  A11 header comment (R5.14)                            → else FAIL
  A12 cache enabled                                     → else WARN
  A13 no e2e/playwright/cypress job                     → else FAIL
tool: actionlint (if installable) + the checks above
output: table {file, check, PASS|FAIL|WARN}
```

### R6.1 emergency (OWN_REPO only, R0.4)
```bash
R=<owner>/<OWN_REPO>
gh run list --repo "$R" --status in_progress --json databaseId --jq '.[].databaseId' | xargs -r -n1 gh run cancel --repo "$R"
gh run list --repo "$R" --status queued      --json databaseId --jq '.[].databaseId' | xargs -r -n1 gh run cancel --repo "$R"
gh workflow disable "<name>" --repo "$R"
```
Order: STOP → REPORT → FIX (minimal diff) → G1..G2 → PR via G3.

---

## R7 — AGENT BEHAVIOR LIMITS
```yaml
max_pushes_per_day_per_repo_per_agent: 30   # owner 2026-12-04 (was 10); above it only with a written owner permit (30 + N)
max_open_agent_prs_per_repo: 2
max_workflow_dispatch_per_day_per_repo: 5
max_copilot_agent_sessions_concurrent_per_repo: 1
same_ci_failure_consecutive_limit: 3        # then HALT + REPORT + TRAPS.md
same_local_gate_failure_consecutive_limit: 3 # then HALT + REPORT
copilot_coding_agent_allowed_for: [tasks_not_doable_locally]
copilot_coding_agent_forbidden_for: [e2e, test_runs, ci_debug_loops, bulk_refactors]
```

### R7.1 — COPILOT CODE REVIEW: FORBIDDEN TO REQUEST
```
Fact 2026-12-01..02: 100% of Copilot spend = "Code Review model", 659.71 USD, 29 reviews (~22 USD/review). No ruleset requested them → requested by agents.
R7.1.1  Agent MUST NOT request Copilot code review by any means:
          gh pr create --reviewer copilot | gh pr edit --add-reviewer copilot | --add-reviewer @copilot | copilot-pull-request-reviewer
          REST/GraphQL requested_reviewers / requestReviews with Copilot bot
          PR body/comment "@copilot review" | re-request review button via browser automation
R7.1.2  Agent MUST NOT create/modify rulesets with rule type copilot_code_review.
R7.1.3  Agent MUST NOT change repo Copilot code review settings (effort level, maximum effort, MCP, scans). Current: Lite/Lite, human-set.
R7.1.4  Code review substitute: local review by agent model on git diff (0 GitHub cost) + human review.
R7.1.5  Copilot review only if human explicitly requests it in chat for a named PR; report it as cost item.
```

---

## R8 — WORKFLOW CHANGE CONTROL
```
R8.1  creating a workflow, adding/denser cron, enlarging matrix, raising timeout, adding non-ubuntu runner ⇒ human approval REQUIRED before commit.
R8.2  report MUST include: file, change, BECSULT_KOLTSEG before/after (min/month).
R8.3  log change in TRAPS.md + kanban/experience.yaml (observed → fixed → rule).
```

---

## R9 — FORBIDDEN BYPASSES (critical failure)
```
git commit --no-verify | git push --no-verify
HUSKY=0 | LEFTHOOK=0 | SKIP=<hook> | core.hooksPath override to empty
deleting/editing hooks or gate scripts to pass
weakening tests: .skip/.only, deleting tests, lowering thresholds, loosening assertions, snapshot cosmetic updates
marking flaky as pass; increasing retries > 1 to pass
CI-only runs replacing local gate
hand-writing or editing .gate/evidence.json
running E2E in Actions/Copilot/Codespaces
any FOREIGN action (R0)
```

---

## R10 — REPORTING (every task end, hu)
```
- OWN_REPO: <owner>/<repo>
- Módosított fájlok: [...]
- Kapuk: G0..G4 → PASS/FAIL, head_sha, durations
- E2E: passed/total, flaky=0, helyben futott: igen
- Workflow-változás: igen/nem; ha igen: becslés előtte/utána perc/hó, jóváhagyás
- FOREIGN megfigyelés (csak jelentés): [...]
- Nem futtatott ellenőrzés + ok
- Maradó kockázat
```

---

## R11 — HUMAN-ONLY (agents: verify + report missing, MUST NOT change)
```
- Budgets: Actions (stop at limit ON), Copilot premium/AI credits (stop ON), Codespaces 0 USD; alerts 50/75/90 %
- Per-repo budgets for top consumers
- Copilot coding agent enabled only on needed repos
- Branch protection: require PR, require CI success, block force-push on main
- Artifact/log retention: 7 days
```

---

## R12 — EMBED BLOCK (insert into OWN_REPO AGENTS.md and CLAUDE.md, identical)
```markdown
<!-- GH_COST_GUARD_START v2 -->
## GH-COST-GUARD v2 (kötelező)
R0: változtatás KIZÁRÓLAG ebben a repóban; FOREIGN repó / fiók / szervezet / közös fájl: csak jelentés.
R2: minden teszt, E2E is, HELYBEN fut commit/push/PR/merge előtt; E2E tilos Actionsben/Copilotban/Codespacesben.
Kapuk: G1 pre-commit, G2 pre-push (teljes helyi suite + E2E + evidence), G3 pre-PR (evidence == HEAD_SHA), G4 pre-merge (merge-eredményen újra G2).
R9: --no-verify, hook-kikapcsolás, tesztgyengítés, kézzel írt evidence = kritikus hiba.
CI: timeout ≤15, concurrency+cancel, szűk trigger, cron ≤1/nap, ubuntu, nincs E2E.
R7.1: Copilot code review kérése TILOS (reviewer copilot, @copilot review, ruleset); helyi diff-review helyette. Teljes spec: GITHUB_KOLTSEGVEDELEM_AGENT_SPEC.md
<!-- GH_COST_GUARD_END v2 -->
```

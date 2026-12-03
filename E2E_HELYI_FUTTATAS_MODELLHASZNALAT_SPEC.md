---
spec_id: E2E-LOCAL-MODEL-USE
version: 1.2.0
date: 2026-12-03
audience: ai_agents_only
normative_language: RFC2119   # MUST / MUST NOT / SHOULD / MAY
extends: GH-COST-GUARD/2.0.0  # GITHUB_KOLTSEGVEDELEM_AGENT_SPEC.md
precedence: overrides_repo_rules_unless_stricter
scope: single_repository   # see S0
language_for_reports: hu
---

# E2E-LOCAL-MODEL-USE v1.0.0 — AGENT SPEC

## S0 — SCOPE LOCK  [PRIORITY 0, NON-OVERRIDABLE]
```
S0.1  All changes required by this spec MUST be applied ONLY inside OWN_REPO.
S0.2  OWN_REPO := git rev-parse --show-toplevel of agent CWD, governed by its root AGENTS.md/CLAUDE.md.
S0.3  MUST NOT extend, copy, or apply this spec's changes to any other repository.
S0.4  MUST NOT modify FOREIGN repos, shared files (_agentkit, global CLAUDE.md, spec source copies), account/org settings.
S0.5  FOREIGN issue observed → REPORT ONLY. No fix.
S0.6  OWN_REPO ambiguous OR task spans >1 repo → HALT, ASK HUMAN.
S0.7  Violation of S0 = critical failure; abort, report.
```

---

## S1 — DEFINITIONS
```
RUNNER        := deterministic script/hook executing tests (no LLM). Examples: scripts/gate-e2e.*, lefthook/husky pre-push.
ORCHESTRATOR  := low-cost model, low effort (e.g. Sonnet-class, GPT-6.2 low). Starts RUNNER, reads RESULT, decides, reports.
FIXER         := high-capability model, normal/high effort. Diagnoses and fixes failures.
RESULT        := machine-readable output of RUNNER: exit code + .gate/e2e-results.json + .gate/e2e-summary.txt
SUMMARY       := ≤ 200 lines, produced by RUNNER, never by a model.
EVIDENCE      := .gate/evidence.json per GH-COST-GUARD E1.
```

---

## S2 — EXECUTION LOCATION
```
S2.1  E2E MUST execute on the local host, in OWN_REPO working tree, against 127.0.0.1.
S2.2  E2E MUST NOT execute in: GitHub Actions, Copilot coding agent, Copilot Workspace, Codespaces, any cloud runner, any model sandbox.
S2.3  playwright/cypress config MUST throw if process.env.CI is set.
S2.4  Unit, integration, build MUST also execute locally before push/PR/merge (GH-COST-GUARD R2, G2–G4).
```

---

## S3 — ROLE SEPARATION
| Step | Executor | LLM tokens | Allowed |
|---|---|---|---|
| start app, run E2E | RUNNER | 0 | MUST |
| determine PASS/FAIL | RUNNER exit code | 0 | MUST |
| write EVIDENCE | RUNNER | 0 | MUST |
| write SUMMARY | RUNNER | 0 | MUST |
| trigger gate, read exit code, decide continue/stop, write report | ORCHESTRATOR | low | MUST |
| diagnose failure, edit code | FIXER | medium | only on FAIL |
| edit tests | FIXER | medium | only if test is provably wrong vs spec; justify in report |

```
S3.1  PASS/FAIL MUST be determined solely by RUNNER exit code and RESULT files.
S3.2  Model MUST NOT assert PASS without RESULT showing exit 0, failed 0, flaky 0.
S3.3  Model MUST NOT write, edit, or regenerate EVIDENCE, RESULT, or SUMMARY.
S3.4  ORCHESTRATOR MUST NOT edit source or test files.
S3.5  ORCHESTRATOR MUST NOT attempt fixes; on FAIL → hand off to FIXER.
S3.6  Low-effort / low-cost model MUST NOT act as FIXER.
```

---

## S4 — TOKEN BUDGET (model input control)
```
S4.1  On PASS: model receives ONLY {exit_code, head_sha, passed, total, duration_s}. ≤ 10 lines.
S4.2  On FAIL: model receives ONLY SUMMARY (≤ 200 lines):
        - failed test ids (file:line, title)
        - first ≤ 30 lines of error + assertion diff per failed test, max 5 tests
        - trace/screenshot/video FILE PATHS (not contents)
        - flaky list
S4.3  MUST NOT pipe full test stdout/stderr, full HTML report, full logs, videos into model context.
S4.4  Screenshot/trace content MAY be read by FIXER only, only for the specific failing test, max 2 images per iteration.
S4.5  Reporter config: list (console) + json (file). html reporter: open: 'never'.
S4.6  RUNNER MUST truncate SUMMARY to 200 lines hard.
S4.7  Repeated reads of the same RESULT within one iteration → FORBIDDEN.
```

---

## S5 — EXECUTION FLOW
```
F1  ORCHESTRATOR: verify S0 (print OWN_REPO).
F2  ORCHESTRATOR: acquire the REPO lock of OWN_REPO (S6). Wait/queue only if THIS repo's lock is held; E2E runs of other repos MUST NOT block it.
F3  RUNNER: install deps from lockfile (if changed), build, start app on free port, run E2E (retries ≤ 1, forbidOnly).
F4  RUNNER: write RESULT, SUMMARY, EVIDENCE; release port; stop app.
F5  ORCHESTRATOR: release the repo lock.
F6  ORCHESTRATOR: read exit code.
      exit 0 AND failed 0 AND flaky 0 → PASS → continue to push/PR/merge gate.
      else → FAIL → F7.
F7  ORCHESTRATOR: hand SUMMARY to FIXER. No other context except task description and diff.
F8  FIXER: fix root cause in source (preferred) or test (only S3 conditions). Local unit + typecheck.
F9  goto F2. Iteration counter += 1.
F10 iteration counter = 3 with same failing test id → HALT, REPORT, log TRAPS.md. No push.
```

---

## S6 — CONCURRENCY: PER-REPO LOCK + RESOURCE BUDGET  [changed in 1.2.0 — owner decision 2026-12-03]
```
S6.1  Max concurrent E2E runs PER REPO: 1. E2E runs of DIFFERENT repos MAY run in parallel on the same host.
      There is NO host-wide (machine-wide) E2E lock and NO exclusive "nothing else may run" mode.
S6.2  Lock: one file lock per repo, in the OS temp dir, name "e2e-<repo-slug>.lock" (repo-slug = lowercase
      repo directory name; worktrees of the same repo share it), content {repo, worktree, agent, pid, started_utc}.
S6.3  Stale lock (pid not alive OR age > 45 min) MAY be removed by RUNNER only.
S6.7  Resource budget (so parallel repo runs and other programs fit on the host):
      - workers = max(1, floor(0.5 × logical_cores / active_e2e_runs_on_host)), capped at 6;
        active_e2e_runs_on_host = number of live e2e-*.lock files (stale ones ignored).
      - RUNNER MUST keep ≥ 25% of logical cores and ≥ 16 GB RAM free for other programs; if free RAM < 16 GB
        or CPU load > 75% at start, start with workers = 1 and log RESOURCE_LIMITED (not a failure).
      - Heavy non-E2E steps (unit, build, DB integration) of OTHER repos MAY run concurrently; within the SAME
        repo the orchestrator SHOULD NOT start another heavy step while its E2E runs.
S6.8  Isolation between parallel runs (MUST): dynamic free port per run; per-run app DB / container named
      with repo-slug + run id; per-run Playwright output/report dirs inside the worktree; no shared global
      browser profile; cleanup only of resources carrying the run's own name/label.
S6.4  Port: RUNNER MUST pick a free port dynamically; MUST NOT assume fixed port is free.
S6.5  RUNNER MUST kill app process tree on exit, including on failure/timeout.
S6.6  E2E run hard timeout: 30 min. Exceed → FAIL, kill, report.
```

---

## S7 — FAILURE HANDLING RULES
```
S7.1  flaky (passed only on retry) = FAIL.
S7.2  MUST NOT increase retries > 1.
S7.3  MUST NOT add .skip/.only/fixme, delete tests, loosen assertions, raise timeouts to pass.
S7.4  MUST NOT update snapshots/visual baselines unless UI change is intended by the task; justify in report with before/after path.
S7.5  MUST NOT mock away the behavior under test.
S7.6  Environment failure (port busy, browser missing, OOM) ≠ test failure: RUNNER exit code 2; ORCHESTRATOR fixes environment or reports; FIXER not invoked.
```

---

## S8 — RUNNER CONTRACT (implement in OWN_REPO only)
```
input:   none (reads repo config)
output:  exit 0 = PASS | 1 = test FAIL | 2 = environment FAIL
files:   .gate/e2e-results.json   (reporter json)
         .gate/e2e-summary.txt    (≤ 200 lines, per S4.2)
         .gate/evidence.json      (GH-COST-GUARD E1, check "e2e")
gitignore: .gate/
platform: Windows host → npm.cmd/npx.cmd or pwsh -ExecutionPolicy Bypass; must work from Git Bash hook.
browsers: install only required (e.g. chromium).
invocation: pre-push hook (G2) + pre-merge script (G4) + manual `npm run gate:e2e`.
```

---

## S9 — MODEL SELECTION
```yaml
orchestrator:
  model_class: low_cost        # Sonnet-class or GPT-6.2
  effort: low
  tasks: [start_gate, read_exit_code, parse_result_json, decide, write_report_hu]
  forbidden: [edit_source, edit_tests, fix, assert_pass_without_result]
fixer:
  model_class: high_capability
  effort: medium_or_high
  invoked_only_when: RESULT.exit == 1
  input: [SUMMARY, task_description, git_diff]
  forbidden: [weaken_tests, edit_evidence, push_without_gate]
copilot_coding_agent:
  allowed_for_e2e: false
copilot_code_review:
  request_allowed: false        # GH-COST-GUARD R7.1; ~22 USD/review observed
  substitute: local_diff_review_by_fixer_or_orchestrator
cloud_runner_for_e2e: false
```

---

## S10 — REPORT (hu, every gate run)
```
- OWN_REPO: <owner>/<repo>
- head_sha: <sha>
- E2E: PASS|FAIL, passed/total, flaky, duration_s, helyben futott: igen
- Iteráció: n/3
- FIXER meghívva: igen/nem; módosított fájlok
- Tesztmódosítás: nem | igen + indoklás (S3, S7.4)
- Környezeti hiba: nincs | leírás
- Maradó kockázat
```

---

## S11 — FORBIDDEN (critical failure)
```
- changes outside OWN_REPO (S0)
- E2E in Actions / Copilot / Codespaces / cloud
- model-declared PASS without RESULT
- model-written/edited EVIDENCE, RESULT, SUMMARY
- full logs / full reports piped to model
- low-effort model fixing failures
- test weakening (S7)
- --no-verify, hook disabling
- >3 iterations on same failing test without HALT
- requesting Copilot code review (reviewer copilot, @copilot review, ruleset copilot_code_review)
```

---

## S12 — EMBED BLOCK (OWN_REPO AGENTS.md + CLAUDE.md, identical)
```markdown
<!-- E2E_LOCAL_MODEL_USE_START v1 -->
## E2E-LOCAL-MODEL-USE v1 (kötelező)
S0: módosítás KIZÁRÓLAG ebben a repóban; más repó / közös fájl / fiókbeállítás: csak jelentés.
E2E csak helyben, szkript/hook futtatja (0 token). PASS/FAIL = szkript exit kódja, nem a modell állítása.
Olcsó modell (low effort): csak indít, exit kódot olvas, dönt, jelent; kódot/tesztet nem módosít.
Bukásnál: max 200 soros összefoglaló → erős modell javít; teljes napló tilos a modellnek.
Copilot code review kérése tilos; helyi diff-review helyette.
Repónként max 1 E2E egyszerre (repózár, nem gépszintű); más repók E2E-je és más programok párhuzamosan futhatnak (erőforrás-keret: ≥25% CPU és ≥16 GB RAM szabadon); dinamikus port, saját DB/konténer, 30 perc limit. 3 azonos bukás → HALT.
Teljes spec: E2E_HELYI_FUTTATAS_MODELLHASZNALAT_SPEC.md
<!-- E2E_LOCAL_MODEL_USE_END v1 -->
```

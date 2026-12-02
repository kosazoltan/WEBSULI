# ACTIONS-KOLTSEG-ELSZALADAS — GitHub Actions cost cut

**Measured (2026-12-01…02, gh API, job level):** 280 CI runs (214 PR, 66 main push), ~200 billed minutes per run →
~54 700 Linux-equivalent minutes (~440 USD). Top items: the six `E2E rész` shards (20–35 min each), the Windows job
(2× price), the supplementary E2E part. No runaway loop or over-frequent cron: the cause is volume × the expensive round.
Copilot Code Review ran 114× (billed separately as Copilot premium requests).

**Owner decision (2026-12-02, form):** PRs (and main pushes) run only the cheap jobs (three-phase, lint+typecheck, unit,
DB integration, ~15 min); the browser round and the Windows job run once a night on main (01:30 UTC), on manual dispatch,
or when the main session puts the `cloud-ci` label on a complex PR. Superseded PR rounds are cancelled.

**Mechanics:** `e2e-parts` and `native-arch` get the expensive-round condition; the required `Playwright E2E` summary keeps
`always()` but is skipped outside the expensive round (a skipped job satisfies a required check). Guard:
`scripts/qa/e2e-shards.test.mjs` (RED on the old workflow: 2 failures).

**Owner-side (manual, not API):** Billing → Budgets: Actions budget with stop; Copilot → Code review: automatic review off.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { auditRequired, auditWorkflow, cronAtMostDaily, main, REQUIRED_CHECKS } from './gate-workflows.mjs';
import { parseWorkflowYaml } from './workflow-yaml.mjs';

// GH-COST-GUARD R6 (docs/specs/2026-12-02-gh-cost-guard-ci.md): the static audit fails every rule violation it is responsible
// for, passes a compliant workflow, and passes the repository's real workflows.
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const GOOD = `# CEL: lint + unit
# TRIGGER: PR main felé, push main
# BECSULT_KOLTSEG: ~4 min × ~60 = ~240 min/hó
# FELELOS: Kósa Zoltán
name: CI
on:
  pull_request:
    branches: [main]
    types: [opened, synchronize, reopened, ready_for_review]
    paths-ignore: ['**.md', 'docs/**', 'memory/**', 'kanban/**', 'vault/**', 'TRAPS.md', '.gate/**']
  push:
    branches: [main]
    paths-ignore: ['**.md', 'docs/**', 'memory/**', 'kanban/**', 'vault/**', 'TRAPS.md', '.gate/**']
  workflow_dispatch:
concurrency:
  group: \${{ github.workflow }}-\${{ github.ref }}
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
      - run: npm test --if-present -- --run
      - name: Upload logs
        if: failure()
        uses: actions/upload-artifact@v4
        with:
          name: logs
          path: logs
          retention-days: 3
`;

const status = (rows, check) => rows.find((r) => r.check.startsWith(check))?.status;
const fails = (rows) => rows.filter((r) => r.status === 'FAIL').map((r) => `${r.check}: ${r.note}`);

test('workflow-yaml: block / flow / block-scalar / `- key:` items are read structurally', () => {
  const wf = parseWorkflowYaml(GOOD);
  assert.deepEqual(wf.on.pull_request.types, ['opened', 'synchronize', 'reopened', 'ready_for_review']);
  assert.equal(wf.on.workflow_dispatch, null);
  assert.equal(wf.jobs.check['timeout-minutes'], 10);
  assert.deepEqual(wf.jobs.check.steps[0].with, { 'fetch-depth': 1 });
  assert.equal(wf.jobs.check.steps[4].with['retention-days'], 3);
  const block = parseWorkflowYaml('a:\n  run: |\n    echo 1 # not a comment\n    echo 2\n  b: x # c\n');
  assert.equal(block.a.run, 'echo 1 # not a comment\necho 2\n');
  assert.equal(block.a.b, 'x');
  assert.throws(() => parseWorkflowYaml('a: &x 1\nb: *x\n'), /unsupported/);
});

test('a compliant workflow passes every check', () => {
  assert.deepEqual(fails(auditWorkflow('good.yml', GOOD)), []);
});

test('cronAtMostDaily: fixed minute + hour only', () => {
  assert.equal(cronAtMostDaily('17 5 * * *'), true);
  assert.equal(cronAtMostDaily('0 5 * * 1'), true);
  assert.equal(cronAtMostDaily('0 * * * *'), false);
  assert.equal(cronAtMostDaily('*/30 1 * * *'), false);
  assert.equal(cronAtMostDaily('0 1,13 * * *'), false);
});

const MUTANTS = [
  ['A1', 'timeout hiányzik', (w) => w.replace('    timeout-minutes: 10\n', '')],
  ['A1', 'timeout 30', (w) => w.replace('timeout-minutes: 10', 'timeout-minutes: 30')],
  ['A2', 'concurrency hiányzik', (w) => w.replace(/concurrency:\n.*\n.*\n/, '')],
  ['A2', 'cancel false', (w) => w.replace('cancel-in-progress: true', 'cancel-in-progress: false')],
  ['A2', 'más group', (w) => w.replace('group: ${{ github.workflow }}-${{ github.ref }}', 'group: ci-${{ github.run_id }}')],
  ['A3', 'óránkénti cron', (w) => w.replace('  workflow_dispatch:\n', "  workflow_dispatch:\n  schedule:\n    - cron: '0 * * * *'\n")],
  ['A3', 'két cron', (w) => w.replace('  workflow_dispatch:\n', "  workflow_dispatch:\n  schedule:\n    - cron: '0 1 * * *'\n    - cron: '0 13 * * *'\n")],
  ['A4', 'paths-ignore hiányzik', (w) => w.replace(/    paths-ignore: .*\n  push:/, '  push:')],
  ['A4', 'docs/** hiányzik', (w) => w.replaceAll("'docs/**', ", '')],
  ['A5', 'push feature ágra', (w) => w.replace('  push:\n    branches: [main]', "  push:\n    branches: [main, 'feat/**']")],
  ['A5', 'push szűrő nélkül', (w) => w.replace('  push:\n    branches: [main]\n', '  push:\n')],
  ['A7', 'mátrix 3', (w) => w.replace('    timeout-minutes: 10\n', "    timeout-minutes: 10\n    strategy:\n      max-parallel: 2\n      matrix:\n        node: [20, 22, 24]\n")],
  ['A7', '2 kombináció + include', (w) => w.replace('    timeout-minutes: 10\n', "    timeout-minutes: 10\n    strategy:\n      max-parallel: 2\n      matrix:\n        node: [22, 24]\n        include:\n          - node: 20\n")],
  ['A7', 'fail-fast false', (w) => w.replace('    timeout-minutes: 10\n', "    timeout-minutes: 10\n    strategy:\n      fail-fast: false\n      matrix:\n        node: [22, 24]\n")],
  ['A8', 'PAT token', (w) => w.replace('        with: { fetch-depth: 1 }', '        with:\n          token: ${{ secrets.MY_PAT }}')],
  ['A9', 'commit skip ci nélkül', (w) => w.replace('      - run: npm test --if-present -- --run', "      - run: git commit -am 'chore: bump'")],
  ['A10', 'retention 7', (w) => w.replace('retention-days: 3', 'retention-days: 7')],
  ['A10', 'artifact mindig', (w) => w.replace('        if: failure()\n', '')],
  ['A11', 'fejléc hiányzik', (w) => w.replace(/^(# .*\n)+/, '')],
  ['A11', 'FELELOS hiányzik', (w) => w.replace('# FELELOS: Kósa Zoltán\n', '')],
  ['A13', 'playwright lépés', (w) => w.replace('      - run: npm test --if-present -- --run', '      - run: npx playwright test')],
  ['A13', 'e2e script', (w) => w.replace('      - run: npm test --if-present -- --run', '      - run: npm run test:e2e')],
  ['S2.2', 'Playwright böngésző-env (A13 nem látja)', (w) => w.replace('    timeout-minutes: 10\n', '    timeout-minutes: 10\n    env:\n      PLAYWRIGHT_BROWSERS_PATH: /tmp/ms-playwright\n')],
  ['S2.2', 'e2e-szkript with-ben', (w) => w.replace("        with: { fetch-depth: 1 }", "        with: { fetch-depth: 1, script: 'npm run test:e2e' }")],
  ['R5.4', 'draft-őr hiányzik', (w) => w.replace("    if: github.event.pull_request.draft != true && github.actor != 'github-actions[bot]'\n", '')],
  ['R7.1', 'Copilot reviewer gh-val', (w) => w.replace('      - run: npm test --if-present -- --run', '      - run: gh pr edit 1 --add-reviewer copilot')],
  ['R7.1', '@copilot review komment', (w) => w.replace('      - run: npm test --if-present -- --run', "      - run: gh pr comment 1 --body '@copilot review'")],
  ['R7.1', 'requested_reviewers API', (w) => w.replace('      - run: npm test --if-present -- --run', "      - run: gh api repos/o/r/pulls/1/requested_reviewers -f 'reviewers[]=copilot-pull-request-reviewer'")],
  ['R5.13', 'contents write', (w) => w.replace('permissions:\n  contents: read', 'permissions:\n  contents: write')],
];

for (const [check, label, mutate] of MUTANTS) {
  test(`mutant FAIL: ${check} — ${label}`, () => {
    const m = mutate(GOOD);
    assert.notEqual(m, GOOD, 'a mutáns nem módosított semmit');
    assert.equal(status(auditWorkflow('m.yml', m), check), 'FAIL', label);
  });
}

test('A6: a non-ubuntu runner is a warning, not a failure', () => {
  const rows = auditWorkflow('w.yml', GOOD.replace('runs-on: ubuntu-latest', 'runs-on: windows-latest'));
  assert.equal(status(rows, 'A6'), 'WARN');
  assert.deepEqual(fails(rows), []);
});

test('A13 / S2.2 inspect what a job runs, not its name: the required "Playwright E2E" evidence job passes', () => {
  const rows = auditWorkflow('w.yml', GOOD.replace('  check:\n', '  check:\n    name: Playwright E2E\n').replace('# CEL: lint + unit', '# CEL: lint + unit (playwright csak helyben)'));
  assert.equal(status(rows, 'A13'), 'PASS');
  assert.equal(status(rows, 'S2.2'), 'PASS');
});

test('cross-file: ci.yml and ci-docs.yml must both report the four required names; the evidence jobs always run with their mode', () => {
  const ev = (id, name, mode) => `  ${id}:\n    name: ${name}\n    runs-on: ubuntu-latest\n    timeout-minutes: 5\n    steps:\n      - run: node scripts/qa/verify-evidence.mjs --check ${mode} --event x\n`;
  const ci = GOOD + ev('verify-evidence', 'Playwright E2E', 'e2e') + ev('unit-evidence', 'Unit Tests', 'unit');
  const rows = auditRequired([['ci.yml', ci], ['ci-docs.yml', GOOD]]);
  assert.equal(rows.find((r) => r.file === 'ci.yml' && r.check === 'KÖTELEZŐ checkek').status, 'FAIL', 'Háromfázisú / Lint hiányzik');
  assert.equal(rows.find((r) => r.check === 'R5.17 Playwright E2E').status, 'PASS');
  assert.equal(rows.find((r) => r.check === 'R5.17 Unit Tests').status, 'PASS');
  const wrongMode = auditRequired([['ci.yml', GOOD + ev('verify-evidence', 'Playwright E2E', 'e2e') + ev('unit-evidence', 'Unit Tests', 'e2e')]]);
  assert.equal(wrongMode.find((r) => r.check === 'R5.17 Unit Tests').status, 'FAIL', 'a Unit Tests a unit-sort ellenőrizze');
  const guarded = auditRequired([['ci.yml', GOOD + ev('verify-evidence', 'Playwright E2E', 'e2e').replace('    runs-on', "    if: github.event.pull_request.draft != true\n    runs-on")]]);
  assert.equal(guarded.find((r) => r.check === 'R5.17 Playwright E2E').status, 'FAIL', 'if-fel kimaradhatna (skipped = hiba a merge-kapuban)');
  assert.equal(REQUIRED_CHECKS.length, 4);
});

test('main: FAIL ⇒ exit 1, PASS ⇒ exit 0 (table output)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gate-wf-'));
  try {
    const good = join(dir, 'good.yml');
    const bad = join(dir, 'bad.yml');
    writeFileSync(good, GOOD);
    writeFileSync(bad, GOOD.replace('timeout-minutes: 10', 'timeout-minutes: 60'));
    const out = [];
    assert.equal(main(['--no-actionlint', good], (l) => out.push(l)), 0);
    assert.match(out.join('\n'), /A13 nincs E2E\s+PASS/);
    assert.equal(main(['--no-actionlint', bad], () => {}), 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the repository workflows pass the audit (GH-COST-GUARD R5/R6)', () => {
  const out = [];
  const code = main(['--no-actionlint', '--dir', join(root, '.github', 'workflows')], (l) => out.push(l));
  assert.equal(code, 0, out.join('\n'));
});

test('R5.13: job-level writes with a read-only top level pass; a top-level write warns', () => {
  const job = GOOD.replace('    runs-on: ubuntu-latest\n', '    runs-on: ubuntu-latest\n    permissions:\n      contents: read\n      pull-requests: write\n');
  assert.equal(status(auditWorkflow('w.yml', job), 'R5.13'), 'PASS');
  const top = GOOD.replace('permissions:\n  contents: read', 'permissions:\n  contents: read\n  pull-requests: write');
  assert.equal(status(auditWorkflow('w.yml', top), 'R5.13'), 'WARN');
});

test('R7.1: a comment mentioning Copilot is not a request', () => {
  assert.equal(status(auditWorkflow('w.yml', GOOD.replace('# FELELOS', '# Copilot review kérése (@copilot review) tilos.\n# FELELOS')), 'R7.1'), 'PASS');
});

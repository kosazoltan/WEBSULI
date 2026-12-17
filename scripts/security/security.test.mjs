// Dependency-security tools (docs/security/README.md, guide docs/security/FUGGOSEG-BIZTONSAGI-UTMUTATO.md 2.2 / 5).
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { trivyArgs, findings, ignoreFileProblems, runTrivy, SKIP_DIRS } = await import('./trivy-gate.mjs');
const { flattenOverrides, inventoryNames, lockView, resolveFrom, judge, auditOverrides } = await import('./overrides-audit.mjs');
const { summarize, verdict } = await import('./daily-scan.mjs');
const { sbomStats } = await import('./sbom.mjs');

test('trivy gate: fixable HIGH/CRITICAL only, worktrees and node_modules skipped', () => {
  const a = trivyArgs('.');
  for (const flag of ['--ignore-unfixed', '--exit-code', 'HIGH,CRITICAL', 'vuln']) assert.ok(a.includes(flag), flag);
  for (const d of ['.claude', 'node_modules', 'source/node_modules']) {
    assert.ok(SKIP_DIRS.includes(d));
    assert.ok(a.join(' ').includes(`--skip-dirs ${d}`), d);
  }
  assert.equal(a.at(-1), '.');
  assert.ok(a.includes('--ignorefile='), 'neither local nor daily scans may load implicit suppressions');
});

test('trivy gate: findings from the JSON report; missing trivy is an environment error (exit 2 path)', () => {
  const report = { Results: [{ Target: 'source/package-lock.json', Vulnerabilities: [
    { PkgName: 'ws', InstalledVersion: '8.21.3', FixedVersion: '8.23.0', Severity: 'HIGH', VulnerabilityID: 'CVE-1' }] }, { Target: 'x' }] };
  assert.deepEqual(findings(report), [{ target: 'source/package-lock.json', pkg: 'ws', installed: '8.21.3', fixed: '8.23.0', severity: 'HIGH', id: 'CVE-1' }]);
  assert.deepEqual(findings({}), []);
  const missing = runTrivy('.', () => ({ error: Object.assign(new Error('spawn trivy ENOENT'), { code: 'ENOENT' }), status: null }));
  assert.match(missing.env, /trivy not runnable \(ENOENT\)/);
  const garbage = runTrivy('.', () => ({ status: 1, stdout: 'not json', stderr: 'boom' }));
  assert.match(garbage.env, /no JSON/);
  const clean = runTrivy('.', () => ({ status: 0, stdout: JSON.stringify({ Results: [] }), stderr: '' }));
  assert.deepEqual(clean, { status: 0, items: [] });
});

test('trivy gate: a .trivyignore.yaml rule needs a statement and an unexpired expired_at', () => {
  const good = 'vulnerabilities:\n  - id: CVE-1\n    statement: no fixed version upstream\n    expired_at: 2027-01-01\n';
  assert.deepEqual(ignoreFileProblems(good, '2026-12-03'), []);
  assert.equal(ignoreFileProblems(good, '2027-02-01').length, 1, 'expired');
  assert.equal(ignoreFileProblems('vulnerabilities:\n  - id: CVE-2\n', '2026-12-03').length, 2, 'no statement, no expiry');
});

test('trivy gate: field order and YAML layout cannot hide exceptions', () => {
  const check = (rules) => ignoreFileProblems(rules, '2026-12-17');
  assert.deepEqual(check("vulnerabilities:\n- statement: >-\n    Waiting for a fix\n  expired_at: '2027-01-01'\n  id: CVE-1\n"), []);
  assert.ok(check('vulnerabilities: [{statement: pending, id: CVE-2}]').length);
  assert.ok(check('vulnerabilities: [{expired_at: 2027-02-29, id: CVE-3, statement: pending}]').length);
  assert.ok(check('vulnerabilities: [{expired_at: 2027-03-01, id: CVE-4, statement: " "}]').length);
  assert.ok(check('vulnerabilities:\n- statement: pending\n  id: CVE-5\n  expired_at: 2026-01-01').length);
  assert.ok(check('vulnerabilities: [{id: CVE-6, id: CVE-7, statement: reason, expired_at: 2027-01-01}]').length);
  assert.ok(check('vulnerabilities: [').length);
  assert.ok(check('vulnerabilities: {id: CVE-8}').length);
  assert.ok(check('vulnerabilities: [null]').length);
});

const semver = (() => { try { return createRequire(join(root, 'source', 'package.json'))('semver'); } catch { return null; } })();

test('overrides: nested and selector keys flatten to package names with their parent chain', () => {
  assert.deepEqual(flattenOverrides({ axios: '1.20.0', 'engine.io-client': { ws: '^8.23.1' }, 'foo@^1': '1.2.3', '@x/y@2': '2.0.1' }), [
    { name: 'axios', spec: '1.20.0', path: [] },
    { name: 'ws', spec: '^8.23.1', path: ['engine.io-client'] },
    { name: 'foo', spec: '1.2.3', path: [] },
    { name: '@x/y', spec: '2.0.1', path: [] },
  ]);
  assert.deepEqual([...inventoryNames('| `axios` | `1.20.0` | x | y |\n| tar | gone |\n|---|')], ['axios']);
});

test('overrides: resolution walks from the nested copy up to the hoisted one', () => {
  const lock = { packages: { 'node_modules/ws': { version: '8.23.1' }, 'node_modules/a/node_modules/ws': { version: '7.5.10' }, 'node_modules/a': {}, 'node_modules/b': {} } };
  assert.equal(resolveFrom(lock, 'node_modules/a', 'ws'), 'node_modules/a/node_modules/ws');
  assert.equal(resolveFrom(lock, 'node_modules/b', 'ws'), 'node_modules/ws');
  assert.equal(resolveFrom(lock, 'node_modules/b', 'nope'), null);
});

test('overrides: a pin below the parent floor or holding back a major line fails; orphan and missing inventory fail', { skip: !semver && 'semver not installed' }, () => {
  const inv = new Set(['x']);
  const lock = (v, range) => ({ packages: { '': { dependencies: { p: '1' } }, 'node_modules/x': { version: v }, 'node_modules/p': { dependencies: { x: range } } } });
  const j = (spec, v, range, inventory = inv) => judge({ name: 'x', spec, path: [] }, lockView(lock(v, range), 'x'), semver, inventory);
  assert.deepEqual(j('^2.1.0', '2.1.0', '^2.0.0').fail, [], 'within the parent range');
  assert.match(j('1.4.0', '1.4.0', '^2.0.0').fail.join(), /holds back a major line/, 'BOM-style major downgrade');
  assert.match(j('~2.0.1', '2.0.1', '^2.3.0').fail.join(), /below .* floor 2\.3\.0/, 'stale CVE pin under the parent');
  assert.match(j('^2.0.0', '2.1.0', '^2.0.0', new Set()).fail.join(), /missing from docs\/security\/dependency-overrides\.md/);
  assert.match(judge({ name: 'gone', spec: '^7', path: [] }, { copies: [], parents: [] }, semver, new Set(['gone'])).fail.join(), /orphan pin/);
  assert.match(j('3.0.0', '3.0.0', '^2.0.0').warn.join(), /exact pin/);
  assert.match(j('^3.0.0', '3.0.0', '^2.0.0').warn.join(), /upward pin past node_modules\/p/);
});

test('overrides: the committed manifests, lockfile and inventory agree (no blocking item)', { skip: !semver && 'semver not installed' }, () => {
  const manifests = ['package.json', 'source/package.json'].map((file) => ({ file, json: JSON.parse(readFileSync(join(root, file), 'utf8')) }));
  const r = auditOverrides({ manifests, lock: JSON.parse(readFileSync(join(root, 'source', 'package-lock.json'), 'utf8')), semver,
    inventoryMd: readFileSync(join(root, 'docs', 'security', 'dependency-overrides.md'), 'utf8') });
  assert.deepEqual(r.fail, []);
  assert.ok(r.count >= 1);
});

test('daily scan: summary numbers and the findings verdict', () => {
  const s = summarize({
    trivy: { Results: [{ Target: 'l', Vulnerabilities: [{ PkgName: 'a', InstalledVersion: '1', Severity: 'CRITICAL' }, { PkgName: 'a', InstalledVersion: '1', Severity: 'HIGH' }] }] },
    osv: { results: [{ packages: [{ package: { name: 'a', ecosystem: 'npm' }, vulnerabilities: [{ id: 'GHSA-1' }, { id: 'GHSA-2' }] }] }] },
    auditFull: { metadata: { vulnerabilities: { high: 3, critical: 0, total: 9 } } },
    auditProd: { metadata: { vulnerabilities: { high: 1, critical: 0 } } },
    leaks: [{}, {}],
  });
  assert.equal(s.trivyFixableHighCritical, 2);
  assert.equal(s.trivyCritical, 1);
  assert.deepEqual(s.trivyPackages, ['a@1']);
  assert.equal(s.osvVulnerabilities, 2);
  assert.deepEqual(s.osvEcosystems, ['npm']);
  assert.equal(verdict(s).length, 3);
  assert.deepEqual(verdict(summarize({ trivy: {}, osv: {}, auditFull: {}, auditProd: { metadata: { vulnerabilities: { moderate: 4 } } }, leaks: [] })), []);
});

test('sbom: only a non-empty CycloneDX document is accepted', () => {
  assert.equal(sbomStats({ bomFormat: 'CycloneDX', specVersion: '1.5', components: [{}, {}] }).components, 2);
  assert.equal(sbomStats({ bomFormat: 'CycloneDX', components: [] }).ok, false);
  assert.equal(sbomStats({ spdxVersion: 'SPDX-2.3' }).ok, false);
});

test('prevention wiring: trivy + overrides jobs in gate:full, trivy step in gate:pr, gitleaks in G1, dependabot grouped', () => {
  const ci = readFileSync(join(root, 'scripts', 'qa', 'ci-local.mjs'), 'utf8');
  assert.match(ci, /id: 'trivy'.*scripts\/security\/trivy-gate\.mjs/);
  assert.match(ci, /id: 'overrides'.*scripts\/security\/overrides-audit\.mjs/);
  assert.match(readFileSync(join(root, 'scripts', 'qa', 'gates', 'pre-pr-gate.mjs'), 'utf8'), /scripts\/security\/trivy-gate\.mjs/);
  assert.match(readFileSync(join(root, 'scripts', 'qa', 'gate-commit.mjs'), 'utf8'), /run\('gitleaks', \['git', '--staged'/);
  const dep = readFileSync(join(root, '.github', 'dependabot.yml'), 'utf8');
  // Owner 2026-12-03: security updates only (version updates off), weekly, grouped per ecosystem.
  for (const want of ['package-ecosystem: npm', 'package-ecosystem: github-actions', 'applies-to: security-updates', 'interval: weekly']) assert.ok(dep.includes(want), want);
  assert.equal((dep.match(/^\s+open-pull-requests-limit: 0$/gm) || []).length, 2, 'version updates must stay disabled');
  assert.ok(!/applies-to: version-updates/.test(dep), 'no version-update group');
  assert.ok(existsSync(join(root, 'docs', 'security', 'FUGGOSEG-BIZTONSAGI-UTMUTATO.md')));
});

const { mkdtempSync, readdirSync, rmSync, writeFileSync, mkdirSync } = await import('node:fs');
const { tmpdir } = await import('node:os');
const { withExportedTree } = await import('./lib.mjs');
const { dailyScan } = await import('./daily-scan.mjs');

function securityOutput(t) {
  const dir = mkdtempSync(join(tmpdir(), 'websuli-export-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function fakeGit(cmd, args, { env }) {
  assert.equal(cmd, 'git');
  if (args[0] === 'rev-parse') return { code: 0, stdout: 'a'.repeat(40) };
  const { GIT_INDEX_FILE: index, GIT_WORK_TREE: src } = env;
  assert.equal(dirname(index), dirname(src));
  assert.deepEqual(readdirSync(src), [], 'checkout starts empty');
  if (args[0] === 'read-tree') writeFileSync(index, 'private', { flag: 'wx' });
  else {
    assert.equal(args[0], 'checkout-index');
    assert.equal(readFileSync(index, 'utf8'), 'private');
    writeFileSync(join(src, 'entry'), 'tracked');
  }
  return { code: 0 };
}

test('security export: nested exports leave earlier trees and indexes intact', (t) => {
  const dir = securityOutput(t);
  const old = ['src', `.work-${process.pid}`, '.export-existing'];
  for (const name of old) {
    mkdirSync(join(dir, name));
    writeFileSync(join(dir, name, 'entry'), 'other tree');
    writeFileSync(join(dir, name + '.index'), 'other index');
  }
  withExportedTree(root, 'HEAD', dir, (first) => {
    withExportedTree(root, 'HEAD', dir, (second) => {
      assert.notEqual(first.scratch, second.scratch);
      assert.equal(readFileSync(join(second.src, 'entry'), 'utf8'), 'tracked');
    }, fakeGit);
    assert.equal(readFileSync(join(first.src, 'entry'), 'utf8'), 'tracked');
    assert.equal(readFileSync(join(first.scratch, 'index'), 'utf8'), 'private');
  }, fakeGit);
  assert.equal(readdirSync(dir).length, old.length * 2);
  for (const name of old) {
    assert.equal(readFileSync(join(dir, name, 'entry'), 'utf8'), 'other tree');
    assert.equal(readFileSync(join(dir, name + '.index'), 'utf8'), 'other index');
  }
});

test('security export: clean partial trees, locks and indexes after failures at any stage', (t) => {
  const dir = securityOutput(t);
  for (const fail of ['read-tree', 'checkout-index', 'consumer']) {
    const exec = (cmd, args, opts) => {
      const result = fakeGit(cmd, args, opts);
      if (args[0] !== fail) return result;
      writeFileSync(opts.env.GIT_INDEX_FILE + '.lock', 'partial');
      return { code: 1, stderr: fail };
    };
    assert.throws(() => withExportedTree(root, 'HEAD', dir, () => { throw new Error('consumer'); }, exec), new RegExp(fail));
    assert.deepEqual(readdirSync(dir), []);
  }
});

test('daily scan: cached findings persist, failed forced rerun cannot reuse old gitleaks or clean verdict', (t) => {
  const dir = securityOutput(t);
  const opts = { dir, date: '2026-12-17', ref: 'HEAD', noFetch: true };
  const scan = (leaks) => dailyScan({ ...opts, force: true }, (cmd, args, options) => {
    if (args[0] === '--version') return { code: 0 };
    if (cmd === 'git') return fakeGit(cmd, args, options);
    if (cmd === 'trivy') return { code: 0, stdout: '{"Results":[]}' };
    if (cmd === 'osv-scanner') return { code: 0, stdout: '{"results":[]}' };
    if (cmd === 'gitleaks') {
      if (leaks) writeFileSync(args[args.indexOf('--report-path') + 1], JSON.stringify(leaks));
      return { code: leaks?.length ? 1 : 0 };
    }
    return { code: 0, stdout: '{"metadata":{"vulnerabilities":{"high":0,"critical":0,"total":0}}}' };
  });
  let calls = 0;
  const cached = () => dailyScan(opts, () => { calls++; throw new Error('unexpected scan'); });
  assert.equal(scan([{}]), 1);
  assert.equal(cached(), 1);
  const summary = join(dir, 'summary.json');
  const previous = JSON.parse(readFileSync(summary, 'utf8'));
  writeFileSync(summary, JSON.stringify({ ...previous, reasons: [] }));
  assert.equal(cached(), 1, 'a stale reasons list cannot hide a nonzero finding count');
  assert.equal(scan([]), 0);
  assert.equal(cached(), 0);
  assert.equal(scan(null), 2);
  assert.equal(cached(), 2);
  for (const malformed of ['{', '{}', '{"reasons":[]}']) {
    writeFileSync(join(dir, 'summary.json'), malformed);
    assert.equal(cached(), 2);
  }
  assert.equal(calls, 0);
  assert.ok(!readdirSync(dir).some((name) => name.startsWith('.export-')));
});

test('trivy gate: a plain ignore file blocks the gate, including alongside valid YAML', async (t) => {
  const { ignorePolicyProblems } = await import('./trivy-gate.mjs');
  const dir = securityOutput(t);
  assert.deepEqual(ignorePolicyProblems(dir), []);
  writeFileSync(join(dir, '.trivyignore'), 'EXAMPLE-TEST\n');
  assert.match(ignorePolicyProblems(dir).join(' '), /\.trivyignore /);
  writeFileSync(join(dir, '.trivyignore.yaml'), 'vulnerabilities: []\n');
  assert.equal(ignorePolicyProblems(dir).length, 1);
  writeFileSync(join(dir, '.trivyignore.yaml'), 'vulnerabilities: [{id: TEST}]\n');
  assert.equal(ignorePolicyProblems(dir).length, 3);
});

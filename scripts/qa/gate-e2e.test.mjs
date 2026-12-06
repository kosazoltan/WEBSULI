// E2E-LOCAL-MODEL-USE S8 runner guard (docs/specs/2026-12-02-gh-g1g2-kapuk.md).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { lockState, summarize, classifyExit, e2eStats, harnessContainers, expiredExemptions, updateFailHistory, mergeReports, keepTests, STALE_MS, HARD_LIMIT_MS, LOCK } = await import('./gate-e2e.mjs');

test('S6: host lock in the OS temp dir; dead pid or > 45 min is stale', () => {
  assert.match(LOCK, /e2e-host\.lock$/);
  assert.equal(STALE_MS, 45 * 60e3);
  assert.equal(HARD_LIMIT_MS, 30 * 60e3);
  const now = Date.parse('2026-12-02T12:00:00Z');
  const c = (pid, min) => JSON.stringify({ repo: 'r', agent: 'a', pid, started_utc: new Date(now - min * 60e3).toISOString() });
  assert.equal(lockState('', now), 'free');
  assert.equal(lockState(c(1, 5), now, () => true), 'held');
  assert.equal(lockState(c(1, 5), now, () => false), 'stale');
  assert.equal(lockState(c(1, 46), now, () => true), 'stale');
  assert.equal(lockState('{broken', now, () => true), 'stale');
});

const failing = (n) => ({ file: 'a.spec.ts', line: 10 + n, title: `t${n}`, tests: [{ status: 'unexpected', results: [{ error: { message: Array.from({ length: 50 }, (_, i) => `err ${i}`).join('\n') }, attachments: [{ name: 'trace', path: `C:/x/trace${n}.zip` }] }] }] });

test('S4.2: summary — ≤ 5 failed tests, ≤ 30 error lines each, artefact paths, flaky list, ≤ 200 lines', () => {
  const report = { stats: { expected: 1, unexpected: 7, flaky: 1 }, suites: [{ title: 'a.spec.ts', specs: [...Array.from({ length: 7 }, (_, i) => failing(i)), { file: 'a.spec.ts', line: 99, title: 'fl', tests: [{ status: 'flaky' }] }] }] };
  const s = summarize(report, { head: 'abc' });
  const lines = s.trimEnd().split('\n');
  assert.ok(lines.length <= 200);
  assert.match(lines[0], /^gate:e2e FAIL head=abc passed=1 failed=7 flaky=1/);
  assert.equal((s.match(/^FAILED /gm) || []).length, 5);
  assert.ok(s.includes('a.spec.ts:10 › t0'));
  assert.ok(!s.includes('err 30'), 'at most 30 error lines per test');
  assert.ok(s.includes('artefact: trace C:/x/trace0.zip'));
  assert.ok(s.includes('a.spec.ts:99 › fl'));
  const huge = summarize({ stats: {}, suites: [] }, { extra: Array.from({ length: 500 }, (_, i) => `x${i}`) });
  assert.equal(huge.trimEnd().split('\n').length, 200);
});

test('S8 exit codes: 0 PASS, 1 test FAIL (flaky too, timeout too), 2 environment', () => {
  const ok = { stats: { expected: 3, unexpected: 0, flaky: 0 } };
  assert.equal(classifyExit({ code: 0, timedOut: false, out: '', report: ok }), 0);
  assert.equal(classifyExit({ code: 0, timedOut: false, out: '', report: { stats: { expected: 3, flaky: 1 } } }), 1);
  assert.equal(classifyExit({ code: 1, timedOut: false, out: '', report: { stats: { expected: 2, unexpected: 1 } } }), 1);
  assert.equal(classifyExit({ code: 1, timedOut: true, out: '', report: null }), 1);
  assert.equal(classifyExit({ code: 1, timedOut: false, out: 'Error: listen EADDRINUSE', report: null }), 2);
  assert.equal(classifyExit({ code: 1, timedOut: false, out: "browserType.launch: Executable doesn't exist", report: { stats: { expected: 0, unexpected: 0 } } }), 2);
  assert.deepEqual(e2eStats(ok), { passed: 3, failed: 0, flaky: 0, skipped: 0, block: false });
});

test('S4.5: playwright html reporter never opens; the spec copy is in the repo root', () => {
  const cfg = readFileSync(join(root, 'source', 'playwright.config.ts'), 'utf8');
  assert.match(cfg, /\['html', \{ open: 'never' \}\]/);
  assert.match(readFileSync(join(root, 'E2E_HELYI_FUTTATAS_MODELLHASZNALAT_SPEC.md'), 'utf8'), /E2E-LOCAL-MODEL-USE v1\.0\.0/);
});

test('a killed run is never summarised as PASS; the harness containers are found by name for cleanup', () => {
  assert.match(summarize({}, { head: 'h', exit: 1, extra: ['HARD LIMIT'] }), /^gate:e2e FAIL /);
  assert.match(summarize({}, { head: 'h', exit: 2 }), /^gate:e2e ENV-FAIL /);
  assert.deepEqual(harnessContainers('[E2E-HARNESS] Disposable PostgreSQL 17 ready: container websuli-e2e-fa4ec8eba0b8, 127.0.0.1:1 (loopback only).\nother'), ['websuli-e2e-fa4ec8eba0b8']);
});

test('Windows-only exemptions expire (≤ 30 days, missing date = expired); configs come from the own list', () => {
  assert.equal(expiredExemptions([{ mert: '2026-12-02', lejarat: '2027-01-01' }], '2026-12-02').length, 0);
  assert.equal(expiredExemptions([{ mert: '2026-12-02', lejarat: '2027-01-01' }], '2027-01-02').length, 1);
  assert.equal(expiredExemptions([{ mert: '2026-12-02' }], '2026-12-02').length, 1);
  assert.equal(expiredExemptions([{ mert: '2026-12-02', lejarat: '2027-03-01' }], '2026-12-02').length, 1);
  const own = JSON.parse(readFileSync(join(root, 'scripts', 'qa', 'e2e-local-configs.json'), 'utf8')).configs;
  assert.ok(own.length >= 6 && own.every((c) => /^playwright\.[a-z0-9-]+\.config\.ts$/.test(c)));
  assert.ok(!readFileSync(join(root, 'scripts', 'qa', 'gate-e2e.mjs'), 'utf8').includes("'ci.yml'"));
});

test('S5 F10: three consecutive failing runs of the same test → HALT counter; a pass resets', () => {
  const rep = (status) => ({ suites: [{ title: 'a.spec.ts', specs: [{ file: 'a.spec.ts', line: 3, title: 't', tests: [{ status }] }] }] });
  let h = {};
  for (let i = 0; i < 3; i += 1) h = updateFailHistory(h, rep(i === 1 ? 'flaky' : 'unexpected'), `h${i}`);
  assert.equal(h['a.spec.ts:3 › t'].count, 3);
  assert.deepEqual(updateFailHistory(h, rep('expected'), 'h4'), {});
});

test('part reports merge into one report', () => {
  const m = mergeReports([{ stats: { expected: 2, unexpected: 1, flaky: 0, skipped: 0 }, suites: [1] }, { stats: { expected: 3, flaky: 1 }, suites: [2] }]);
  assert.deepEqual(m.stats, { expected: 5, unexpected: 1, flaky: 1, skipped: 0 });
  assert.deepEqual(m.suites, [1, 2]);
});

test('owner 2026-12-02: gate:e2e holds the nehez.sh lock exclusively (outer), then the host E2E lock', () => {
  const src = readFileSync(join(root, 'scripts', 'qa', 'gate-e2e.mjs'), 'utf8');
  assert.match(src, /NEHEZ_KIZAR: '1'/);
  assert.ok(src.indexOf('releaseNehez = await holdNehez()') < src.indexOf('release = await acquireLock()'));
});

test('measured E2E fix: WebGL / timing-sensitive specs run in the heavy group with ≤ 2 workers', () => {
  const cfg = JSON.parse(readFileSync(join(root, 'scripts', 'qa', 'e2e-local-configs.json'), 'utf8'));
  const re = new RegExp(cfg.heavy.pattern);
  for (const f of ['game-handedness.spec.ts', 'brainrot-play.spec.ts', 'blockcraft-play.spec.ts', 'support/game-mobile-quality.ts', 'workflow-x.spec.ts'.replace('workflow-x', 'space-asteroid-play')]) assert.ok(re.test(f), f);
  assert.ok(!re.test('admin-dizajn.spec.ts'));
  assert.ok(cfg.heavy.workers <= 2 && cfg.heavy.parts >= 2);
  const list = { suites: [{ specs: [{ file: 'a.spec.ts' }, { file: 'game-x.spec.ts' }], suites: [{ specs: [{ file: 'game-y.spec.ts' }] }] }] };
  const kept = keepTests(list, (s) => re.test(s.file));
  assert.deepEqual(kept.suites[0].specs.map((s) => s.file), ['game-x.spec.ts']);
  assert.deepEqual(kept.suites[0].suites[0].specs.map((s) => s.file), ['game-y.spec.ts']);
});

test('owner 2026-12-02: learning-db budget 600 s, run under the exclusive heavy lock in gate:full', async () => {
  assert.match(readFileSync(join(root, 'source', 'scripts', 'run-learning-db-tests.ts'), 'utf8'), /\}, 600_000\);/);
  const { buildPlan } = await import('./ci-local.mjs');
  const ld = buildPlan({ mode: 'full' }).find((j) => j.id === 'learning-db');
  assert.ok(JSON.stringify(ld).includes('nehez.sh') || process.env.GATE_E2E_NO_NEHEZ === '1');
});

test('measured E2E fix: every spec runs on the explicit SwiftShader ANGLE backend (no startup WebGL context loss)', () => {
  const cfg = readFileSync(join(root, 'source', 'playwright.config.ts'), 'utf8');
  assert.match(cfg, /launchOptions: \{ args: \['--use-angle=swiftshader', '--enable-unsafe-swiftshader'\] \}/);
  // one browser project: no spec is excluded from the deterministic backend (JATEKTESZT-STABIL)
  assert.equal((cfg.match(/name: '/g) || []).length, 1);
  assert.doesNotMatch(cfg, /testIgnore:/);
});
test('E2E-GPU-FELSZABADITAS: releaseGpu unloads only the local models, never fails the gate', async () => {
  const { releaseGpu, GPU_MODELS } = await import('./gate-e2e.mjs');
  assert.deepEqual(GPU_MODELS, ['gemma4:26b', 'mxbai-embed-large']);
  const ps = 'NAME                        ID              SIZE      PROCESSOR    CONTEXT    RUNNER      UNTIL\ngemma4:26b                  001e5dafc3c7    1.1 GB    100% GPU     32768      llamacpp    4 minutes from now\nmxbai-embed-large:latest    468836162de7    624 MB    100% GPU     512        llamacpp    4 minutes from now\nqwen3:8b                    aaaaaaaaaaaa    5 GB      100% GPU     4096       llamacpp    4 minutes from now\n';
  const calls = [];
  const quiet = () => {};
  const stopped = releaseGpu({ run: (a) => { calls.push(a.join(' ')); return a[0] === 'ps' ? ps : ''; }, log: quiet, env: {} });
  assert.deepEqual(stopped, ['gemma4:26b', 'mxbai-embed-large:latest']);
  assert.deepEqual(calls, ['ps', 'stop gemma4:26b', 'stop mxbai-embed-large:latest']);
  // Ollama missing / not running: no exception, nothing stopped
  assert.deepEqual(releaseGpu({ run: () => { throw new Error('ENOENT'); }, log: quiet, env: {} }), []);
  // a failing stop does not stop the others
  const c2 = [];
  const s2 = releaseGpu({ run: (a) => { c2.push(a.join(' ')); if (a[0] === 'stop' && a[1] === 'gemma4:26b') throw new Error('x'); return a[0] === 'ps' ? ps : ''; }, log: quiet, env: {} });
  assert.deepEqual(s2, ['mxbai-embed-large:latest']);
  assert.equal(c2.length, 3);
  // opt-out
  let called = false;
  assert.deepEqual(releaseGpu({ run: () => { called = true; return ps; }, log: quiet, env: { GATE_E2E_KEEP_GPU: '1' } }), []);
  assert.equal(called, false);
  // main() unloads after the locks are held
  const src = readFileSync(join(root, 'scripts', 'qa', 'gate-e2e.mjs'), 'utf8');
  assert.match(src, /release = await acquireLock\(\);\r?\n\s*releaseGpu\(\);/);
});

test('E2E-PR-ERINTETT: keepByFile filters by the loaded spec file (top suite) + test title; erintettParts stays under 20 min', async () => {
  const { keepByFile, erintettParts } = await import('./gate-e2e.mjs');
  const list = { suites: [
    { title: 'game-mobile-quality.spec.ts', file: 'game-mobile-quality.spec.ts', specs: [], suites: [{ title: 'speed', file: 'support/game-mobile-quality.ts', specs: [{ file: 'support/game-mobile-quality.ts', title: 'q1' }] }] },
    { title: 'websuli.spec.ts', file: 'websuli.spec.ts', specs: [{ file: 'websuli.spec.ts', title: 'Főoldal' }, { file: 'websuli.spec.ts', title: 'Más' }] },
  ] };
  const kept = keepByFile(list, (file, title) => file === 'game-mobile-quality.spec.ts' || title === 'Főoldal');
  assert.deepEqual(kept.suites[0].suites[0].specs.map((s) => s.title), ['q1']);
  assert.deepEqual(kept.suites[1].specs.map((s) => s.title), ['Főoldal']);
  assert.equal(list.suites[1].specs.length, 2); // input untouched
  assert.equal(erintettParts(0, 5), 1);
  assert.equal(erintettParts(1100, 5), 1);
  assert.equal(erintettParts(2500, 5), 3);
  assert.equal(erintettParts(99999, 5), 5);
});

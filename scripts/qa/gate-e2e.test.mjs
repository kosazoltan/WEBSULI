// E2E-LOCAL-MODEL-USE S8 runner guard (docs/specs/2026-12-02-gh-g1g2-kapuk.md).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { lockState, summarize, classifyExit, e2eStats, harnessContainers, expiredExemptions, updateFailHistory, mergeReports, keepTests, STALE_MS, HARD_LIMIT_MS, LOCK } = await import('./gate-e2e.mjs');

test('E2E-REPO-ZAR (S6 1.2.0): per-repo lock e2e-<slug>.lock in the OS temp dir (no host lock); 30 min part limit', () => {
  assert.match(LOCK, /e2e-websuli\.lock$/);
  assert.doesNotMatch(LOCK, /e2e-host\.lock/);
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

test('E2E-UNIT-NEM-FED (owner 2026-12-05): gate:e2e holds the repo lock AND the exclusive nehez.sh lock; no e2e-host.lock, no shared flag', () => {
  const src = readFileSync(join(root, 'scripts', 'qa', 'gate-e2e.mjs'), 'utf8');
  assert.doesNotMatch(src, /e2e-host\.lock/);
  assert.match(src, /NEHEZ_KIZAR: exclusive \? '1'/); assert.match(src, /exclusive = true, label = 'gate:e2e'/); // all nehez.sh slots: unit / tsc / build under nehez.sh wait for the E2E, and vice versa
  assert.match(src, /await acquireE2eLocks\(/); // main takes both locks (nehez outer, repo inner) before any E2E child
  assert.doesNotMatch(src, /'nehez-held\.flag'/); // the shared flag file let one holder delete the next one's flag
  assert.match(src, /acquire(?:OrInherit)?RepoLock\(/); // inherits under a holder (repo-lock.test.mjs TEST-E2E-ZAR)
  assert.match(src, /currentBudget\(/); // repo-lock.mjs budgetWorkers() over live locks, cores, free RAM, CPU
  assert.match(src, /RESOURCE_LIMITED|limited/);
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

test('E2E-REPO-ZAR: learning-db budget 600 s, run under the REPO lock (not nehez.sh) in gate:full', async () => {
  assert.match(readFileSync(join(root, 'source', 'scripts', 'run-learning-db-tests.ts'), 'utf8'), /\}, 600_000\);/);
  const { buildPlan } = await import('./ci-local.mjs');
  const ld = buildPlan({ mode: 'full' }).find((j) => j.id === 'learning-db');
  const flat = JSON.stringify(ld);
  assert.ok(flat.includes('repo-lock.mjs') && flat.includes('"run"'), flat);
  assert.doesNotMatch(flat, /nehez\.sh|NEHEZ_KIZAR/);
  assert.doesNotMatch(readFileSync(join(root, 'scripts', 'qa', 'ci-local.mjs'), 'utf8'), /NEHEZ_KIZAR|heavyExclusive/);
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
  assert.match(src, /locks = await acquireE2eLocks\(\);\r?\n\s*releaseGpu\(\);/); // E2E-UNIT-NEM-FED: after both locks
});

// E2E-ZAR-STALE-HIBA (measured 12-04, #849): the --extra 30 min hard limit counted the repo-lock wait too.
test('extraDeadline: the --extra hard limit starts when the lock is held, not at process start', async () => {
  const { extraDeadline, HARD_LIMIT_MS: L } = await import('./gate-e2e.mjs');
  assert.equal(extraDeadline(5_000_000), 5_000_000 + L);
  assert.equal(extraDeadline(5_000_000, 1000), 5_001_000);
});

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms = 20_000) {
  const t0 = Date.now();
  while (!fn()) { if (Date.now() - t0 > ms) throw new Error('waitFor timed out'); await pause(20); }
}

test('E2E-UNIT-NEM-FED: per-run nehez flag; a finishing holder never deletes a newer holder\'s flag', async () => {
  const { nehezFlag, hold } = await import('./gate-e2e.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'nehez-flag-'));
  const opts = (pid, isAlive) => ({ pid, isAlive, sleep: () => pause(5), refresh: () => {} });
  try {
    assert.match(nehezFlag(111, dir), /nehez-held\.111\.flag$/);
    assert.notEqual(nehezFlag(111, dir), nehezFlag(222, dir));
    // Two holders back to back: the first one's parent exits → it removes ITS flag only; the second one's stays.
    const fa = nehezFlag(111, dir);
    const fb = nehezFlag(222, dir);
    let aliveA = true;
    const a = hold(fa, 111, opts(9001, () => aliveA));
    await waitFor(() => existsSync(fa));
    const b = hold(fb, 222, opts(9002, () => true));
    await waitFor(() => existsSync(fb));
    aliveA = false;
    await a;
    assert.equal(existsSync(fa), false);
    assert.equal(readFileSync(fb, 'utf8'), 'held 9002');
    rmSync(fb); // released by its gate:e2e → the holder exits
    await b;
    // The same path taken over by a newer holder (pid reuse): the old holder exits WITHOUT deleting it.
    const f = nehezFlag(333, dir);
    const old = hold(f, 333, opts(9003, () => true));
    await waitFor(() => existsSync(f));
    writeFileSync(f, 'held 9004');
    await old;
    assert.equal(readFileSync(f, 'utf8'), 'held 9004');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('E2E-UNIT-NEM-FED: E2E does not start while a heavy nehez.sh step runs (mock lock); the deadline starts after BOTH locks', async () => {
  const { acquireE2eLocks, holdNehez, nehezFlag, extraDeadline, HARD_LIMIT_MS: L } = await import('./gate-e2e.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'nehez-mock-'));
  try {
    const events = [];
    let heavyDone;
    const heavy = new Promise((r) => { heavyDone = r; }); // a unit suite inside nehez.sh holds a slot
    const flag = nehezFlag(4242, dir);
    const spawnHolder = () => {
      heavy.then(() => { writeFileSync(flag, 'held 4243'); events.push('nehez-held'); });
      return { pid: 0, exitCode: null };
    };
    let clock = 1000;
    const p = acquireE2eLocks({
      nehez: () => holdNehez({ log: () => {}, env: {}, nehezSh: fileURLToPath(import.meta.url), flag, spawnHolder, pollMs: 5, kill: () => {} }),
      repo: async () => { events.push('repo-lock'); clock = 5000; return Object.assign(() => events.push('repo-released'), { inherited: false }); },
      inheritedRun: () => false,
      now: () => clock,
    });
    await pause(80);
    assert.deepEqual(events, []); // still waiting: no repo lock, so no E2E child either
    heavyDone();
    const locks = await p;
    assert.deepEqual(events, ['nehez-held', 'repo-lock']);
    assert.equal(locks.lockedAt, 5000); // taken after both locks, not at process start (clock was 1000)
    assert.equal(extraDeadline(locks.lockedAt), 5000 + L);
    const other = nehezFlag(4244, dir);
    writeFileSync(other, 'held 1');
    locks.release();
    locks.releaseNehez();
    assert.equal(existsSync(flag), false);
    assert.equal(existsSync(other), true); // releasing never touches another run's flag
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('E2E-UNIT-NEM-FED: a failing repo lock releases the nehez lock; an inherited run takes no nehez lock', async () => {
  const { acquireE2eLocks } = await import('./gate-e2e.mjs');
  let released = 0;
  await assert.rejects(acquireE2eLocks({ nehez: async () => () => { released += 1; }, repo: async () => { throw new Error('boom'); }, inheritedRun: () => false }), /boom/);
  assert.equal(released, 1);
  let asked = 0;
  const locks = await acquireE2eLocks({ nehez: async () => { asked += 1; return () => {}; }, repo: async () => Object.assign(() => {}, { inherited: true }), inheritedRun: () => true, now: () => 7 });
  assert.equal(asked, 0); // the holding parent already has the nehez lock — asking again would deadlock on our own parent
  assert.equal(locks.lockedAt, 7);
});

test('E2E-UNIT-NEM-FED: the holder keeps its own nehez.sh slots fresh (start), never another step\'s slot', async () => {
  const { refreshNehezSlots } = await import('./gate-e2e.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'nehez-slot-'));
  try {
    const base = join(dir, 'websuli-nehez.lock');
    const flag = join(dir, 'nehez-held.5.flag');
    for (const [d, cmd] of [[base, `D:/w: node gate-e2e.mjs --hold ${flag} 5 `], [`${base}.2`, 'D:/w: npm.cmd test ']]) {
      mkdirSync(d);
      writeFileSync(join(d, 'cmd'), cmd);
      writeFileSync(join(d, 'start'), '1\n');
    }
    assert.equal(refreshNehezSlots(flag, { base, slots: 2, now: () => 7_000_000 }), 1);
    assert.equal(readFileSync(join(base, 'start'), 'utf8').trim(), '7000');
    assert.equal(readFileSync(join(`${base}.2`, 'start'), 'utf8').trim(), '1');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

const realNehez = process.env.NEHEZ_SH || 'D:/repo/Hermes-agent/scripts/websuli-lanc/nehez.sh';
const gitBash = process.platform === 'win32' && existsSync('C:/Program Files/Git/bin/bash.exe') ? 'C:/Program Files/Git/bin/bash.exe' : 'bash';
test('E2E-UNIT-NEM-FED: real nehez.sh (temp NEHEZ_LOCK) — the E2E hold waits for a running heavy step, and a heavy step waits for the hold', { skip: !existsSync(realNehez) && 'nehez.sh not on this host', timeout: 90_000 }, async () => {
  const { holdNehez, nehezFlag } = await import('./gate-e2e.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'nehez-real-'));
  const env = { ...process.env, NEHEZ_LOCK: join(dir, 'nehez.lock'), NEHEZ_SLOTS: '2', NEHEZ_KIZAR: '0' };
  const heavyStep = (ms) => {
    const c = spawn(gitBash, [realNehez, process.execPath, '-e', `setTimeout(() => {}, ${ms})`], { env, stdio: 'ignore', windowsHide: true });
    return new Promise((r) => c.on('exit', (code) => r({ code, at: Date.now() })));
  };
  try {
    const first = heavyStep(2000);
    await waitFor(() => existsSync(join(dir, 'nehez.lock', 'pid')));
    const release = await holdNehez({ env, log: () => {}, nehezSh: realNehez, flag: nehezFlag(process.pid, dir) });
    const heldAt = Date.now();
    const h1 = await first;
    assert.ok(heldAt >= h1.at, `the E2E hold came at ${heldAt}, the heavy step ended at ${h1.at}`);
    const second = heavyStep(0); // a unit suite started while the E2E holds every slot
    await pause(3000);
    const releasedAt = Date.now();
    release();
    const h2 = await second;
    assert.equal(h2.code, 0);
    assert.ok(h2.at >= releasedAt, `the heavy step ended at ${h2.at}, before the E2E released at ${releasedAt}`);
  } finally { await pause(300); rmSync(dir, { recursive: true, force: true }); }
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

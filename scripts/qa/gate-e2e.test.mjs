// E2E-LOCAL-MODEL-USE S8 runner guard (docs/specs/2026-12-02-gh-g1g2-kapuk.md).
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { lockPath, repoSlug } = await import('./repo-lock.mjs');
const { lockState, summarize, classifyExit, e2eStats, harnessContainers, expiredExemptions, updateFailHistory, mergeReports, keepTests, STALE_MS, HARD_LIMIT_MS, LOCK } = await import('./gate-e2e.mjs');

test('E2E-REPO-ZAR (S6 1.2.0): per-repo lock e2e-<slug>.lock in the OS temp dir (no host lock); 30 min part limit', () => {
  // #858 (T0): the slug algorithm, not a hard-coded checkout name (a clone in another directory must pass too)
  assert.equal(LOCK, lockPath(repoSlug(root)));
  assert.equal(dirname(LOCK), tmpdir());
  assert.match(LOCK, /e2e-[^\\/]+\.lock$/);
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
  // #858 (T20): main() takes the deadline from the timestamp after BOTH locks, never from its own start (t0)
  const src = readFileSync(join(root, 'scripts', 'qa', 'gate-e2e.mjs'), 'utf8');
  assert.match(src, /const \{ release, releaseNehez, lockedAt \} = locks;/);
  assert.match(src, /const deadline = extraDeadline\(lockedAt\);/);
  assert.doesNotMatch(src, /extraDeadline\(t0\)|t0 \+ HARD_LIMIT_MS|HARD_LIMIT_MS - \(Date\.now\(\) - t0\)/);
  const main = src.slice(src.indexOf('async function main('));
  assert.ok(main.indexOf('locks = await acquireE2eLocks()') < main.indexOf('extraDeadline(lockedAt)'), 'the deadline is set after the locks');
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
// #858 (E2E-REPO-ZAR, measured 12-06 under gate:push): the caller's lock settings never reach the holders (a leaked
// GATE_E2E_NO_NEHEZ=1 made the E2E hold a no-op), and every child this test starts is killed — whole tree — before the temp lock
// dir goes, also on a failed assertion or a test timeout (a nehez.sh waiting for a slot of a deleted dir loops forever and kept
// the test file alive until the 1800 s gate limit).
const LEAKY_ENV = /^(?:NEHEZ_|WEBSULI_NEHEZ_|GATE_E2E_|CI_LOCAL_)/i;
function isolatedNehezEnv(dir) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !LEAKY_ENV.test(k)));
  return { ...env, NEHEZ_LOCK: join(dir, 'nehez.lock'), NEHEZ_SLOTS: '2', NEHEZ_KIZAR: '0' };
}
function childTracker() {
  const kids = [];
  return {
    track: (c) => { kids.push({ c, exited: c.exitCode !== null ? Promise.resolve() : new Promise((r) => c.once('exit', r)) }); return c; },
    stopAll: async () => {
      for (const { c } of kids) {
        if (c.exitCode !== null) continue;
        try {
          if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(c.pid), '/T', '/F'], { stdio: 'ignore' });
          else process.kill(-c.pid, 'SIGKILL'); // own process group (detached)
        } catch { /* already gone */ }
      }
      await Promise.all(kids.map((k) => k.exited));
    },
  };
}
test('E2E-UNIT-NEM-FED: real nehez.sh (temp NEHEZ_LOCK) — the E2E hold waits for a running heavy step, and a heavy step waits for the hold', { skip: !existsSync(realNehez) && 'nehez.sh not on this host', timeout: 90_000 }, async (t) => {
  const { holdNehez, nehezFlag, defaultSpawnHolder } = await import('./gate-e2e.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'nehez-real-'));
  const env = isolatedNehezEnv(dir);
  const kids = childTracker();
  const heavyStep = (ms) => {
    const c = kids.track(spawn(gitBash, [realNehez, process.execPath, '-e', `setTimeout(() => {}, ${ms})`], { env, stdio: 'ignore', windowsHide: true, detached: process.platform !== 'win32' }));
    return new Promise((r) => c.on('exit', (code) => r({ code, at: Date.now() })));
  };
  const onAbort = () => { kids.stopAll().then(() => rmSync(dir, { recursive: true, force: true })); };
  t.signal.addEventListener('abort', onAbort, { once: true }); // test timeout: no child outlives the test
  try {
    const first = heavyStep(2000);
    await waitFor(() => existsSync(join(dir, 'nehez.lock', 'pid')));
    const release = await holdNehez({ env, log: () => {}, nehezSh: realNehez, flag: nehezFlag(process.pid, dir), spawnHolder: (o) => kids.track(defaultSpawnHolder(o)) });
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
  } finally {
    t.signal.removeEventListener('abort', onAbort);
    await kids.stopAll();
    rmSync(dir, { recursive: true, force: true });
  }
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

// ---- #858 review threads (docs/specs/2026-12-03-e2e-repo-zar.md "Kiegészítés 2026-12-06") ----
test('#858: gate:e2e inside a nehez.sh slot stops at once with an environment error (it would wait for its own slot)', async () => {
  const { gateNehez } = await import('./gate-e2e.mjs');
  const sh = fileURLToPath(import.meta.url); // any existing file stands for nehez.sh
  let asked = 0;
  const hold = async () => { asked += 1; return () => {}; };
  await assert.rejects(gateNehez({ env: {}, nehezSh: sh, insideNehez: () => true, hold, log: () => {} }), (e) => e.env === true && /nehez\.sh/.test(e.message));
  assert.equal(asked, 0);
  const lines = [];
  await gateNehez({ env: {}, nehezSh: sh, insideNehez: () => null, hold, log: (l) => lines.push(l) }); // unknown: asks as before, says so
  assert.equal(asked, 1);
  assert.match(lines.join('\n'), /unknown/i);
  await gateNehez({ env: {}, nehezSh: sh, insideNehez: () => false, hold, log: () => {} });
  assert.equal(asked, 2);
  let probed = 0; // nehez skipped (GATE_E2E_NO_NEHEZ / no nehez.sh) → no process-table query
  await gateNehez({ env: { GATE_E2E_NO_NEHEZ: '1' }, nehezSh: sh, insideNehez: () => { probed += 1; return true; }, hold, log: () => {} });
  await gateNehez({ env: {}, nehezSh: join(tmpdir(), 'no-such-nehez.sh'), insideNehez: () => { probed += 1; return true; }, hold, log: () => {} });
  assert.equal(probed, 0);
  assert.match(readFileSync(join(root, 'scripts', 'qa', 'gate-e2e.mjs'), 'utf8'), /nehez = gateNehez/);
});

test('#858: gate:e2e skips the nehez lock only under a holder that HOLDS it (nehez: true); its own lock says whether it took it', async () => {
  const { nehezInherited, acquireE2eLocks, holdNehez } = await import('./gate-e2e.mjs');
  const now = new Date().toISOString();
  const body = (nehez) => JSON.stringify({ pid: process.pid, started_utc: now, heartbeat_utc: now, kind: 'heavy', ...(nehez ? { nehez: true } : {}) });
  const env = { GATE_E2E_LOCK_HELD: String(process.pid) };
  assert.equal(nehezInherited({ env, content: body(false) }), false, 'a repo-lock run holder has no nehez slot');
  assert.equal(nehezInherited({ env, content: body(true) }), true);
  assert.equal(nehezInherited({ env: {}, content: body(true) }), false);
  let seen;
  const repo = async (o) => { seen = o; return Object.assign(() => {}, { inherited: false }); };
  await acquireE2eLocks({ nehez: async () => () => {}, repo, inheritedRun: () => false });
  assert.equal(seen?.nehez, true);
  const skipped = await holdNehez({ env: { GATE_E2E_NO_NEHEZ: '1' }, nehezSh: fileURLToPath(import.meta.url), log: () => {} });
  assert.equal(skipped.skipped, true);
  await acquireE2eLocks({ nehez: async () => skipped, repo, inheritedRun: () => false });
  assert.equal(seen?.nehez, false);
  const src = readFileSync(join(root, 'scripts', 'qa', 'gate-e2e.mjs'), 'utf8');
  assert.match(src, /acquireOrInheritRepoLock\(\{[^}]*nehez/);
});

test('#858: a holder whose slot wait times out is killed as a tree (own process group on POSIX) and its flag removed', async () => {
  const { holdNehez, nehezFlag, holderSpawnOptions } = await import('./gate-e2e.mjs');
  assert.equal(holderSpawnOptions({ env: {}, exclusive: true, platform: 'linux' }).detached, true);
  assert.equal(holderSpawnOptions({ env: {}, exclusive: true, platform: 'win32' }).detached, false);
  assert.equal(holderSpawnOptions({ env: {}, exclusive: false, platform: 'linux' }).env.NEHEZ_KIZAR, '0');
  const dir = mkdtempSync(join(tmpdir(), 'nehez-timeout-'));
  try {
    const flag = nehezFlag(77, dir);
    const killed = [];
    // the holder gets the slot just as we give up: it must not stay behind holding it
    const kill = (pid) => { killed.push(pid); writeFileSync(flag, 'held 78'); };
    await assert.rejects(holdNehez({ env: {}, nehezSh: fileURLToPath(import.meta.url), flag, spawnHolder: () => ({ pid: 4321, exitCode: null }), waitMs: 30, pollMs: 5, kill, log: () => {} }), /not granted/);
    assert.deepEqual(killed, [4321]);
    assert.equal(existsSync(flag), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('#858: gate:e2e clears its log only after both locks are held (a waiting run never truncates the active run\'s log)', () => {
  const src = readFileSync(join(root, 'scripts', 'qa', 'gate-e2e.mjs'), 'utf8');
  const main = src.slice(src.indexOf('async function main('));
  const trunc = main.indexOf("writeFileSync(logFile, '')");
  assert.ok(trunc > 0, 'the log is still cleared per run');
  assert.ok(trunc > main.indexOf('locks = await acquireE2eLocks()'), 'cleared before the locks are held');
});

test('FULL-FAILFAST: a stopped slot wait (gate:full fail-fast) kills the waiting holder tree and removes the flag; a wait timeout is marked lockTimeout', async () => {
  const { holdNehez, nehezFlag } = await import('./gate-e2e.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'nehez-abort-'));
  try {
    const flag = nehezFlag(79, dir);
    const killed = [];
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 20);
    // the holder gets the slot just as we stop: it must not stay behind holding it
    const kill = (pid) => { killed.push(pid); writeFileSync(flag, 'held 80'); };
    await assert.rejects(holdNehez({ env: {}, nehezSh: fileURLToPath(import.meta.url), flag, spawnHolder: () => ({ pid: 4322, exitCode: null }), waitMs: 60_000, pollMs: 5, kill, log: () => {}, signal: ac.signal }),
      (e) => e.aborted === true && !e.lockTimeout);
    assert.deepEqual(killed, [4322]);
    assert.equal(existsSync(flag), false);
    await assert.rejects(holdNehez({ env: {}, nehezSh: fileURLToPath(import.meta.url), flag, spawnHolder: () => ({ pid: 4323, exitCode: null }), waitMs: 20, pollMs: 5, kill: () => {}, log: () => {} }),
      (e) => e.lockTimeout === true && e.env === true);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('GATE-E2E-EXTRA-DOCS: the docs-only skip runs before the locks; the fallback writes the platform-known list; blocking runs use pInv', () => {
  const src = readFileSync(new URL('./gate-e2e.mjs', import.meta.url), 'utf8');
  const skipAt = src.indexOf('const early = extraPlan');
  assert.ok(skipAt > 0 && skipAt < src.indexOf('locks = await acquireE2eLocks()'), 'skip before the locks');
  assert.ok(/--extra: invert list was missing/.test(src) && /writeFileSync\(pKnown[^\n]*\n\s*console\.log\('gate:e2e --extra: invert list was missing/.test(src), 'fallback writes pKnown');
  assert.ok(src.includes("'--test-list-invert', existsSync(pInv) ? pInv : qInv"), 'blocking configs exclude quarantine + platform-known');
});

test('GATE-E2E-EXTRA-DOCS: a default full main run removes the docs-only marker before the --extra skip', () => {
  const src = readFileSync(new URL('./gate-e2e.mjs', import.meta.url), 'utf8');
  const m = /if \(!argv\.includes\('--erintett'\) && !argv\.includes\('--extra'\)\) rmSync\(join\(gate, 'e2e-docs-only-head\.txt'\)/.exec(src);
  assert.ok(m, 'full run drops the marker');
  assert.ok(m.index < src.indexOf('const early = extraPlan'), 'before the extra skip');
});

// GATE-E2E-EXTRA-DOCS (docs/specs/2026-12-11-gate-e2e-extra-docs-only.md): revteljes / secaudit — a docs-only PR (scope nincs)
// left no invert list, and `--extra` handed the missing file to the harness -> ENOENT -> e2e-kiegeszito FAIL.
test('GATE-E2E-EXTRA-DOCS: extraPlan skips a docs-only head, builds a missing list, keeps an existing one', async () => {
  const { extraPlan } = await import('./gate-e2e.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'extra-plan-'));
  try {
    writeFileSync(join(dir, 'e2e-summary.txt'), 'gate:e2e PASS head=abc123 passed=0 failed=0 flaky=0 skipped=0 duration_s=0 scope=nincs — csak dokumentum\n');
    assert.equal(extraPlan({ gate: dir, head: 'abc123' }).skip, true, 'R1 same head, scope nincs -> skip');
    writeFileSync(join(dir, 'e2e-summary.txt'), 'gate:e2e PASS head=abc123 passed=5 failed=0 flaky=0 skipped=0 duration_s=9 scope=erintett — kód\n');
    assert.equal(extraPlan({ gate: dir, head: 'abc123' }).skip, false, 'R1 same head, non-nincs scope -> no skip');
    rmSync(join(dir, 'e2e-summary.txt'));
    writeFileSync(join(dir, 'e2e-docs-only-head.txt'), 'abc123\n');
    assert.equal(extraPlan({ gate: dir, head: 'abc123' }).skip, true, 'R1 the per-head marker survives a replaced / missing summary');
    assert.equal(extraPlan({ gate: dir, head: 'def456' }).skip, false, 'R1 the marker of another head is no skip');
    rmSync(join(dir, 'e2e-docs-only-head.txt'));
    writeFileSync(join(dir, 'e2e-summary.txt'), 'gate:e2e PASS head=abc123 passed=0 failed=0 flaky=0 skipped=0 duration_s=0 scope=nincs — csak dokumentum\n');
    const other = extraPlan({ gate: dir, head: 'def456' });
    assert.equal(other.skip, false, 'R1 a stale summary of another head is no skip');
    assert.equal(other.needList, true, 'R2 no invert list -> build it');
    writeFileSync(join(dir, 'e2e-local-invert.txt'), 'x › y\n');
    assert.deepEqual(extraPlan({ gate: dir, head: 'def456' }), { skip: false, needList: false, invert: join(dir, 'e2e-local-invert.txt') }, 'R3');
    writeFileSync(join(dir, 'e2e-quarantine-invert.txt'), '');
    assert.equal(extraPlan({ gate: dir, head: 'def456' }).invert, join(dir, 'e2e-quarantine-invert.txt'), 'R3 quarantine list first (as before)');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// IDOKERET-LOGRASOR (S3, docs/specs/2026-12-07-idokeret-lograsor.md)
test('S3: a silent E2E part is ENV-HANG 70 (tree killed), not a test FAIL; the 30 min hard limit stays FAIL', async () => {
  const { classifyExit, silenceLimitMs } = await import('./gate-e2e.mjs');
  assert.equal(classifyExit({ code: 1, timedOut: false, hang: 'silence', out: '', report: null }), 70);
  assert.equal(classifyExit({ code: 1, timedOut: true, out: '', report: null }), 1);
  assert.equal(silenceLimitMs({}), 20 * 60e3);
  assert.equal(silenceLimitMs({ GATE_E2E_SILENCE_MIN: '3' }), 3 * 60e3);
});

test('S3: runChild stops a silent child tree with ENV-HANG', { timeout: 60_000 }, async () => {
  const { runChild } = await import('./gate-e2e.mjs');
  const d = mkdtempSync(join(tmpdir(), 'gate-e2e-hang-'));
  try {
    const r = await runChild(['-e', 'setTimeout(() => {}, 60000)'], process.env, 60_000, join(d, 'log.txt'), { silenceMs: 1500, pollMs: 100, stopContainers: () => {} });
    assert.equal(r.hang, 'silence');
    assert.equal(r.timedOut, false);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('S3: gate:e2e writes the [run-start] mark once both locks are held (an outer ci-local guard restarts its run budget)', () => {
  const src = readFileSync(join(root, 'scripts', 'qa', 'gate-e2e.mjs'), 'utf8');
  const main = src.slice(src.indexOf('async function main('));
  assert.ok(main.indexOf('RUN_START_MARK') > main.indexOf('locks = await acquireE2eLocks()'), 'mark after the locks');
  assert.ok(main.indexOf('RUN_WAIT_MARK') < main.indexOf('locks = await acquireE2eLocks()') && main.indexOf('RUN_WAIT_MARK') > 0, 'wait mark before the locks');
});

test('E2E-PARHUZAMOS (owner 12-14 #399): gate:e2e asks ONE nehez.sh slot by default; E2E_NEHEZ_KIZAR=1 restores the exclusive lock', async () => {
  const { gateNehez } = await import('./gate-e2e.mjs');
  const sh = fileURLToPath(import.meta.url);
  const got = [];
  const hold = async (o) => { got.push(o.exclusive); return () => {}; };
  await gateNehez({ env: {}, nehezSh: sh, insideNehez: () => false, hold, log: () => {} });
  await gateNehez({ env: { E2E_NEHEZ_KIZAR: '1' }, nehezSh: sh, insideNehez: () => false, hold, log: () => {} });
  assert.deepEqual(got, [false, true]);
});

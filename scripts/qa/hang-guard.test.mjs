// IDOKERET-LOGRASOR (LANC-ELAKADAS-GYOKEROK S3): a run budget is not a wait budget; a silent child is a hang (ENV-HANG 70).
// Spec: docs/specs/2026-12-07-idokeret-lograsor.md. Fake clock for the long cases; a real injected sleeping tree with a
// tiny silence limit for the kill / no-orphan case (no shared machine load, alugynok-kozos 24).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const mod = await import('./hang-guard.mjs');
const { createHangGuard, superviseChild, ENV_HANG, RUN_START_MARK, RUN_WAIT_MARK } = mod;
const MIN = 60e3;

function fakeClock(t = 1_000_000) {
  const c = { t, now: () => c.t, add: (ms) => { c.t += ms; } };
  return c;
}

test('S3 (1): [run-wait] + 31 min lock wait + [run-start] + 1 min run with a 30 min wall budget → no expiry (the wait is not the run)', () => {
  const c = fakeClock();
  const g = createHangGuard({ silenceMs: 20 * MIN, wallMs: 30 * MIN, now: c.now });
  g.output(`repo-lock: waiting for the lock ${RUN_WAIT_MARK}\n`);
  c.add(25 * MIN);
  assert.equal(g.check(), null, 'a silent lock wait (own wait budget) is neither silence nor run time');
  for (let i = 25; i < 31; i += 5) { c.add(5 * MIN); g.output('[repo-lock] waiting for the lock\n'); assert.equal(g.check(), null, `waiting at ${i + 5} min`); }
  c.add(1000);
  g.output(`gate:e2e: locks held ${RUN_START_MARK}\n`);
  c.add(1 * MIN);
  g.output('1 passed\n');
  assert.equal(g.check(), null, '1 min of run after a 31 min wait must not hit the 30 min budget');
});

test('S3: the wall budget runs from the run start — 31 min of real run expires as `wall`', () => {
  const c = fakeClock();
  const g = createHangGuard({ silenceMs: 20 * MIN, wallMs: 30 * MIN, now: c.now });
  g.output(`${RUN_START_MARK}\n`);
  for (let i = 0; i < 6; i += 1) { c.add(5 * MIN); g.output('.'); }
  c.add(1 * MIN); g.output('.');
  assert.equal(g.check(), 'wall');
});

test('S3: without a [run-wait] mark the wall budget runs from the child start (a step that never waits)', () => {
  const c = fakeClock();
  const g = createHangGuard({ silenceMs: 20 * MIN, wallMs: 30 * MIN, now: c.now });
  for (let i = 0; i < 7; i += 1) { c.add(5 * MIN); g.output('.'); }
  assert.equal(g.check(), 'wall');
});

test('S3 (2): 21 min without output → `silence`; any output resets it', () => {
  const c = fakeClock();
  const g = createHangGuard({ silenceMs: 20 * MIN, wallMs: 240 * MIN, now: c.now });
  c.add(19 * MIN); assert.equal(g.check(), null);
  g.output('x'); c.add(19 * MIN); assert.equal(g.check(), null, 'output resets the silence clock');
  c.add(2 * MIN); assert.equal(g.check(), 'silence');
});

test('S3: limits off (0) never expire; ENV_HANG is 70', () => {
  const c = fakeClock();
  const g = createHangGuard({ silenceMs: 0, wallMs: 0, now: c.now });
  c.add(1000 * MIN);
  assert.equal(g.check(), null);
  assert.equal(ENV_HANG, 70);
});

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function waitFor(fn, ms = 10_000) {
  const t0 = Date.now();
  while (!fn()) { if (Date.now() - t0 > ms) return false; await new Promise((r) => setTimeout(r, 100)); }
  return true;
}

test('S3 (2) real tree: a silent child with a grandchild → ENV-HANG 70, the whole tree killed, no orphan', { timeout: 60_000 }, async () => {
  const d = mkdtempSync(join(tmpdir(), 'hang-guard-'));
  const pidFile = join(d, 'tree.pid');
  try {
    const script = `const { spawn } = require('child_process'); const g = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' }); require('fs').writeFileSync(${JSON.stringify(pidFile)}, process.pid + ' ' + g.pid); setTimeout(() => {}, 60000);`;
    const child = spawn(process.execPath, ['-e', script], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: process.platform !== 'win32' });
    const lines = [];
    const r = await superviseChild(child, { silenceMs: 1500, wallMs: 0, pollMs: 100, log: (l) => lines.push(l) });
    assert.equal(r.hang, 'silence');
    assert.equal(r.code, ENV_HANG);
    assert.ok(lines.some((l) => /ENV-HANG/.test(l)), `an ENV-HANG line is logged: ${lines.join('|')}`);
    assert.ok(existsSync(pidFile), 'the child started its grandchild');
    const [c, g] = readFileSync(pidFile, 'utf8').split(' ').map(Number);
    assert.ok(await waitFor(() => !alive(c) && !alive(g)), `no orphan: child ${c} alive=${alive(c)}, grandchild ${g} alive=${alive(g)}`);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('S3: a child that keeps printing and exits 0 is not a hang; the exit code is passed through', { timeout: 30_000 }, async () => {
  const child = spawn(process.execPath, ['-e', 'let n = 0; const t = setInterval(() => { console.log(n); if (++n === 5) { clearInterval(t); process.exit(3); } }, 200);'],
    { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let out = '';
  const r = await superviseChild(child, { silenceMs: 1500, wallMs: 0, pollMs: 100, onData: (d) => { out += d; }, log: () => {} });
  assert.equal(r.hang, null);
  assert.equal(r.code, 3);
  assert.match(out, /4/);
});

test('IDOKERET-KOZOS: split lock markers survive interleaved stdout and stderr', () => {
  const c = fakeClock();
  const g = createHangGuard({ wallMs: 100, now: c.now });
  for (const mark of [RUN_WAIT_MARK, RUN_START_MARK]) {
    g.output(mark.slice(0, 5), 'stdout');
    g.output('diagnostic', 'stderr');
    g.output(mark.slice(5), 'stdout');
    c.add(101);
    assert.equal(g.check(), mark === RUN_WAIT_MARK ? null : 'wall');
  }
});

test('S3 #914: a silent locked command in its own POSIX group cannot keep the supervisor pipes open', { timeout: 30_000 }, async () => {
  const d = mkdtempSync(join(tmpdir(), 'hang-locked-'));
  const pidFile = join(d, 'worker.pid');
  // Use the real wrapper with a private lock stub. A surviving worker reports the leak, then exits on its own.
  const worker = `const fs = require('node:fs'); fs.writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setTimeout(() => fs.appendFileSync(${JSON.stringify(pidFile)}, ' leaked'), 8000);`;
  const wrapper = `import { runUnderLock } from ${JSON.stringify(new URL('./repo-lock.mjs', import.meta.url).href)};
    await runUnderLock({ cmd: process.execPath, args: ['-e', ${JSON.stringify(worker)}], acquire: async () => () => {} });`;
  try {
    const child = spawn(process.execPath, ['--input-type=module', '-e', wrapper], { detached: process.platform !== 'win32', windowsHide: true });
    const result = await superviseChild(child, { silenceMs: 2000, pollMs: 100 });
    assert.equal(result.code, ENV_HANG);
    assert.equal(result.hang, 'silence');
    const pid = readFileSync(pidFile, 'utf8');
    assert.match(pid, /^\d+$/, 'the locked worker survived the wrapper and kept its pipes open');
    assert.ok(await waitFor(() => !alive(Number(pid))), 'the locked worker must be gone');
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('#914: nested group selection excludes siblings and inherited groups and visits deepest first', async () => {
  const { nestedGroups } = await import('./repo-lock.mjs');
  assert.deepEqual(nestedGroups(10, [
    [10, 2, 10], [11, 10, 10], [12, 11, 12], [13, 12, 13], [14, 2, 14], [15, 14, 15],
  ]), [13, 12]);
});

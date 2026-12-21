// docs/specs/2026-12-01-deploy-utemezo.md — the deploy scheduler's pure decision.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decideDeploy, followPending, healthOk } from './deploy-utemezo.mjs';

const MAIN = 'a'.repeat(40);
const OLD = 'b'.repeat(40);
const idle = { code: 0, summary: 'AKTIV=0' };
const rtIdle = { json: { mode: 'on', activeMatches: 0 } };

test('main HEAD already live → nothing to do', () => {
  assert.equal(decideDeploy({ mainSha: MAIN, latest: { commit: MAIN, status: 'live' }, health: { ok: true, revision: MAIN }, guard: idle, rt: rtIdle }).action, 'naprakesz');
});

test('a deploy is running → wait quietly, never start a second one', () => {
  for (const status of ['created', 'build_in_progress', 'update_in_progress', 'pre_deploy_in_progress', 'queued']) {
    assert.equal(decideDeploy({ mainSha: MAIN, latest: { commit: MAIN, status }, guard: idle, rt: rtIdle }).action, 'fut', status);
  }
});

test('behind + active production / live matches / guard or rt error → do NOT deploy, with the reason', () => {
  const behind = { mainSha: MAIN, latest: { commit: OLD, status: 'live' } };
  const busy = decideDeploy({ ...behind, guard: { code: 1, summary: 'AKTIV=1' }, rt: rtIdle });
  assert.equal(busy.action, 'var'); assert.match(busy.reason, /AKTIV=1/);
  assert.equal(decideDeploy({ ...behind, guard: { code: 2, summary: 'GUARD_ERROR' }, rt: rtIdle }).action, 'var');
  assert.equal(decideDeploy({ ...behind, guard: idle, rt: { json: { mode: 'on', activeMatches: 2 } } }).action, 'var');
  assert.equal(decideDeploy({ ...behind, guard: idle, rt: { error: 'timeout' } }).action, 'var');
});

test('behind + idle → deploy exactly the main HEAD', () => {
  const d = decideDeploy({ mainSha: MAIN, latest: { commit: OLD, status: 'live' }, guard: idle, rt: rtIdle });
  assert.deepEqual([d.action, d.commit], ['telepit', MAIN]);
  assert.equal(decideDeploy({ mainSha: MAIN, latest: null, guard: idle, rt: { json: { mode: 'off' } } }).action, 'var');
});

test('the latest deploy of the main HEAD failed → loud alert, no blind retry loop', () => {
  for (const status of ['build_failed', 'update_failed', 'pre_deploy_failed', 'canceled']) {
    const d = decideDeploy({ mainSha: MAIN, latest: { commit: MAIN, status }, guard: idle, rt: rtIdle });
    assert.equal(d.action, 'bukott', status);
  }
});

test('an older failed deploy does not block a newer main HEAD', () => {
  assert.equal(decideDeploy({ mainSha: MAIN, latest: { commit: OLD, status: 'build_failed' }, guard: idle, rt: rtIdle }).action, 'telepit');
});

test('#750 review: a malformed /api/rt/status (activeMatches null / "" / false / missing) is NOT idle', () => {
  const behind = { mainSha: MAIN, latest: { commit: OLD, status: 'live' }, guard: idle };
  for (const activeMatches of [null, '', false, undefined, 'x']) {
    assert.equal(decideDeploy({ ...behind, rt: { json: { mode: 'on', activeMatches } } }).action, 'var', String(activeMatches));
  }
});

test('#750 review: health is OK only on 2xx AND the live revision equals the deployed sha', () => {
  assert.equal(healthOk(200, { status: 'ok', revision: MAIN }, MAIN), true);
  assert.equal(healthOk(200, { status: 'ok', revision: OLD }, MAIN), false, 'old instance still answering');
  assert.equal(healthOk(503, { revision: MAIN }, MAIN), false);
  assert.equal(healthOk(0, null, MAIN), false, 'network error');
});

test('#750 review: the started deploy is followed by its own id, independent of a newer main HEAD', () => {
  const p = { sha: OLD, deployId: 'dep-1', healthFails: 0 };
  assert.equal(followPending(p, 'build_in_progress', null).action, 'fut');
  assert.equal(followPending(p, 'build_failed', null).action, 'bukott');
  assert.equal(followPending(p, 'deactivated', null).action, 'lezart');
  assert.equal(followPending(p, 'live', { ok: true }).action, 'eles');
  const bad = followPending(p, 'live', { ok: false, detail: 'HTTP 503' });
  assert.deepEqual([bad.action, bad.pending.healthFails], ['health-var', 1], 'keeps the pending marker and retries');
  assert.equal(followPending({ ...p, healthFails: 2 }, 'live', { ok: false, detail: 'HTTP 503' }).action, 'health-bukott');
});

// ELO-PROBA-DEPLOY (LANC-ELAKADAS-GYOKEROK S8, owner D5 2026-12-07: "Igen, az élő próba a deploy-ütemező része legyen, az
// élesítés után"; docs/specs/2026-12-07-elo-proba-deploy.md). Fake git / probe / task DB — no Render, no live calls.
const S8 = await import('./deploy-utemezo.mjs');
const SHA = 'c'.repeat(40);
const PREV = 'd'.repeat(40);

test('S8: PR numbers of the deployed range — squash "(#N)" and "Merge pull request #N", unique, no PR-less commit', () => {
  const log = `h1\tfix(x): y (#860)\nh2\tMerge pull request #858 from kosazoltan/fix/e2e-repo-zar\nh3\tchore: no pr\nh4\tfeat: z (#860)\n`;
  assert.deepEqual(S8.prsFromLog(log), [860, 858]);
});

test('S8: collectProbe gathers the *-elo-proba.txt lines of EVERY commit in prev..sha (not only the last merge)', () => {
  const calls = [];
  const git = (args) => {
    calls.push(args.join(' '));
    if (args[0] === 'log') return `h1\tfix: a (#901)\nh2\tfix: b (#902)\n`;
    if (args[0] === 'diff' && args.includes('--diff-filter=ACMRT')) return 'docs/specs/2026-12-07-a-elo-proba.txt\n';
    if (args[0] === 'diff') return 'docs/specs/2026-12-07-a-elo-proba.txt\ndocs/specs/x.md\ndocs/specs/2026-12-07-b-elo-proba.txt\n';
    if (args[0] === 'show' && args[1].endsWith('a-elo-proba.txt')) return 'URL|/api/a|ok\n';
    if (args[0] === 'show') throw new Error('deleted in the range');
    return '';
  };
  const r = S8.collectProbe({ prev: PREV, sha: SHA, git });
  assert.deepEqual(r.prs, [901, 902]);
  assert.match(r.probeText, /URL\|\/api\/a\|ok/);
  assert.deepEqual(r.files, ['docs/specs/2026-12-07-a-elo-proba.txt']);
  assert.ok(calls.includes(`log --first-parent --format=%H%x09%s ${PREV}..${SHA}`), calls.join(' | '));
  const first = S8.collectProbe({ prev: null, sha: SHA, git: (a) => { calls.push(a.join(' ')); return a[0] === 'log' ? 'h\tx (#5)\n' : ''; } });
  assert.deepEqual(first.prs, [5]);
  assert.ok(calls.includes(`log --first-parent --format=%H%x09%s ${SHA}^..${SHA}`), 'no previous live sha → only the tip commit');
});

function probeRun(code, line = `ELO-PROBA X ${SHA.slice(0, 8)} | napló`) {
  const said = [];
  const db = [];
  return {
    said, db,
    opts: {
      sha: SHA, prev: PREV, say: (m) => said.push(m),
      git: (a) => (a[0] === 'log' ? 'h1\tfix: a (#901)\nh2\tfix: b (#902)\n' : ''),
      runProbe: ({ sha, probeText }) => { assert.equal(sha, SHA); assert.equal(typeof probeText, 'string'); return { code, line }; },
      feladat: (pr, verdict, sha, evidence) => { db.push(`${pr} ${verdict} ${sha.slice(0, 8)} ${evidence ? 'bizonyitek' : '-'}`); return { pr, tasks: [] }; },
    },
  };
}

test('S8: after ÉLES the live probe runs once for the range; OK → every PR into the task DB as OK (elo_ellenorizve)', async () => {
  const t = probeRun(0);
  const r = await S8.liveProbeAfterDeploy(t.opts);
  assert.equal(r.verdict, 'OK');
  assert.equal(r.retry, false);
  assert.deepEqual(t.db, [`901 OK ${SHA.slice(0, 8)} bizonyitek`, `902 OK ${SHA.slice(0, 8)} bizonyitek`]);
  assert.ok(t.said.some((m) => /ÉLŐ PRÓBA OK/.test(m)), t.said.join('|'));
});

test('S8: FAIL / GYANUS → alert + task-DB event per PR; infra (2) → no DB write, retry', async () => {
  for (const [code, verdict] of [[1, 'FAIL'], [3, 'GYANUS']]) {
    const t = probeRun(code);
    const r = await S8.liveProbeAfterDeploy(t.opts);
    assert.equal(r.verdict, verdict);
    assert.equal(t.db.length, 2);
    assert.ok(t.db.every((l) => l.includes(` ${verdict} `)));
    assert.ok(t.said.some((m) => m.startsWith('🚨') && m.includes(verdict)), t.said.join('|'));
  }
  const t = probeRun(2);
  const r = await S8.liveProbeAfterDeploy(t.opts);
  assert.equal(r.verdict, 'INFRA');
  assert.equal(r.retry, true);
  assert.equal(t.db.length, 0);
});

test('S8: a pending probe blocks new deploys; a running one (live pid, < 30 min) is not restarted; a failed sha is not redeployed', () => {
  const now = 10_000_000;
  const alive = () => true;
  const dead = () => false;
  assert.equal(S8.probeStep({}, { mainSha: SHA, now, isAlive: alive }), null);
  assert.equal(S8.probeStep({ probe: { sha: SHA, tries: 0 } }, { mainSha: SHA, now, isAlive: alive }), 'futtat');
  assert.equal(S8.probeStep({ probe: { sha: SHA, tries: 1, pid: 42, startedAt: now - 60_000 } }, { mainSha: SHA, now, isAlive: alive }), 'fut');
  assert.equal(S8.probeStep({ probe: { sha: SHA, tries: 1, pid: 42, startedAt: now - 60_000 } }, { mainSha: SHA, now, isAlive: dead }), 'futtat');
  assert.equal(S8.probeStep({ probe: { sha: SHA, tries: 1, pid: 42, startedAt: now - 31 * 60_000 } }, { mainSha: SHA, now, isAlive: alive }), 'futtat');
  assert.equal(S8.probeStep({ probe: { sha: SHA, tries: 3 } }, { mainSha: SHA, now, isAlive: alive }), 'feladva');
  assert.equal(S8.probeStep({ probeFailed: { sha: SHA } }, { mainSha: SHA, now, isAlive: alive }), 'bukott');
  assert.equal(S8.probeStep({ probeFailed: { sha: PREV } }, { mainSha: SHA, now, isAlive: alive }), null, 'a new main HEAD may deploy');
});

test('S8: main runs the live probe after ÉLES and before any new deploy decision', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('./deploy-utemezo.mjs', import.meta.url), 'utf8');
  const main = src.slice(src.indexOf('async function main('));
  const eles = main.indexOf("f.action === 'eles'");
  const probe = main.indexOf('liveProbeAfterDeploy(');
  const decide = main.indexOf('checkedDecision(');
  assert.ok(eles > 0 && probe > eles && probe < decide, `order: eles ${eles} < probe ${probe} < decide ${decide}`);
});

test('Render live alone cannot establish the public version', () => {
  const snapshot = { mainSha: MAIN, latest: { commit: MAIN, status: 'live' }, guard: idle, rt: rtIdle };
  for (const health of [undefined, { ok: false }, { ok: true, revision: OLD }]) {
    assert.equal(decideDeploy({ ...snapshot, health }).action, 'var');
  }
  for (const latest of [null, { status: 'live' }, { status: 'mystery', commit: OLD }]) {
    assert.equal(decideDeploy({ ...snapshot, latest }).action, 'var');
  }
  assert.equal(healthOk(200, {}, undefined), false);
});

test('only a single full origin/main hash is valid', () => {
  const ref = MAIN + '\trefs/heads/main';
  assert.equal(S8.parseMain(ref + '\n'), MAIN);
  for (const invalid of ['', ref + '\n' + ref, ref.slice(3), ref + '2', '0'.repeat(40) + ref.slice(40)]) {
    assert.throws(() => S8.parseMain(invalid));
  }
});

test('a concurrent main or Render change prevents the POST, even after green guards', async () => {
  const latest = { id: 'a', status: 'live', commit: OLD };
  const args = { latest, mainSha: MAIN, readMain: () => MAIN, readLatest: async () => latest };
  assert.equal(await S8.stillCurrent(args), true);
  assert.equal(await S8.stillCurrent({ ...args, readMain: () => SHA }), false);
  for (const patch of [{ id: 'b' }, { status: 'queued' }, { commit: SHA }]) {
    assert.equal(await S8.stillCurrent({ ...args, readLatest: async () => ({ ...latest, ...patch }) }), false);
  }
  await assert.rejects(S8.stillCurrent({ ...args, readMain: () => { throw Error('offline'); } }));
});

test('public version, deployment state and fresh origin must all agree', async () => {
  const latest = { id: 'a', status: 'live', commit: OLD };
  const args = { latest, mainSha: MAIN, readMain: () => MAIN, readLatest: async () => latest,
    guard: idle, rt: rtIdle, health: { revision: OLD, ok: false } };
  const check = (patch) => S8.checkedDecision({ ...args, ...patch });
  assert.deepEqual(await check({}), { action: 'telepit', commit: MAIN });
  for (const patch of [
    { health: null }, { health: { revision: SHA } }, { health: { revision: MAIN } },
    { state: { starting: { sha: MAIN, previousId: 'a' } } },
    { readMain: () => SHA }, { readLatest: async () => null }, { guard: { code: 2 } },
    { latest: { ...latest, commit: MAIN }, health: { revision: MAIN, ok: true }, readMain: () => SHA },
  ]) assert.equal((await check(patch)).action, 'var');
});

test('probe read failure or task DB failure cannot advance the verified revision', async () => {
  const t = probeRun(0);
  const r = await S8.liveProbeAfterDeploy({ ...t.opts, feladat: () => null });
  assert.equal(r.retry, true);
  assert.throws(() => S8.collectProbe({ sha: SHA, prev: 'bad', git: () => '' }));
  assert.throws(() => S8.collectProbe({ sha: SHA, prev: PREV, git: ([op]) => {
    if (op === 'show') throw Error('missing object');
    return op === 'diff' ? 'docs/specs/a-elo-proba.txt' : '';
  } }));
  assert.equal(S8.probeStep({ probe: { tries: 3, pid: 1, startedAt: 1 } },
    { now: 2, isAlive: () => true, mainSha: SHA }), 'fut');
});

test('a lost POST response is followed by id once the new deployment appears', () => {
  const state = { starting: { sha: MAIN, previousId: 'old' } };
  S8.recoverPending(state, { id: 'old', commit: MAIN });
  S8.recoverPending(state, { id: 'unrelated', commit: OLD });
  assert.equal(state.pending, undefined);
  S8.recoverPending(state, { id: 'new', commit: MAIN });
  assert.deepEqual(state.pending, { sha: MAIN, deployId: 'new', healthFails: 0 });
  assert.equal(state.starting, undefined);
});

test('older failed attempt needs a known live record matching public health', async () => {
  const failed = { deploy: { id: 'b', status: 'build_failed', commit: { id: SHA } } };
  for (const id of [null, SHA, OLD]) {
    const latest = S8.deploySnapshot([failed, { deploy: { id: 'a', status: 'live', commit: { id } } }]);
    const d = await S8.checkedDecision({ latest, mainSha: MAIN, readMain: () => MAIN, readLatest: async () => latest,
      guard: idle, rt: rtIdle, health: { revision: OLD, ok: false } });
    assert.equal(d.action, id === OLD ? 'telepit' : 'var');
  }
});

test('first run on an already-live HEAD schedules verification before reporting current', async () => {
  const snapshot = { mainSha: MAIN, latest: { id: 'a', status: 'live', commit: MAIN },
    readMain: () => MAIN, health: { ok: true, revision: MAIN } };
  for (const lastLiveSha of [null, OLD, MAIN]) {
    const state = { lastLiveSha };
    const d = await S8.checkedDecision({ ...snapshot, state });
    assert.equal(d.action, lastLiveSha === MAIN ? 'naprakesz' : 'proba');
    if (lastLiveSha !== MAIN) assert.deepEqual(d.probe, { sha: MAIN, prev: lastLiveSha, tries: 0 });
  }
});
test('unknown POST blocks even a newer main before a second POST', async () => {
  const latest = { id: 'other', status: 'live', commit: OLD };
  const state = { starting: { sha: SHA, previousId: 'original' } };
  const d = await S8.checkedDecision({ latest, state, mainSha: MAIN, readMain: () => MAIN,
    readLatest: async () => latest, guard: idle, rt: rtIdle, health: { revision: OLD } });
  assert.equal(d.action, 'var');
});
test('missing commits are fetched by hash; an unreachable range cannot pass verification', () => {
  const available = new Set([PREV]);
  const calls = [];
  const git = (args) => {
    calls.push(args);
    if (args[0] === 'fetch') available.add(args.at(-1));
    if (args[0] === 'cat-file' && !available.has(args.at(-1).slice(0,40))) throw Error('missing');
  };
  S8.ensureProbeRange({ sha: SHA, prev: PREV, git });
  assert.deepEqual(calls.filter(([op]) => op === 'fetch').map((a) => a.slice(-2)), [['origin', SHA]]);
  assert.equal(calls.at(-1)[0], 'merge-base');
  assert.throws(() => S8.ensureProbeRange({ sha: SHA, prev: OLD, git: () => { throw Error('offline'); } }));
});

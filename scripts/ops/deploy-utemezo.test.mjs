// docs/specs/2026-12-01-deploy-utemezo.md — the deploy scheduler's pure decision.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decideDeploy, followPending, healthOk } from './deploy-utemezo.mjs';

const MAIN = 'a'.repeat(40);
const OLD = 'b'.repeat(40);
const idle = { code: 0, summary: 'AKTIV=0' };
const rtIdle = { json: { mode: 'on', activeMatches: 0 } };

test('main HEAD already live → nothing to do', () => {
  assert.equal(decideDeploy({ mainSha: MAIN, latest: { commit: MAIN, status: 'live' }, guard: idle, rt: rtIdle }).action, 'naprakesz');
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
  assert.equal(decideDeploy({ mainSha: MAIN, latest: null, guard: idle, rt: { json: { mode: 'off' } } }).action, 'telepit');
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

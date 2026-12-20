// IDOKERET-LOGRASOR (LANC-ELAKADAS-GYOKEROK S3, docs/specs/2026-12-07-idokeret-lograsor.md): a run budget is not a wait
// budget, and a child that prints nothing for long is a hang — an environment state (ENV-HANG, exit 70), not a test FAIL.
//  - silence: time since the last output chunk (stdout or stderr);
//  - wall: time since the RUN start — the child start, restarted when the child prints RUN_START_MARK;
//  - a lock wait is neither: `repo-lock.mjs run` and `gate:e2e` print RUN_WAIT_MARK before they wait for their locks and
//    RUN_START_MARK once the locks are held. Between the two marks both clocks are paused — the wait has its own bound (the
//    lock's waitMs → environment error), so a lock wait never eats the run budget (K03) and a quiet waiter is not "hung";
//  - on expiry the whole child tree is killed (killTree) and the result is { code: ENV_HANG, hang: 'silence' | 'wall' }.
import { killTree } from './repo-lock.mjs';

export const ENV_HANG = 70;
export const RUN_START_MARK = '[run-start]';
export const RUN_WAIT_MARK = '[run-wait]';

/** Minutes from env[key] (non-negative number; 0 = off) in ms, else the fallback minutes. */
export function minutesEnv(env, key, fallbackMin) {
  const v = env?.[key];
  const n = v === undefined || v === '' ? NaN : Number(v);
  return (Number.isFinite(n) && n >= 0 ? n : fallbackMin) * 60e3;
}

/** Pure clock-driven guard; `now` is injectable (fake clock in the tests). A limit of 0 is off. */
export function createHangGuard({ silenceMs = 0, wallMs = 0, now = Date.now } = {}) {
  let runStart = now();
  let lastOutput = runStart;
  let waiting = false;
  const tails = new Map();
  const maxTail = Math.max(RUN_WAIT_MARK.length, RUN_START_MARK.length) - 1;
  return {
    output(chunk, stream = 'stdout') {
      const t = now();
      // A mark can span chunks. Keep only a partial mark on the originating stream.
      const s = (tails.get(stream) ?? '') + String(chunk);
      const tail = s.slice(-maxTail);
      tails.set(stream, tail.slice(tail.lastIndexOf(']') + 1));
      lastOutput = t;
      // the last mark in the chunk wins (a fast lock: wait + start in one chunk → running)
      const w = s.lastIndexOf(RUN_WAIT_MARK);
      const r = s.lastIndexOf(RUN_START_MARK);
      if (w > r) waiting = true;
      else if (r >= 0) { waiting = false; runStart = t; }
    },
    /** null while fine (or waiting for a lock), else the expired limit: 'silence' | 'wall'. */
    check() {
      if (waiting) return null;
      const t = now();
      if (silenceMs > 0 && t - lastOutput >= silenceMs) return 'silence';
      if (wallMs > 0 && t - runStart >= wallMs) return 'wall';
      return null;
    },
    describe(kind) {
      const min = (ms) => Math.round(ms / 6e3) / 10;
      return kind === 'silence' ? `no output for ${min(silenceMs)} min` : `run budget ${min(wallMs)} min exceeded (since the run start)`;
    },
  };
}

/**
 * Watches a spawned child (stdout/stderr piped): feeds every chunk to the guard (and `onData`), polls the guard every
 * `pollMs`. On expiry: logs `ENV-HANG …`, kills the whole tree and resolves { code: ENV_HANG, hang } after the child closed.
 * Otherwise resolves { code, hang: null } with the child's own exit code.
 */
export function superviseChild(child, { guard, silenceMs = 0, wallMs = 0, now = Date.now, pollMs = 5000, onData = () => {},
  log = (l) => console.log(l), kill = killTree } = {}) {
  const g = guard ?? createHangGuard({ silenceMs, wallMs, now });
  return new Promise((res) => {
    let hang = null;
    let done = false;
    const feed = (stream) => (d) => { g.output(d, stream); onData(d); };
    child.stdout?.on('data', feed('stdout'));
    child.stderr?.on('data', feed('stderr'));
    const timer = setInterval(() => {
      if (hang || done) return;
      const k = g.check();
      if (!k) return;
      hang = k;
      log(`ENV-HANG: ${g.describe(k)} — process tree ${child.pid} killed (exit ${ENV_HANG})`);
      kill(child.pid);
    }, pollMs);
    const finish = (code, error) => {
      if (done) return;
      done = true;
      clearInterval(timer);
      res({ code: hang ? ENV_HANG : code, hang, ...(error ? { error } : {}) });
    };
    child.once('close', (code) => finish(code ?? 1));
    child.once('error', (e) => { log(`spawn error: ${e.message}`); finish(1, e); });
  });
}

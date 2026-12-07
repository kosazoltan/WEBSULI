// docs/specs/2026-12-07-push-keret-30.md — owner-decision registry (LANC-ELAKADAS-GYOKEROK S7).
// Every numeric owner decision that lives in code is listed here with its source, and checked against the code constant,
// the behaviour and the rule texts. Measured failure mode (S11 "a decision does not reach the code"): the push budget was
// decided 30/day on 2026-12-04 (#328) while lib.mjs still said 10 three days later — the gap was bridged by daily permit files.
// A new owner decision with a number = a new row here in the same PR as the code change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_MAX_OPEN_AGENT_PRS, MAX_PUSHES_PER_DAY, maxOpenAgentPrs } from './gh-cost-guard/lib.mjs';
import { counterRecord, pushLimitMessage } from './gh-cost-guard/push-szamlalo.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

/** {kulcs, ertek, forras}: the owner's decision is the expected value — never derived from the code. */
export const DONTESEK = Object.freeze([
  { kulcs: 'push-keret/nap', ertek: 30, forras: 'tulajdonos 2026-12-04, #328 (12-02: 10, 12-03: 20)' },
  { kulcs: 'nyitott-ugynok-pr-korlat', ertek: 6, forras: 'tulajdonos 2026-12-06 űrlap, #860 (korábban 2)' },
]);
const dontes = (k) => DONTESEK.find((d) => d.kulcs === k).ertek;

test('S7 registry: the daily push budget constant equals the owner decision (#328)', () => {
  assert.equal(MAX_PUSHES_PER_DAY, dontes('push-keret/nap'), `MAX_PUSHES_PER_DAY ${MAX_PUSHES_PER_DAY} ≠ döntés ${dontes('push-keret/nap')}`);
});

test('S7 registry: the push counter lets exactly the decided number of pushes through, the next one is 76', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dontes-'));
  const n = dontes('push-keret/nap');
  const permitDir = join(dir, 'nincs-engedely');
  for (let i = 0; i < n; i += 1) {
    assert.equal(counterRecord({ dir, kind: 'push', repo: 'o/r', agent: 'websuli', day: 'd', permitDir }).code, 0, `push ${i + 1}/${n}`);
  }
  const over = counterRecord({ dir, kind: 'push', repo: 'o/r', agent: 'websuli', day: 'd', permitDir });
  assert.equal(over.code, 76);
  assert.equal(over.limit, n);
});

test('S7 registry: the open agent PR limit equals the owner decision (#860)', () => {
  assert.equal(DEFAULT_MAX_OPEN_AGENT_PRS, dontes('nyitott-ugynok-pr-korlat'));
  assert.equal(maxOpenAgentPrs({}), dontes('nyitott-ugynok-pr-korlat'));
});

test('S7 registry: the rule texts state the decided numbers (README, cost-guard spec, counter message)', () => {
  const p = dontes('push-keret/nap');
  const k = dontes('nyitott-ugynok-pr-korlat');
  assert.match(read('scripts/ops/gh-cost-guard/README.md'), new RegExp(`push ≤${p}/nap`));
  const spec = read('GITHUB_KOLTSEGVEDELEM_AGENT_SPEC.md');
  assert.match(spec, new RegExp(`^G2\\.8 +push rate: ≤${p} pushes/day/repo/agent`, 'm'));
  assert.match(spec, new RegExp(`^G3\\.6 +≤${k} open agent PRs per repo`, 'm'));
  const msg = pushLimitMessage({ count: p, limit: p, who: 'websuli', day: 'd', permitDir: 'x' });
  assert.doesNotMatch(msg, /\b(10|20) push felett/, 'the BLOCK message must not name an old budget');
  assert.doesNotMatch(read('scripts/ops/gh-cost-guard/push-szamlalo.mjs'), /^\/\/ push = max (10|20)\/day/m);
});

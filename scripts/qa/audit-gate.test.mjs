// G2.6 audit gate guard (owner decision 2026-12-02).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { highItems, auditProblems } = await import('./audit-gate.mjs');

const audit = { vulnerabilities: {
  zod: { name: 'zod', severity: 'high', via: [{ url: 'https://github.com/advisories/GHSA-a' }] },
  ws: { name: 'ws', severity: 'high', via: [{ url: 'https://github.com/advisories/GHSA-b' }, 'engine.io'] },
  low: { name: 'low', severity: 'moderate', via: [] },
} };

test('only high/critical items, with their advisory IDs', () => {
  assert.deepEqual(highItems(audit), [
    { package: 'zod', severity: 'high', advisories: ['GHSA-a'], fixable: false },
    { package: 'ws', severity: 'high', advisories: ['GHSA-b'], fixable: false },
  ]);
});

test('named, unexpired exceptions pass; missing / expired / new advisory / too long fail', () => {
  const items = highItems(audit);
  const ok = [{ package: 'zod', advisories: ['GHSA-a'], lejarat: '2026-12-31' }, { package: 'ws', advisories: ['GHSA-b'], lejarat: '2027-01-01' }];
  assert.deepEqual(auditProblems(items, ok, '2026-12-02'), []);
  assert.equal(auditProblems(items, ok.slice(0, 1), '2026-12-02').length, 1);
  assert.equal(auditProblems(items, ok, '2027-01-01').length, 1, 'zod expired');
  assert.equal(auditProblems(items, [{ ...ok[0], advisories: [] }, ok[1]], '2026-12-02').length, 1, 'new advisory');
  assert.equal(auditProblems(items, [ok[0], { ...ok[1], lejarat: '2027-06-01' }], '2026-12-02').length, 1, 'beyond 2027-01-01');
});

test('the committed list: fixable items expire by 2026-12-31 and point to FUGGOSEG-AUDIT-FRISSITES', () => {
  const list = JSON.parse(readFileSync(join(root, 'scripts', 'qa', 'audit-exceptions.json'), 'utf8')).kivetelek;
  for (const e of list) {
    assert.ok(e.package && e.lejarat && e.ok, e.package);
    if (e.fix !== 'none') {
      assert.ok(e.lejarat <= '2026-12-31', e.package);
      assert.equal(e.feladat, 'FUGGOSEG-AUDIT-FRISSITES');
    }
  }
});

test('guide 0.4: a fixable item cannot sit under an exception, an unfixable one can', () => {
  const fixable = highItems({ vulnerabilities: { zod: { name: 'zod', severity: 'high', via: [{ url: 'https://github.com/advisories/GHSA-a' }], fixAvailable: { name: 'zod', version: '4.6.7', isSemVerMajor: true } } } });
  const unfixable = highItems({ vulnerabilities: { x: { name: 'x', severity: 'high', via: [{ url: 'https://github.com/advisories/GHSA-x' }], fixAvailable: false } } });
  const ex = (pkg, adv) => [{ package: pkg, advisories: [adv], lejarat: '2026-12-31', ok: 'no fixed version upstream' }];
  assert.match(auditProblems(fixable, ex('zod', 'GHSA-a'), '2026-12-03').join(), /zod: a fix exists .* exception not allowed/);
  assert.deepEqual(auditProblems(unfixable, ex('x', 'GHSA-x'), '2026-12-03'), []);
});

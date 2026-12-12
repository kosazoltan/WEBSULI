import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// GH-COST-GUARD v2.1 + owner decision 2026-12-02 (docs/specs/2026-12-02-gh-cost-guard-ci.md): unit, integration, the gate
// self-tests and the supplementary E2E configs run ONLY locally. The local chain reads them from scripts/qa/local-suite.json —
// not from ci.yml, which no longer contains them (audit 2026-12-02, item 9: an empty list must not pass silently).
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const suite = JSON.parse(readFileSync(join(root, 'scripts', 'qa', 'local-suite.json'), 'utf8'));
const ci = readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8');

test('the supplementary E2E configs are listed (non-empty) and every listed config exists', () => {
  assert.ok(Array.isArray(suite.e2eExtraConfigs) && suite.e2eExtraConfigs.length >= 6, 'legalább a korábbi CI 6 kiegészítő konfigja');
  for (const c of suite.e2eExtraConfigs) {
    assert.match(c, /^playwright\.[a-z-]+\.config\.ts$/, c);
    assert.ok(existsSync(join(root, 'source', c)), `hiányzó konfig: source/${c}`);
  }
  assert.equal(new Set(suite.e2eExtraConfigs).size, suite.e2eExtraConfigs.length, 'duplikátum');
});

test('every qa-test glob matches at least one test file', () => {
  assert.ok(suite.qaTests.length >= 4);
  for (const g of suite.qaTests) {
    const m = /^(.*)\/\*\.test\.mjs$/.exec(g);
    assert.ok(m, `ismeretlen minta: ${g}`);
    assert.ok(readdirSync(join(root, m[1])).some((f) => f.endsWith('.test.mjs')), `${g}: nincs találat`);
  }
});

test('unit and integration are local commands; the CI runs neither tests nor dependency-heavy suites', () => {
  assert.match(suite.unit, /--test "tests\/\*\.test\.ts"/);
  assert.match(suite.integration, /test:learning-db/);
  assert.doesNotMatch(ci, /node --test|--import tsx|test:learning-db|playwright test/);
});

test('#846: the supplementary E2E configs equal scripts/qa/e2e-local-configs.json (gate:e2e --extra reads that list)', () => {
  const e2e = JSON.parse(readFileSync(join(root, 'scripts', 'qa', 'e2e-local-configs.json'), 'utf8'));
  assert.deepEqual([...suite.e2eExtraConfigs].sort(), [...e2e.configs].sort());
});

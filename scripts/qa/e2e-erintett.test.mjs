// E2E-PR-ERINTETT-SPECEK (docs/specs/2026-12-04-e2e-pr-erintett-specek.md): PR-scope E2E spec selection.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const { selectSpecs, testFilter, estimate, loadTerkep, resolveImport, nameHasKey } = await import('./e2e-erintett.mjs');

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const terkep = {
  globalis: ['package.json', 'source/package.json', 'source/playwright*.config.ts', 'source/client/src/App.tsx', 'source/shared/schema.ts'],
  szabalyok: [{ minta: 'source/client/src/tornado/**', specek: ['tornado-*.spec.ts'] }],
  smoke: [{ fajl: 'websuli.spec.ts' }, { fajl: 'games-lobby-mobile.spec.ts', cim: '^M8 /games → ' }],
};
const specs = ['tornado-play.spec.ts', 'tornado-j7a.spec.ts', 'home-layout.spec.ts', 'websuli.spec.ts', 'games-lobby-mobile.spec.ts', 'speed-math-play.spec.ts'];
const texts = {
  'speed-math-play.spec.ts': "await page.goto('/games/speed-quiz-math');",
  'websuli.spec.ts': "import { loginInto } from './helpers/login';",
};
const imports = { 'source/tests/websuli.spec.ts': ['source/tests/helpers/login.ts'], 'source/tests/helpers/login.ts': ['source/shared/player-nickname.ts'] };
const ctx = { specs, readSpec: (s) => texts[s] || '', importsOf: (f) => imports[f] || [], terkep };
const sel = (files) => selectSpecs({ files, ...ctx });

test('docs-only change → no E2E (scope nincs)', () => {
  const r = sel(['docs/specs/x.md', 'memory/index.qmd', 'README.md']);
  assert.equal(r.scope, 'nincs');
  assert.deepEqual(r.specs, []);
  assert.deepEqual(r.smoke, []);
});

test('empty diff → full suite (fail-closed)', () => {
  assert.equal(sel([]).scope, 'teljes');
});

test('a global file → full suite', () => {
  for (const f of ['source/package.json', 'source/playwright.game-mobile.config.ts', 'source/client/src/App.tsx', 'source/shared/schema.ts']) {
    const r = sel(['source/client/src/tornado/Scene.tsx', f]);
    assert.equal(r.scope, 'teljes', f);
    assert.match(r.reason, new RegExp(f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
});

test('a client component → its mapped specs + smoke', () => {
  const r = sel(['source/client/src/tornado/TornadoScene.tsx']);
  assert.equal(r.scope, 'erintett');
  assert.deepEqual(r.specs, ['tornado-j7a.spec.ts', 'tornado-play.spec.ts']);
  assert.deepEqual(r.smoke, terkep.smoke);
  assert.ok(r.why['tornado-play.spec.ts'].some((w) => /terkep/.test(w)));
  assert.deepEqual(r.uncovered, []);
});

test('a changed spec → itself + smoke', () => {
  const r = sel(['source/tests/tornado-j7a.spec.ts']);
  assert.equal(r.scope, 'erintett');
  assert.deepEqual(r.specs, ['tornado-j7a.spec.ts']);
  assert.deepEqual(r.smoke, terkep.smoke);
});

test('a test helper / shared module → the specs that import it (transitively)', () => {
  assert.deepEqual(sel(['source/tests/helpers/login.ts']).specs, ['websuli.spec.ts']);
  assert.deepEqual(sel(['source/shared/player-nickname.ts']).specs, ['websuli.spec.ts']);
});

test('name / text match: a page component → the spec that routes to it', () => {
  const r = sel(['source/client/src/pages/SpeedQuizMath.tsx']);
  assert.deepEqual(r.specs, ['speed-math-play.spec.ts']);
  assert.ok(r.why['speed-math-play.spec.ts'].some((w) => /szoveg/.test(w)));
});

test('an app file nothing maps to → smoke only + listed as uncovered', () => {
  const r = sel(['source/server/zzz-unmapped.ts']);
  assert.equal(r.scope, 'erintett');
  assert.deepEqual(r.specs, []);
  assert.deepEqual(r.smoke, terkep.smoke);
  assert.deepEqual(r.uncovered, ['source/server/zzz-unmapped.ts']);
});

test('a non-app, non-docs file (ops script) → smoke only, not uncovered', () => {
  const r = sel(['scripts/ops/something.mjs', 'docs/a.md']);
  assert.equal(r.scope, 'erintett');
  assert.deepEqual(r.specs, []);
  assert.deepEqual(r.uncovered, []);
});

test('testFilter: whole selected files + smoke tests by title', () => {
  const keep = testFilter({ scope: 'erintett', specs: ['tornado-play.spec.ts'], smoke: terkep.smoke });
  assert.equal(keep('tornado-play.spec.ts', 'anything'), true);
  assert.equal(keep('websuli.spec.ts', 'Főoldal betöltődik'), true);
  assert.equal(keep('games-lobby-mobile.spec.ts', 'M8 /games → /games/tsunami-english: x'), true);
  assert.equal(keep('games-lobby-mobile.spec.ts', 'játéklista: nincs oldalgörgetés'), false);
  assert.equal(keep('home-layout.spec.ts', 'x'), false);
  assert.equal(testFilter({ scope: 'teljes' })('home-layout.spec.ts', 'x'), true);
  assert.equal(testFilter({ scope: 'nincs' })('home-layout.spec.ts', 'x'), false);
});

test('estimate: normal / workers + heavy serial + start-up per group', () => {
  const tests = [
    { file: 'home-layout.spec.ts', title: 'a', sec: 40 }, { file: 'home-layout.spec.ts', title: 'b', sec: 40 },
    { file: 'tornado-play.spec.ts', title: 'c', sec: 100 },
  ];
  const e = estimate(tests, { keep: () => true, heavyRe: /^tornado/, normalWorkers: 4, startupSec: 60 });
  assert.deepEqual(e, { tests: 3, normalSec: 80, heavySec: 100, wallSec: 20 + 100 + 120 });
  assert.equal(estimate(tests, { keep: () => false, heavyRe: /^tornado/ }).wallSec, 0);
});

test('resolveImport: relative, @shared and @ aliases, extension guessing', () => {
  const files = new Set(['source/tests/helpers/login.ts', 'source/shared/a.ts', 'source/client/src/lib/b/index.ts']);
  assert.equal(resolveImport('source/tests/x.spec.ts', './helpers/login', files), 'source/tests/helpers/login.ts');
  assert.equal(resolveImport('source/tests/x.spec.ts', './helpers/login.js', files), 'source/tests/helpers/login.ts');
  assert.equal(resolveImport('source/tests/x.spec.ts', '@shared/a', files), 'source/shared/a.ts');
  assert.equal(resolveImport('source/tests/x.spec.ts', '@/lib/b', files), 'source/client/src/lib/b/index.ts');
  assert.equal(resolveImport('source/tests/x.spec.ts', '@playwright/test', files), null);
});

test('the maintained map: smoke files exist, globals cover the runner and the configs', () => {
  const t = loadTerkep();
  assert.ok(t.smoke.length >= 5);
  for (const s of t.smoke) assert.ok(existsSync(join(root, 'source', 'tests', s.fajl)), s.fajl);
  for (const s of t.szabalyok) assert.ok(s.minta && s.specek?.length, JSON.stringify(s));
  const real = (files) => selectSpecs({ files, specs: [], readSpec: () => '', importsOf: () => [], terkep: t });
  for (const f of ['package.json', 'source/package-lock.json', 'source/playwright.config.ts', 'scripts/qa/gate-e2e.mjs',
    'scripts/qa/e2e-terkep.json', 'source/scripts/run-e2e-tests.ts', 'source/tests/e2e-seed.ts', 'source/migrations/0001_x.sql',
    'source/server/auth.ts', 'source/client/src/main.tsx', 'source/vite.config.ts']) assert.equal(real([f]).scope, 'teljes', f);
  assert.equal(readFileSync(join(root, 'scripts', 'qa', 'e2e-terkep.json'), 'utf8').includes('"smoke"'), true);
});

test('name keys match whole kebab-token runs only (no substring hits like core ~ game-score)', () => {
  assert.equal(nameHasKey('blockcraft-play', 'block-craft'), true);
  assert.equal(nameHasKey('block-craft-real-touch', 'blockcraft'), true);
  assert.equal(nameHasKey('lesson-result-email-quiz', 'lesson-result-email'), true);
  assert.equal(nameHasKey('jm0-game-score-privacy', 'core'), false);
  assert.equal(nameHasKey('tornado-j7a', 'tornado'), true);
  assert.equal(nameHasKey('home-layout', 'lay'), false);
});

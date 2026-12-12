// docs/specs/2026-11-17-minosegkapuk.md E4: a szakasz-kapu teszt-leképezése és futása.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { STATUS, loadConfig } from './lib.mjs';
import { mapTests, runStageSteps, stemOf } from './stage-gate.mjs';
import { fakeCtx, statusOf } from './_fake.mjs';

const cfg = loadConfig();
const TESTS = ['tests/question-director.test.ts', 'tests/tsunami-core.test.ts', 'tests/tornado-math4.test.ts', 'tests/coupon-clock.test.ts',
  'tests/import-only.test.ts', 'tests/mojibake-guard.test.ts'];
const TEXT = { 'tests/import-only.test.ts': 'import { x } from "../server/gameQuizBankService";' };
const read = (t) => TEXT[t] ?? '';
const map = (changed) => mapTests({ changed, testFiles: TESTS, readTest: read, games: cfg.games, sharedGamePatterns: cfg.sharedGamePatterns });

test('stemOf: törzs kiterjesztés nélkül; index → a mappa neve', () => {
  assert.equal(stemOf('source/client/src/game-engine/play/questionDirector.ts'), 'questionDirector');
  assert.equal(stemOf('source/server/realtime/index.ts'), 'realtime');
});

test('mapTests: névtő (kebab), import-keresés, változott teszt önmaga', () => {
  assert.deepEqual(map(['source/client/src/game-engine/play/questionDirector.ts']).tests.includes('tests/question-director.test.ts'), true);
  assert.deepEqual(map(['source/server/gameQuizBankService.ts']).tests, ['tests/import-only.test.ts']);
  assert.deepEqual(map(['source/tests/coupon-clock.test.ts']).tests, ['tests/coupon-clock.test.ts']);
});

test('mapTests: játék-csoport — a játék fájlja a játék tesztjeit hozza; a közös játékmotor minden játékét', () => {
  assert.deepEqual(map(['source/client/src/pages/TsunamiEscapeEnglish.tsx']).tests, ['tests/tsunami-core.test.ts']);
  const shared = map(['source/client/src/game-engine/mobile/layout.ts']).tests;
  assert.ok(shared.includes('tests/tsunami-core.test.ts') && shared.includes('tests/tornado-math4.test.ts'));
});

test('mapTests: teszt nélküli fájl → unmapped (figyelmeztetés); a nem-source fájl nem számít', () => {
  const r = map(['source/server/ujModulXyz.ts', 'docs/a.md', 'source/client/src/index.css']);
  assert.deepEqual(r.unmapped, ['source/server/ujModulXyz.ts']);
  assert.deepEqual(r.tests, []);
});

// CELZOTT-FORRASUT (docs/specs/2026-12-07-celzott-forrasut.md): a test reading the changed source by path segment is targeted.
const SRC_TESTS = {
  // the real 12-06 pgtakaritas case: source/tests/e2e-mode.test.ts (the K20 chain failure the targeted selection missed)
  'tests/e2e-mode.test.ts': 'const harness = readFileSync(join(root, "scripts", "run-e2e-tests.ts"), "utf8");',
  'tests/start-wiring-guard.test.ts': 'const src = readFileSync(join(import.meta.dirname, "..", "server", "index.ts"), "utf8");',
  'tests/client-index-reader.test.ts': 'const src = readFileSync(join(import.meta.dirname, "..", "client", "src", "index.ts"), "utf8");',
  'tests/kisfilm-probe.test.ts': 'const s = read("scripts/measure/disposable-postgres-probe.mts");',
  // the real 12-06 mobil-szuro case (selected before the change too): regression guard
  'tests/home-cards-modern.test.ts': 'const list = read("client/src/components/UserFileList.tsx");',
  'tests/word-mention.test.ts': 'assert.match(text, /the run-e2e-tests command/); const k = "index";',
};
const mapSrc = (changed) => mapTests({ changed, testFiles: Object.keys(SRC_TESTS), readTest: (t) => SRC_TESTS[t] ?? '',
  games: cfg.games, sharedGamePatterns: cfg.sharedGamePatterns });

test('mapTests: a forrást idézőjeles útvonal-szegmensként olvasó teszt célzott (pgtakaritas 12-06: e2e-mode ← run-e2e-tests.ts)', () => {
  const r = mapSrc(['source/scripts/run-e2e-tests.ts']);
  assert.deepEqual(r.tests, ['tests/e2e-mode.test.ts']);
  assert.deepEqual(r.unmapped, []);
});

test('mapTests: index.ts — a szülőmappával együtt hivatkozó teszt célzott, más mappa index.ts-e nem', () => {
  assert.deepEqual(mapSrc(['source/server/index.ts']).tests, ['tests/start-wiring-guard.test.ts']);
});

test('mapTests: .mts forrás — a /<név>.mts hivatkozás célzott; hivatkozás nélkül leképezetlen (nem csendben kimarad)', () => {
  assert.deepEqual(mapSrc(['source/scripts/measure/disposable-postgres-probe.mts']).tests, ['tests/kisfilm-probe.test.ts']);
  assert.deepEqual(mapSrc(['source/scripts/measure/uj-meres.mts']).unmapped, ['source/scripts/measure/uj-meres.mts']);
});

test('mapTests: regresszió-őr — a mobil-szuro eset (UserFileList.tsx → home-cards-modern) továbbra is célzott', () => {
  assert.deepEqual(mapSrc(['source/client/src/components/UserFileList.tsx']).tests, ['tests/home-cards-modern.test.ts']);
});

test('runStageSteps: célzott + minden őr-teszt egy futásban; hiányzó leképezés WARN; scripts/qa érintésnél a saját tesztek is', async () => {
  const { ctx, calls, gate, root } = fakeCtx({ changed: ['source/server/ujModulXyz.ts', 'source/tests/coupon-clock.test.ts', 'scripts/qa/gates/lib.mjs'] });
  for (const t of ['coupon-clock.test.ts', 'mojibake-guard.test.ts', 'other.test.ts']) writeFileSync(join(root, 'source', 'tests', t), '');
  await runStageSteps({ gate, ctx, changed: ['source/server/ujModulXyz.ts', 'source/tests/coupon-clock.test.ts', 'scripts/qa/gates/lib.mjs'] });
  assert.equal(statusOf(gate, 'célzott teszt-leképezés'), STATUS.WARN);
  const unit = calls.find((c) => c.cmd === 'node' && c.args.includes('--import'));
  assert.deepEqual(unit.args.slice(3).sort(), ['tests/coupon-clock.test.ts', 'tests/mojibake-guard.test.ts']);
  assert.ok(calls.some((c) => c.cmd === 'node' && c.args[0] === '--test'), 'scripts/qa tesztek');
  assert.equal(gate.finish(), 0);
});

test('runStageSteps: bukó egységteszt → FAIL', async () => {
  const { ctx, gate } = fakeCtx({ changed: ['source/tests/coupon-clock.test.ts'], respond: (cmd, args) => (cmd === 'node' && args.includes('--import') ? { code: 1, stdout: 'not ok 1 - x' } : undefined) });
  await runStageSteps({ gate, ctx, changed: ['source/tests/coupon-clock.test.ts'] });
  assert.equal(statusOf(gate, 'egységtesztek'), STATUS.FAIL);
  assert.equal(gate.finish(), 1);
});

test('Review #878: a 3 karakternél rövidebb törzsű forrást útvonallal olvasó teszt is célzott', () => {
  const r = mapTests({ changed: ['source/server/db.ts'], testFiles: ['tests/adatbazis-olvaso.test.ts'],
    readTest: () => 'const src = readFileSync(join(root, "server", "db.ts"), "utf8");' });
  assert.deepEqual(r.tests, ['tests/adatbazis-olvaso.test.ts']);
});

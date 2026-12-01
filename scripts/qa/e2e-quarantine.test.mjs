// E2E-karantén (docs/specs/2026-12-01-e2e-karanten.md): a karanténlista séma-őre, a tesztlistára illesztés, az összesítő, és a
// valódi lista ellenőrzése (séma + minden bejegyzésnek nyitott feladat-DB tétele van, ha a helyi feladat-DB elérhető).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  CLOSED_TASK_STATES, MAX_QUARANTINE_DAYS, QUARANTINE_FILE, expiredEntries, invertListText, matchQuarantine, quarantineSummary,
  taskDbPath, validateQuarantine,
} from './e2e-quarantine.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');

const entry = (over = {}) => ({
  fajl: 'blockcraft-play.spec.ts',
  cim: 'M5 › kupon mód',
  ok: 'the first question is a grade item before the lesson loads',
  feladat: 'FLAKE-BC-M5',
  felvetel: '2026-12-01',
  lejarat: '2026-12-15',
  bizonyitek: ['46619087564 main@16030d14: unexpected', '46607698516 main@b6d8789c: unexpected'],
  ...over,
});
const list = (...tesztek) => ({ leiras: 'x', tesztek });
/** A flattenTests (e2e-shards.mjs) kimenetének alakja — csak az illesztéshez szükséges mezők. */
const flat = (file, titles, status = 'skipped') => ({ file, titles, key: ['[chromium]', file, ...titles].join(' › '), status });

test('validateQuarantine: érvényes és üres lista → nincs hiba', () => {
  assert.deepEqual(validateQuarantine(list(entry())), []);
  assert.deepEqual(validateQuarantine(list()), []);
});

test('validateQuarantine: hibás gyökér, hiányzó / üres mező → hiba a mező nevével', () => {
  assert.ok(validateQuarantine(null).length > 0);
  assert.ok(validateQuarantine({ tesztek: {} }).length > 0);
  for (const field of ['fajl', 'cim', 'ok', 'feladat', 'felvetel', 'lejarat']) {
    const e = entry();
    delete e[field];
    assert.ok(validateQuarantine(list(e)).some((p) => p.includes(field)), `${field}: nincs hiba`);
    assert.ok(validateQuarantine(list(entry({ [field]: '  ' }))).some((p) => p.includes(field)), `${field} üres: nincs hiba`);
  }
});

test('validateQuarantine: dátum — érvénytelen, a lejárat a felvétel előtt, vagy több mint MAX_QUARANTINE_DAYS nap → hiba', () => {
  assert.equal(MAX_QUARANTINE_DAYS, 30);
  assert.ok(validateQuarantine(list(entry({ felvetel: '2026-13-01' }))).some((p) => p.includes('felvetel')));
  assert.ok(validateQuarantine(list(entry({ lejarat: '2026-11-30' }))).some((p) => p.includes('lejarat')));
  assert.ok(validateQuarantine(list(entry({ lejarat: '2027-01-01' }))).some((p) => p.includes('30')));
  assert.deepEqual(validateQuarantine(list(entry({ lejarat: '2026-12-31' }))), []);
});

test('validateQuarantine: bizonyíték — legalább 2, mindegyik futásazonosítóval kezdődik, különböző futásokból', () => {
  assert.ok(validateQuarantine(list(entry({ bizonyitek: ['46619087564 main: x'] }))).some((p) => p.includes('bizonyitek')));
  assert.ok(validateQuarantine(list(entry({ bizonyitek: 'x' }))).some((p) => p.includes('bizonyitek')));
  assert.ok(validateQuarantine(list(entry({ bizonyitek: ['46619087564 a', '46619087564 b'] }))).some((p) => p.includes('különböző')));
  assert.ok(validateQuarantine(list(entry({ bizonyitek: ['main bukott', '46607698516 b'] }))).some((p) => p.includes('futásazonosító')));
});

test('validateQuarantine: feladat-kód alak, ismétlődő bejegyzés, „›” nélküli / szóközös címrész', () => {
  assert.ok(validateQuarantine(list(entry({ feladat: 'flake bc' }))).some((p) => p.includes('feladat')));
  assert.ok(validateQuarantine(list(entry(), entry())).some((p) => p.includes('kétszer')));
  assert.ok(validateQuarantine(list(entry({ cim: 'M5 ›  › x' }))).some((p) => p.includes('cim')));
});

test('matchQuarantine: fájl + teljes címút szerint választ; a nem illeszkedő bejegyzés elavult', () => {
  const tests = [flat('blockcraft-play.spec.ts', ['M5', 'kupon mód']), flat('blockcraft-play.spec.ts', ['M5', 'kupon mód 2']), flat('x.spec.ts', ['M5', 'kupon mód'])];
  const stale = entry({ cim: 'nincs ilyen' });
  const m = matchQuarantine(tests, [entry(), stale]);
  assert.deepEqual(m.quarantined.map((t) => t.key), [tests[0].key]);
  assert.deepEqual(m.rest.map((t) => t.key), [tests[1].key, tests[2].key]);
  assert.deepEqual(m.unmatched, [stale]);
  assert.deepEqual(matchQuarantine(tests, []).rest, tests);
});

test('expiredEntries: a lejárat napja még érvényes, utána lejárt', () => {
  assert.deepEqual(expiredEntries([entry()], '2026-12-15'), []);
  assert.equal(expiredEntries([entry()], '2026-12-16').length, 1);
});

test('quarantineSummary: táblázat a feladat-kóddal; bukás / flaky / meg nem futott / lejárt → figyelmeztetés, átment → nem', () => {
  const e = [entry(), entry({ cim: 'M5 › b' }), entry({ cim: 'M5 › c' }), entry({ cim: 'M5 › d', lejarat: '2026-12-02' })];
  const report = [
    flat('blockcraft-play.spec.ts', ['M5', 'kupon mód'], 'expected'),
    flat('blockcraft-play.spec.ts', ['M5', 'b'], 'unexpected'),
    flat('blockcraft-play.spec.ts', ['M5', 'c'], 'flaky'),
  ];
  const s = quarantineSummary(e, report, '2026-12-03');
  assert.match(s.text, /FLAKE-BC-M5/);
  assert.match(s.text, /4 teszt/);
  assert.equal(s.warnings.length, 3, s.warnings.join('\n'));
  assert.ok(s.warnings.some((w) => w.includes('BUKOTT') && w.includes('M5 › b')));
  assert.ok(s.warnings.some((w) => w.includes('flaky') && w.includes('M5 › c')));
  assert.ok(s.warnings.some((w) => w.includes('nem futott') && w.includes('LEJÁRT') && w.includes('M5 › d')));
  const empty = quarantineSummary([], [], '2026-12-03');
  assert.match(empty.text, /nincs karanténos teszt/);
  assert.deepEqual(empty.warnings, []);
});

test('taskDbPath: KOVETELMENY_DB elsőbbség, különben LOCALAPPDATA, annak hiányában ~/AppData/Local (mint a feladat.py)', () => {
  assert.equal(taskDbPath({ KOVETELMENY_DB: '/x/k.db', LOCALAPPDATA: '/l' }, '/h'), '/x/k.db');
  assert.equal(taskDbPath({ LOCALAPPDATA: '/l' }, '/h'), join('/l', 'hermes', 'projekt-tudas', 'websuli', 'kovetelmenyek.db'));
  assert.equal(taskDbPath({}, '/h'), join('/h', 'AppData', 'Local', 'hermes', 'projekt-tudas', 'websuli', 'kovetelmenyek.db'));
});

test('invertListText: projekt nélküli „fájl › címút” sorok, ismétlés nélkül; üres listára üres szöveg', () => {
  const a = flat('lesson-fusion.spec.ts', ['prepared audio', 'két koppintás']);
  assert.equal(invertListText([a, { ...a, key: `[firefox]${a.key.slice(10)}` }]), 'lesson-fusion.spec.ts › prepared audio › két koppintás\n');
  assert.equal(invertListText([]), '');
});

/* ---------------- őr a valódi fájlokra ---------------- */

const realPath = join(root, QUARANTINE_FILE);

test('a valódi karanténlista létezik és érvényes', () => {
  assert.ok(existsSync(realPath), `nincs ${QUARANTINE_FILE}`);
  assert.deepEqual(validateQuarantine(JSON.parse(readFileSync(realPath, 'utf8'))), []);
});

test('a valódi karanténlista minden bejegyzésének van NYITOTT feladat-DB tétele (helyben; a CI-ben nincs feladat-DB)', (t) => {
  const entries = JSON.parse(readFileSync(realPath, 'utf8')).tesztek;
  if (!entries.length) return;
  const db = taskDbPath(process.env);
  if (!db || !existsSync(db)) { t.skip('nincs helyi feladat-DB (CI) — a séma-ellenőrzés fut'); return; }
  const python = process.env.PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3');
  for (const code of new Set(entries.map((e) => e.feladat))) {
    const r = spawnSync(python, [join(root, 'scripts', 'kovetelmeny', 'feladat.py'), '--db', db, '--json', 'tetel', code], { encoding: 'utf8' });
    assert.equal(r.status, 0, `${code}: nincs feladat-DB tétel (${r.stderr.trim()})`);
    const status = JSON.parse(r.stdout).task.status;
    assert.ok(!CLOSED_TASK_STATES.includes(status), `${code}: a tétel lezárt (${status}) — a javítás PR-ja vegye ki a tesztet a karanténból`);
  }
});

test('a CI és a preflight bekötése: szeletek + számláló --quarantine-nel, nem blokkoló karantén-lépés, őr-teszt', () => {
  const ci = readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8').replace(/\r\n/g, '\n');
  assert.match(ci, /e2e-shards\.mjs plan .*--quarantine tests\/e2e-karanten\.json/);
  assert.match(ci, /e2e-shards\.mjs check .*--quarantine tests\/e2e-karanten\.json/);
  const step = /- name: Karanténos tesztek[\s\S]*?(?=\n      - name:)/.exec(ci)?.[0] ?? '';
  assert.match(step, /continue-on-error: true/);
  assert.match(step, /matrix\.part == 'kiegeszito'/);
  // Saját időkorlát: időtúllépő karanténos tesztek se fogyasszák el a kötelező job keretét (review #743).
  assert.match(step, /timeout-minutes: \d+/);
  const listStep = /- name: Karantén-lista[\s\S]*?(?=\n      - name:)/.exec(ci)?.[0] ?? '';
  assert.match(listStep, /e2e-shards\.mjs quarantine-list .*--invert-out "\$RUNNER_TEMP\/e2e-quarantine-invert\.txt"/);
  // A kiegészítő konfigok (pl. learning-flow → lesson-fusion.spec.ts) mind kihagyják a karanténos teszteket (review #743), és a
  // lista a konfig-futások ELŐTT készül.
  const configRuns = ci.match(/npx playwright test --config playwright\.[a-z-]+\.config\.ts[^\n]*/g) ?? [];
  assert.ok(configRuns.length >= 6, `kevés kiegészítő konfig-futás: ${configRuns.length}`);
  for (const run of configRuns) assert.match(run, /--test-list-invert "\$RUNNER_TEMP\/e2e-quarantine-invert\.txt"/, run);
  assert.ok(ci.indexOf('- name: Karantén-lista') < ci.indexOf('--config playwright.'), 'a karantén-lista a konfig-futások előtt készüljön');
  assert.match(ci, /e2e-shards\.mjs quarantine-report /);
  assert.match(ci, /name: e2e-quarantine-report/);
  assert.match(ci, /node --test .*scripts\/qa\/e2e-quarantine\.test\.mjs/);
  const cfg = JSON.parse(readFileSync(join(here, 'gates', 'gates.config.json'), 'utf8'));
  assert.ok(cfg.preflightTests.includes('../scripts/qa/e2e-quarantine.test.mjs'));
});

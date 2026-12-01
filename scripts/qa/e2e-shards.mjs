#!/usr/bin/env node
// A CI „Playwright E2E” körének szeletelése (docs/specs/2026-11-18-ci-e2e-szeleteles.md).
//
//   plan  : a teljes tesztlistát (`playwright test --list --reporter=json`) súlyozva N szeletre osztja, és a kért szelet
//           tesztjeit a Playwright `--test-list` formátumában írja ki. Tiszta függvény: ugyanarra a listára, súlyfájlra és N-re
//           minden gépen ugyanazt adja — a szelet-jobok egymástól függetlenül számolják ki.
//   check : számláló-ellenőr. A szeletek JSON-jelentéseiből (`--reporter=json`) igazolja, hogy a lista MINDEN tesztje pontosan egy
//           szeletben lefutott ÉS átment (`expected` / `flaky`; a listában is deklarált `test.skip` / `fixme` külön számolva), és
//           az átment + deklaráltan kihagyott tesztek összege = a lista teljes száma. Eltérésnél kilépési kód 1.
//
// Függőség nélküli Node ESM. Használat:
//   node scripts/qa/e2e-shards.mjs plan  --list <lista.json> --weights <sulyok.json> --total <N> --part <k> --out <szelet.txt>
//   node scripts/qa/e2e-shards.mjs check --list <lista.json> --reports <mappa> --total <N> [--weights-out <mert-sulyok.json>]
//
// E2E-karantén (docs/specs/2026-12-01-e2e-karanten.md): `plan` / `check` `--quarantine <karanten.json>`-nal a karanténos teszteket
// kihagyja / nem várja; `quarantine-list` a karantén-futás `--test-list`-jét írja, `quarantine-report` az összesítőt (sosem buktat):
//   node scripts/qa/e2e-shards.mjs quarantine-list   --list <lista.json> --quarantine <karanten.json> --out <karanten.txt>
//                                                     [--invert-out <projekt-nelkul.txt>]   (a kiegészítő konfigok --test-list-invert-je)
//   node scripts/qa/e2e-shards.mjs quarantine-report --quarantine <karanten.json> --report <jelentes.json> [--today YYYY-MM-DD]

import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { invertListText, matchQuarantine, quarantineSummary, validateQuarantine } from './e2e-quarantine.mjs';

/** A Playwright `--test-list` sorának elválasztója (`loadTestList`: a sort a `›` mentén bontja, a darabokat levágja). */
export const SEP = ' › ';
export const reportName = (part) => `e2e-report-${part}.json`;

/**
 * A JSON-riporter kimenete → lapos tesztlista, a lista sorrendjében. A gyökér-szvit a fájl (a címe nem része a címútnak), a
 * beágyazott szvitek a `describe`-ok; a névtelen `describe` nem része a címútnak (a Playwright `titlePath()` szabálya).
 */
export function flattenTests(json) {
  const out = [];
  const walk = (suite, titles, root) => {
    const path = root || !suite.title ? titles : [...titles, suite.title];
    for (const spec of suite.specs ?? []) {
      for (const t of spec.tests ?? []) {
        const project = t.projectName ?? '';
        const full = [...path, spec.title];
        out.push({
          id: `${spec.id}::${project}`,
          project,
          file: spec.file,
          titles: full,
          key: [`[${project}]`, spec.file, ...full].join(SEP),
          status: t.status,
          // A deklarált elvárás: `test.skip` / `test.fixme` → "skipped" (a `--list` is így adja), különben "passed".
          expectedStatus: t.expectedStatus ?? 'passed',
          resultStatuses: (t.results ?? []).map((r) => r.status),
          results: (t.results ?? []).length,
          durationMs: (t.results ?? []).reduce((n, r) => n + (r.duration ?? 0), 0),
        });
      }
    }
    for (const child of suite.suites ?? []) walk(child, path, false);
  };
  for (const suite of json.suites ?? []) walk(suite, [], true);
  return out;
}

/** A `--test-list` nem tud kifejezni `›`-t tartalmazó, üres vagy szóközzel kezdődő / végződő címet: ezeket előre megnevezzük. */
export function inexpressible(tests) {
  return tests.filter((t) => t.titles.some((p) => p === '' || p !== p.trim() || p.includes('›')) || t.file.includes('›')).map((t) => t.key);
}

export function validateWeights(w) {
  const bad = (msg) => { throw new Error(`Hibás súlyfájl: ${msg}`); };
  if (!w || typeof w !== 'object') bad('nem objektum');
  if (!(Number.isFinite(w.defaultSecPerTest) && w.defaultSecPerTest > 0)) bad('defaultSecPerTest > 0 kell');
  for (const [f, v] of Object.entries(w.files ?? {})) if (!(Number.isFinite(v) && v > 0)) bad(`files["${f}"] > 0 kell`);
  if (w.splittable !== undefined && !(Array.isArray(w.splittable) && w.splittable.every((f) => typeof f === 'string'))) bad('splittable: fájlnevek tömbje');
  return w;
}

const weightOf = (test, w) => w.files?.[test.file] ?? w.defaultSecPerTest;

/**
 * Súlyozott felosztás. Egység = egy fájl összes tesztje (a fájlon belüli sorrend és a `serial` csoportok együtt maradnak);
 * CSAK a súlyfájl `splittable` listáján szereplő fájl bontható egymást követő tesztek darabjaira, ha nehezebb a szelet-cél
 * felénél. Kiosztás: a legnehezebb egység a pillanatnyilag legkönnyebb szeletbe (holtversenyben név, illetve sorszám szerint).
 * A bemeneti lista sorrendjétől független (vak ellenőr L2): a felosztás előtt a tesztek a stabil `key` (projekt › fájl › címút)
 * szerint rendeződnek; a Playwright a `--test-list` sorrendjétől függetlenül a saját sorrendjében futtat.
 * @returns {{ tests: object[], weight: number }[]} `total` szelet; a szeleten belül `key` szerinti sorrend.
 */
export function partition(input, weights, total) {
  if (!(Number.isInteger(total) && total >= 1)) throw new Error(`A szeletek száma pozitív egész legyen (kaptam: ${total}).`);
  const byKey = (a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const tests = [...input].sort(byKey);
  const order = new Map(tests.map((t, i) => [t, i]));
  const byFile = new Map();
  for (const t of tests) byFile.set(t.file, [...(byFile.get(t.file) ?? []), t]);
  const sum = tests.reduce((n, t) => n + weightOf(t, weights), 0);
  const cap = sum / total / 2;
  const units = [];
  for (const [file, list] of byFile) {
    const w = list.reduce((n, t) => n + weightOf(t, weights), 0);
    const chunks = (weights.splittable ?? []).includes(file) && w > cap ? Math.ceil(w / cap) : 1;
    const size = Math.ceil(list.length / chunks);
    for (let c = 0; c * size < list.length; c++) {
      const part = list.slice(c * size, (c + 1) * size);
      units.push({ name: `${file}#${String(c).padStart(3, '0')}`, tests: part, weight: part.reduce((n, t) => n + weightOf(t, weights), 0) });
    }
  }
  units.sort((a, b) => b.weight - a.weight || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const buckets = Array.from({ length: total }, () => ({ tests: [], weight: 0 }));
  for (const u of units) {
    let best = 0;
    for (let i = 1; i < total; i++) if (buckets[i].weight < buckets[best].weight) best = i;
    buckets[best].tests.push(...u.tests);
    buckets[best].weight += u.weight;
  }
  for (const b of buckets) b.tests.sort((x, y) => order.get(x) - order.get(y));
  return buckets;
}

export const testListText = (tests) => `${tests.map((t) => t.key).join('\n')}\n`;

/**
 * Számláló-ellenőr (tiszta): `listed` a teljes lista, `shards` a szeletenkénti jelentés tesztjei (`null` = hiányzó jelentés).
 *
 * „Lefutott és átment” (vak ellenőr L1, második védvonal a bukásra): a teszt végeredménye `expected` vagy `flaky` (a Playwright
 * `ok()` szabálya; `flaky` = újrapróbával átment). Szándékos kihagyás: a jelentésben `skipped`, ÉS a listában is kihagyottként
 * deklarált (`expectedStatus: "skipped"` — `test.skip` / `test.fixme`; a Playwright 1.57 `--list` kimenete ezt így adja, mérve) —
 * ezt külön számoljuk. Minden más (bukott `unexpected`, megszakadt, a futás közben kihagyott `test.skip()`, eredmény nélküli) bukás.
 * @returns {{ ok: boolean, problems: string[], rows: { part: string, count: number, ran: number, skipped: number, minutes: number }[], sum: number, skipped: number, expected: number }}
 */
export function checkCoverage(listed, shards) {
  const problems = [];
  const want = new Map(listed.map((t) => [t.id, t]));
  if (want.size !== listed.length) problems.push(`A lista ${listed.length - want.size} ismétlődő azonosítót tartalmaz.`);
  const seen = new Map();
  const rows = [];
  for (const [part, tests] of shards) {
    if (!tests) { problems.push(`A(z) ${part}. szelet jelentése hiányzik.`); continue; }
    let ran = 0;
    let skipped = 0;
    for (const t of tests) {
      const decl = want.get(t.id);
      if (!decl) problems.push(`A(z) ${part}. szeletben a listán nem szereplő teszt futott: ${t.key}`);
      if (seen.has(t.id)) problems.push(`Kétszer futott (a ${seen.get(t.id)}. és a ${part}. szeletben): ${t.key}`);
      else seen.set(t.id, part);
      if (t.results === 0) problems.push(`A(z) ${part}. szeletben nem futott le (nincs eredménye): ${t.key}`);
      else if (t.status === 'expected' || t.status === 'flaky') ran += 1;
      else if (t.status === 'skipped' && decl?.expectedStatus === 'skipped' && t.resultStatuses.every((s) => s === 'skipped')) skipped += 1;
      else problems.push(`A(z) ${part}. szeletben nem ment át (${t.status}; eredmények: ${t.resultStatuses.join(', ')}): ${t.key}`);
    }
    rows.push({ part: String(part), count: tests.length, ran, skipped, minutes: tests.reduce((n, t) => n + t.durationMs, 0) / 60_000 });
  }
  for (const t of listed) if (!seen.has(t.id)) problems.push(`Egyik szeletben sem futott: ${t.key}`);
  const sum = rows.reduce((n, r) => n + r.ran, 0);
  const skipped = rows.reduce((n, r) => n + r.skipped, 0);
  if (sum + skipped !== listed.length) {
    problems.push(`A szeletekben átment tesztek (${sum}) és a deklarált kihagyások (${skipped}) összege ${sum + skipped}, a lista teljes száma ${listed.length}.`);
  }
  return { ok: problems.length === 0, problems, rows, sum, skipped, expected: listed.length };
}

/** A jelentésekből mért súlyok (mp / teszt, fájlonként) — a súlyfájl frissítéséhez; a `splittable` lista megmarad. */
export function measuredWeights(tests, previous = {}) {
  const by = new Map();
  for (const t of tests) {
    const cur = by.get(t.file) ?? { ms: 0, n: 0 };
    by.set(t.file, { ms: cur.ms + t.durationMs, n: cur.n + 1 });
  }
  const files = {};
  for (const [file, v] of [...by].sort(([a], [b]) => (a < b ? -1 : 1))) files[file] = Math.max(0.1, Math.round((v.ms / v.n / 1000) * 10) / 10);
  const all = Object.values(files).sort((a, b) => a - b);
  return { ...previous, defaultSecPerTest: all.length ? all[Math.floor(all.length / 2)] : previous.defaultSecPerTest ?? 5, files };
}

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8').replace(/^﻿/, ''));

function argsOf(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i]?.startsWith('--') || argv[i + 1] === undefined) throw new Error(`Hibás kapcsoló: ${argv[i]}`);
    out[argv[i].slice(2)] = argv[i + 1];
  }
  return out;
}

function need(opts, names) {
  for (const n of names) if (!opts[n]) throw new Error(`Hiányzó kapcsoló: --${n}`);
}

/**
 * `--quarantine` nélkül a teljes lista; vele a karanténos tesztek nélküli lista. Érvénytelen karanténlista vagy semmire nem
 * illeszkedő (elavult) bejegyzés hiba — a kötelező kör ne fusson csendben elavult karanténnal.
 * @returns {{ tests: object[], quarantined: object[] }}
 */
function applyQuarantine(tests, opts) {
  if (!opts.quarantine) return { tests, quarantined: [] };
  const json = readJson(opts.quarantine);
  const problems = validateQuarantine(json);
  if (problems.length) throw new Error(`Érvénytelen karanténlista (${opts.quarantine}):\n${problems.join('\n')}`);
  const m = matchQuarantine(tests, json.tesztek);
  if (m.unmatched.length) {
    throw new Error(`A karanténlista elavult bejegyzése egyetlen tesztre sem illeszkedik (átnevezett / törölt teszt — javítsd vagy töröld):\n${m.unmatched.map((e) => `${e.fajl} › ${e.cim}`).join('\n')}`);
  }
  return { tests: m.rest, quarantined: m.quarantined };
}

const table = (head, rows) => [head, ...rows].map((r) => r.map((c, i) => String(c).padStart(i === 0 ? 8 : 12)).join(' ')).join('\n');

function plan(opts, log) {
  need(opts, ['list', 'weights', 'total', 'part', 'out']);
  const total = Number(opts.total);
  const part = Number(opts.part);
  if (!(Number.isInteger(part) && part >= 1 && part <= total)) throw new Error(`--part 1 és ${opts.total} közötti egész legyen (kaptam: ${opts.part}).`);
  const { tests, quarantined } = applyQuarantine(flattenTests(readJson(opts.list)), opts);
  if (!tests.length) throw new Error('A tesztlista üres.');
  if (quarantined.length) log(`[e2e-shards] karanténban (nem kötelező, a kiegészítő rész futtatja): ${quarantined.length} teszt`);
  const bad = inexpressible(tests);
  if (bad.length) throw new Error(`A --test-list nem tudja kifejezni ezeket a címeket (ne legyen bennük „›”, se szélső szóköz):\n${bad.join('\n')}`);
  const keys = new Set(tests.map((t) => t.key));
  if (keys.size !== tests.length) throw new Error(`A listában ${tests.length - keys.size} azonos című teszt van ugyanabban a fájlban — a --test-list nem tudja megkülönböztetni őket.`);
  const weights = validateWeights(readJson(opts.weights));
  const buckets = partition(tests, weights, total);
  const empty = buckets.findIndex((b) => b.tests.length === 0);
  if (empty >= 0) throw new Error(`A(z) ${empty + 1}. szelet üres lenne (${tests.length} teszt, ${total} szelet).`);
  writeFileSync(opts.out, testListText(buckets[part - 1].tests));
  log(table(['szelet', 'teszt', 'becsült perc'], buckets.map((b, i) => [`${i + 1}${i + 1 === part ? '*' : ''}`, b.tests.length, (b.weight / 60).toFixed(1)])));
  log(`[e2e-shards] ${part}/${total}. szelet: ${buckets[part - 1].tests.length} teszt a ${tests.length}-ból → ${opts.out}`);
  return 0;
}

function check(opts, log) {
  need(opts, ['list', 'reports', 'total']);
  const total = Number(opts.total);
  if (!(Number.isInteger(total) && total >= 1)) throw new Error(`--total pozitív egész legyen (kaptam: ${opts.total}).`);
  const { tests: listed, quarantined } = applyQuarantine(flattenTests(readJson(opts.list)), opts);
  const shards = new Map();
  for (let part = 1; part <= total; part++) {
    const path = join(opts.reports, reportName(part));
    shards.set(part, existsSync(path) ? flattenTests(readJson(path)) : null);
  }
  const res = checkCoverage(listed, shards);
  const text = [
    table(['szelet', 'teszt', 'átment', 'kihagyott', 'tesztperc'], res.rows.map((r) => [r.part, r.count, r.ran, r.skipped, r.minutes.toFixed(1)])),
    `[e2e-shards] a szeletekben lefutott (átment) tesztek összege: ${res.sum}; a lista teljes száma: ${res.expected} → ${res.ok ? 'EGYEZIK' : 'ELTÉR'} (deklarált kihagyás: ${res.skipped})`,
    ...(quarantined.length ? [`[e2e-shards] karanténban (nem számít, a kiegészítő rész futtatja): ${quarantined.length} teszt`] : []),
  ].join('\n');
  log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### E2E számláló-ellenőr\n\n\`\`\`text\n${text}\n\`\`\`\n`);
  if (opts['weights-out']) {
    const prev = opts.weights && existsSync(opts.weights) ? readJson(opts.weights) : {};
    writeFileSync(opts['weights-out'], `${JSON.stringify(measuredWeights([...shards.values()].flatMap((t) => t ?? []), prev), null, 2)}\n`);
  }
  if (!res.ok) {
    log(`[e2e-shards] HIBA (${res.problems.length}):\n${res.problems.slice(0, 40).join('\n')}${res.problems.length > 40 ? `\n… és még ${res.problems.length - 40}` : ''}`);
    return 1;
  }
  return 0;
}

/** A karantén-futás `--test-list`-je: pontosan a karanténos tesztek (üres karanténnál üres fájl). */
function quarantineList(opts, log) {
  need(opts, ['list', 'quarantine', 'out']);
  const { quarantined } = applyQuarantine(flattenTests(readJson(opts.list)), opts);
  writeFileSync(opts.out, quarantined.length ? testListText(quarantined) : '');
  if (opts['invert-out']) writeFileSync(opts['invert-out'], invertListText(quarantined));
  log(`[e2e-shards] karantén-futás: ${quarantined.length} teszt → ${opts.out}${opts['invert-out'] ? ` (kiegészítő konfigok kihagyási listája: ${opts['invert-out']})` : ''}`);
  return 0;
}

/**
 * A karantén-futás összesítője a job „Summary”-jába + `::warning::` annotáció minden nem átment / nem futott / lejárt tesztre.
 * Sosem buktat (a karanténos teszt a döntés szerint nem blokkol); csak érvénytelen karanténlista hiba.
 */
function quarantineReport(opts, log) {
  need(opts, ['quarantine']);
  const json = readJson(opts.quarantine);
  const problems = validateQuarantine(json);
  if (problems.length) throw new Error(`Érvénytelen karanténlista (${opts.quarantine}):\n${problems.join('\n')}`);
  // A futás jelentése lehet hiányzó vagy csonka (időtúllépés, megszakadt futás): ez figyelmeztetés, az összesítő akkor is elkészül
  // (minden teszt „nem futott”) — a karanténos futás a döntés szerint nem blokkol. A karanténlista érvényessége szigorú marad.
  let report = [];
  let readProblem = null;
  if (opts.report && existsSync(opts.report)) {
    try { report = flattenTests(readJson(opts.report)); } catch (err) { readProblem = `a karantén-futás jelentése olvashatatlan (${opts.report}): ${err instanceof Error ? err.message : String(err)}`; }
  }
  const today = opts.today ?? new Date().toISOString().slice(0, 10);
  const { text, warnings } = quarantineSummary(json.tesztek, report, today);
  if (readProblem) warnings.unshift(readProblem);
  log(text);
  for (const w of warnings) log(`::warning title=E2E-karantén::${w}`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
  return 0;
}

export function main(argv, log = console.log) {
  const [cmd, ...rest] = argv;
  try {
    const opts = argsOf(rest);
    if (cmd === 'plan') return plan(opts, log);
    if (cmd === 'check') return check(opts, log);
    if (cmd === 'quarantine-list') return quarantineList(opts, log);
    if (cmd === 'quarantine-report') return quarantineReport(opts, log);
    throw new Error('Használat: e2e-shards.mjs plan|check|quarantine-list|quarantine-report … (lásd a fájl fejlécét)');
  } catch (err) {
    log(`[e2e-shards] HIBA: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(main(process.argv.slice(2)));

// E2E-karantén (docs/specs/2026-12-01-e2e-karanten.md, tulajdonosi döntés 2026-12-01): a PR-tól független, mérten instabil
// e2e-tesztek verziózott listája. A karanténos teszt a CI kötelező szeleteiből kimarad (nem buktatja a „Playwright E2E”-t), de a
// kiegészítő rész nem blokkoló lépésében lefut, és az összesítőben + `::warning::` annotációban látszik.
//
// Tiszta, függőség nélküli függvények (Node ESM); a parancssori felület az `e2e-shards.mjs` `plan` / `check --quarantine`,
// `quarantine-list` és `quarantine-report` parancsa.

import { homedir } from 'node:os';
import { join } from 'node:path';

/** A karanténlista helye a repó gyökeréhez képest (a CI a `source/` mappából `tests/e2e-karanten.json`-ként olvassa). */
export const QUARANTINE_FILE = 'source/tests/e2e-karanten.json';
/** A bejegyzés legfeljebb ennyi napig érvényes a felvételtől (utána a CI figyelmeztet; hosszabbítás új bizonyítékkal). */
export const MAX_QUARANTINE_DAYS = 30;
/** Lezárt feladat-DB állapotok: ilyen tételű bejegyzés nem maradhat a listán (a javítás PR-ja veszi ki a tesztet). */
export const CLOSED_TASK_STATES = Object.freeze(['kesz', 'elvetve', 'felulirva']);
/** A címút elválasztója (a Playwright `--test-list` és az `e2e-shards.mjs` kulcsa is ezt használja). */
const SEP = ' › ';
const FIELDS = ['fajl', 'cim', 'ok', 'feladat', 'felvetel', 'lejarat'];
const DAY_MS = 86_400_000;

/** `YYYY-MM-DD` → UTC éjfél ms-ban; érvénytelen naptári dátumra `null`. */
function dayOf(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const ms = Date.parse(`${s}T00:00:00Z`);
  return Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== s ? null : ms;
}

/** A bejegyzés azonosítója: a forrásfájl és a teljes címút (projekt nélkül — minden projektre vonatkozik). */
export const entryKey = (e) => `${e.fajl}${SEP}${e.cim}`;
const testKey = (t) => [t.file, ...t.titles].join(SEP);

/**
 * Séma-ellenőrzés. @returns {string[]} a problémák (üres = érvényes).
 * Bejegyzés: `fajl` (a teszt forrásfájlja a `source/tests`-hez képest), `cim` (a describe-ok és a teszt címe ` › `-tel),
 * `ok`, `feladat` (feladat-DB kód), `felvetel`, `lejarat` (`YYYY-MM-DD`, legfeljebb 30 nap), `bizonyitek` (legalább 2
 * különböző CI-futás, mindegyik a futásazonosítóval kezdődik).
 */
export function validateQuarantine(json) {
  if (!json || typeof json !== 'object' || !Array.isArray(json.tesztek)) return ['A karanténlista gyökere `{ "tesztek": [...] }` alakú objektum legyen.'];
  const problems = [];
  const seen = new Set();
  json.tesztek.forEach((e, i) => {
    const at = `tesztek[${i}]`;
    if (!e || typeof e !== 'object') { problems.push(`${at}: nem objektum`); return; }
    for (const f of FIELDS) if (typeof e[f] !== 'string' || !e[f].trim()) problems.push(`${at}.${f}: kötelező, nem üres szöveg`);
    if (typeof e.cim === 'string' && e.cim.trim() && e.cim.split(SEP).some((p) => !p || p !== p.trim())) {
      problems.push(`${at}.cim: a címrészek „ › ”-tel elválasztva, üres és szélső szóközös rész nélkül`);
    }
    if (typeof e.feladat === 'string' && e.feladat.trim() && !/^[A-Z0-9][A-Z0-9-]*[A-Z0-9]$/.test(e.feladat)) {
      problems.push(`${at}.feladat: feladat-DB kód (nagybetű, szám, kötőjel), kaptam: ${e.feladat}`);
    }
    const from = dayOf(e.felvetel);
    const to = dayOf(e.lejarat);
    if (typeof e.felvetel === 'string' && e.felvetel.trim() && from === null) problems.push(`${at}.felvetel: érvénytelen dátum (YYYY-MM-DD): ${e.felvetel}`);
    if (typeof e.lejarat === 'string' && e.lejarat.trim() && to === null) problems.push(`${at}.lejarat: érvénytelen dátum (YYYY-MM-DD): ${e.lejarat}`);
    if (from !== null && to !== null) {
      if (to < from) problems.push(`${at}.lejarat: a felvétel (${e.felvetel}) előtt van`);
      else if (to - from > MAX_QUARANTINE_DAYS * DAY_MS) problems.push(`${at}.lejarat: legfeljebb ${MAX_QUARANTINE_DAYS} nappal a felvétel után`);
    }
    if (!Array.isArray(e.bizonyitek) || e.bizonyitek.length < 2) {
      problems.push(`${at}.bizonyitek: legalább 2 CI-futás kell (a felvételi szabály: 2 független végleges bukás)`);
    } else {
      const ids = e.bizonyitek.map((b) => (typeof b === 'string' ? /^(\d{6,})\s/.exec(b)?.[1] : undefined));
      if (ids.some((id) => !id)) problems.push(`${at}.bizonyitek: minden elem a CI-futásazonosítóval kezdődjön („<run-id> <ág>@<sha>: …”)`);
      else if (new Set(ids).size < 2) problems.push(`${at}.bizonyitek: legalább 2 különböző CI-futás kell`);
    }
    if (typeof e.fajl === 'string' && typeof e.cim === 'string') {
      const k = entryKey(e);
      if (seen.has(k)) problems.push(`${at}: kétszer szerepel: ${k}`);
      seen.add(k);
    }
  });
  return problems;
}

/**
 * A tesztlista (az `e2e-shards.mjs` `flattenTests` kimenete) szétválasztása. @returns {{ quarantined: object[], rest: object[],
 * unmatched: object[] }} — `unmatched`: semmire nem illeszkedő (elavult: átnevezett / törölt teszt) bejegyzés.
 */
export function matchQuarantine(tests, entries) {
  const wanted = new Map(entries.map((e) => [entryKey(e), e]));
  const hit = new Set();
  const quarantined = [];
  const rest = [];
  for (const t of tests) {
    const k = testKey(t);
    if (wanted.has(k)) { quarantined.push(t); hit.add(k); } else rest.push(t);
  }
  return { quarantined, rest, unmatched: entries.filter((e) => !hit.has(entryKey(e))) };
}

/** A `today` (`YYYY-MM-DD`) napon már lejárt bejegyzések (a lejárat napja még érvényes). */
export function expiredEntries(entries, today) {
  const now = dayOf(today);
  return entries.filter((e) => now !== null && dayOf(e.lejarat) !== null && dayOf(e.lejarat) < now);
}

const STATUS_TEXT = { expected: 'átment', flaky: 'flaky (újrapróbával zöld)', unexpected: 'BUKOTT', skipped: 'kihagyva', interrupted: 'megszakadt' };

/**
 * A karantén-futás összesítője (Markdown) és a figyelmeztetések. `reportTests`: a karantén-futás jelentése `flattenTests` alakban
 * (hiányzó jelentésnél üres tömb). Figyelmeztetés: minden nem átment / nem futott teszt, és minden lejárt bejegyzés.
 */
export function quarantineSummary(entries, reportTests, today) {
  if (!entries.length) return { text: '### E2E-karantén (nem blokkol)\n\nnincs karanténos teszt.\n', warnings: [] };
  const byKey = new Map(reportTests.map((t) => [testKey(t), t]));
  const expired = new Set(expiredEntries(entries, today).map(entryKey));
  const warnings = [];
  const rows = entries.map((e) => {
    const t = byKey.get(entryKey(e));
    const result = t ? STATUS_TEXT[t.status] ?? t.status : 'nem futott';
    const late = expired.has(entryKey(e)) ? ` — LEJÁRT (${e.lejarat})` : '';
    if ((t?.status !== 'expected') || late) warnings.push(`${entryKey(e)}: ${result}${late} — ${e.feladat}`);
    return `| \`${entryKey(e)}\` | ${result}${late} | ${e.feladat} | ${e.lejarat} |`;
  });
  const text = [
    `### E2E-karantén (nem blokkol) — ${entries.length} teszt`,
    '',
    'A karanténos tesztek nem buktatják a kötelező „Playwright E2E”-t (docs/specs/2026-12-01-e2e-karanten.md); a javításuk a feladat-DB tétel.',
    '',
    '| teszt | eredmény | feladat | lejárat |',
    '|---|---|---|---|',
    ...rows,
    '',
  ].join('\n');
  return { text, warnings };
}

/**
 * A helyi feladat-DB útja — ugyanaz, mint a `scripts/kovetelmeny/feladat.py` alapértéke (`KOVETELMENY_DB`, különben
 * `LOCALAPPDATA`, annak hiányában `~/AppData/Local`). Hogy létezik-e (CI-ben nem), azt a hívó ellenőrzi.
 */
export function taskDbPath(env, home = homedir()) {
  if (env.KOVETELMENY_DB) return env.KOVETELMENY_DB;
  return join(env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'hermes', 'projekt-tudas', 'websuli', 'kovetelmenyek.db');
}

/**
 * A `--test-list-invert` sorai projekt nélkül (`fájl › címút`): a kiegészítő konfigok (más projektnévvel is) ugyanazokat a
 * spec-fájlokat választhatják ki (pl. learning-flow → lesson-fusion.spec.ts), a karanténos teszt ott sem blokkolhat.
 */
export function invertListText(tests) {
  const lines = [...new Set(tests.map(testKey))];
  return lines.length ? `${lines.join('\n')}\n` : '';
}

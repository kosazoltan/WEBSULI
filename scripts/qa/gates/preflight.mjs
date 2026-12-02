#!/usr/bin/env node
// Gyors előellenőrzés a kapulánc nehéz-zárja ELŐTT (docs/specs/2026-11-29-lanc-gyokerok.md 6. pont).
// Mérve: az ESLint-, no-lookbehind-, tsc- és háromfázis-hibák a stage / push kapuban, a nehéz-zár (és akár órás várakozás) után
// derültek ki. Itt ugyanazok a gyors kapulépések futnak (a lint kapu gyors módja, a repó saját three-phase-check-je, a pre-pr
// kapu PR-leírás-ellenőrzése, a repó-szintű őr-tesztek) — saját szabály nincs, így nem csúszhat el a kapuktól.
// Használat: node scripts/qa/gates/preflight.mjs [--base origin/main] [--body-file <PR-leírás>]
// Kilépés: 0 zöld, 1 bukás (a hibás lépés neve és oka a táblában).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { STATUS, argValue, cmdResult, createGate, isMain, makeContext, writeLog } from './lib.mjs';
import { runLintSteps } from './lint-gate.mjs';
import { checkPrBody } from './pre-pr-gate.mjs';

export const PREFLIGHT_STEPS = Object.freeze(['lint (gyors mód)', 'háromfázisú rend (three-phase-check)', 'PR-leírás sablon', 'repó-szintű őr-tesztek', 'bot-hibaosztály emlékeztető']);

/**
 * Determinisztikus bot-hibaosztály emlékeztető (docs/specs/2026-11-29-lanc-gyokerok.md 1. pont): a 45 bot-szál osztályaiból
 * azok, amelyek a hozzáadott sorokból gépileg felismerhetők. Csak JELZÉS (WARN) a PR előtt — a szerző maga nézi meg; helyi
 * modell nincs benne (a modell-alapú lista mért visszahívása 3/11 < 95%, ezért alapból kikapcsolt).
 */
const SRC = /^source\/(?:client|server|shared)\/.+\.(?:ts|tsx|js|mjs)$/;
const TESTF = /(?:^|\/)tests?\/|\.test\.|\.spec\./;
export const BOT_CLASS_RULES = Object.freeze([
  { id: 'regex', n: 9, file: SRC, re: /new RegExp\(|\/(?:[^/\s*\\]|\\.)(?:[^/\n\\]|\\.)*\/[dgimsuyv]*\s*(?:\.test\(|\.exec\(|[;,)])/, msg: 'új regex / heurisztika: teszteld hétköznapi (nem célzott) mondaton a hamis találatot és gyakori változaton a hiányt' },
  { id: 'ujraproba', n: 5, file: SRC, re: /MAX_ATTEMPTS|maxAttempts|\battempts?\b|\bretry|exhaust/i, msg: 'újrapróba / limit: ragadhat-e sor a limit után, félbe maradhat-e két lépés között, mozdul-e az idempotencia-ablak mezője' },
  { id: 'regi-allapot', n: 5, file: SRC, re: /checkpoint|fingerprint|sourceHash|promptVersion|PROMPT_VERSION|\bcache/i, msg: 'mentett állapot / lenyomat: felülírhatja-e az aktuális érték a mentettet, újrahasznosul-e régi változat (régi worker deploy alatt)' },
  { id: 'kerekites', n: 3, file: SRC, re: /toFixed\(|Math\.round\(|\bround\(/, msg: 'kerekítés: a küszöbdöntés a kerekítés ELŐTT történjen; lebegőpontos összegnél tűrés' },
  { id: 'koteg', n: 2, file: SRC, re: /\bbatch|rate.?limit|setTimeout\(|\bsleep\(/i, msg: 'kötegelt / külső hívás: sebességkorlát, a hívó időkorlátja (sorosan várakozó köteg)' },
  { id: 'bizalom', n: 2, file: SRC, re: /x-forwarded-for|cf-connecting-ip|x-real-ip/i, msg: 'bizalmi lánc: kliens által írt fejléc nem írhatja felül a hiteles értéket' },
  { id: 'ui', n: 2, file: /^source\/client\/.+\.(?:css|tsx)$/, re: /white-space:\s*nowrap|whiteSpace:\s*["']nowrap|(?:^|[\s;{])(?:color|background(?:-color)?)\s*:/, msg: 'UI: keskeny mobilnézet túlcsordulása, szövegkontraszt ≥ 4,5:1 minden évfolyamtémán' },
  { id: 'topologia', n: 1, file: /^source\/(?:server|shared)\//, re: /process\.env\.[A-Z][A-Z0-9_]+/, msg: 'új env-kapcsoló: eléri-e a statikus frontend-buildet (Vercel) és minden folyamatot' },
  { id: 'git', n: 3, file: /^scripts\//, re: /\bgit\b.*\b(?:cherry|patch-id|merge-base)|squash/i, msg: 'git-szemantika: squash-olt előzmény, szóköz-érzékeny tartalom' },
]);
export function botClassHints(added) {
  const hits = new Map();
  for (const { file, text } of added ?? []) {
    if (!file || TESTF.test(file)) continue;
    for (const r of BOT_CLASS_RULES) {
      if (r.file.test(file) && r.re.test(String(text))) {
        const h = hits.get(r.id) ?? { id: r.id, n: r.n, msg: r.msg, files: new Set() };
        h.files.add(file); hits.set(r.id, h);
      }
    }
  }
  return [...hits.values()].map((h) => ({ ...h, files: [...h.files] })).sort((a, b) => b.n - a.n);
}

/** A config `preflightTests` listájából a ténylegesen létező tesztfájlok (source-relatív útvonal). */
export function preflightTests(cfg, exists) {
  return (Array.isArray(cfg?.preflightTests) ? cfg.preflightTests : []).filter((t) => typeof t === 'string' && exists(t));
}

export async function runPreflight({ gate, ctx, bodyFile }) {
  const { exec, root, src, base, node, cfg } = ctx;
  await runLintSteps({ gate, ctx, mode: 'fast' });
  await gate.step('háromfázisú rend (three-phase-check)', () => cmdResult(exec(node, [join(root, 'scripts/qa/three-phase-check.mjs'), '--base', base], { cwd: root })));
  await gate.step('PR-leírás sablon', () => {
    if (!bodyFile) return { status: STATUS.SKIP, note: 'nincs --body-file' };
    if (!existsSync(bodyFile)) return { status: STATUS.FAIL, note: `nincs PR-leírás: ${bodyFile}` };
    const missing = checkPrBody(readFileSync(bodyFile, 'utf8'));
    return missing.length ? { status: STATUS.FAIL, note: `hiányzik: ${missing.join('; ')}` } : { status: STATUS.PASS };
  });
  const tests = preflightTests(cfg, (t) => existsSync(join(src, t)));
  await gate.step('repó-szintű őr-tesztek', () => {
    if (!tests.length) return { status: STATUS.SKIP, note: 'nincs preflightTests' };
    if (!existsSync(join(src, 'node_modules'))) return { status: STATUS.FAIL, note: 'nincs source/node_modules — npm.cmd ci --prefix source --ignore-scripts (C-38)' };
    const r = exec(node, ['--import', 'tsx', '--test', ...tests], { cwd: src });
    writeLog(ctx.logRoot ?? ctx.evDir, 'preflight', 'guard-tests', `${r.stdout}\n${r.stderr}`);
    return cmdResult(r, tests.join(', '));
  });
  await gate.step('bot-hibaosztály emlékeztető', () => {
    const hints = botClassHints(ctx.git.addedLines(base, root));
    return hints.length
      ? { status: STATUS.WARN, note: `${hints.length} osztály: ${hints.map((h) => h.id).join(', ')} — nézd át a PR előtt`, detail: hints.map((h) => `${h.id} (${h.n}/45 bot-szál): ${h.msg} — ${h.files.slice(0, 3).join(', ')}`).join('\n') }
      : { status: STATUS.PASS, note: 'nincs gépileg felismert bot-hibaosztály' };
  });
}

async function main() {
  const args = process.argv.slice(2);
  const ctx = makeContext({ base: argValue(args, '--base') });
  const gate = createGate('preflight');
  await runPreflight({ gate, ctx, bodyFile: argValue(args, '--body-file') });
  process.exit(gate.finish());
}

if (isMain(import.meta.url)) main();

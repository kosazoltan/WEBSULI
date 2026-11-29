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

export const PREFLIGHT_STEPS = Object.freeze(['lint (gyors mód)', 'háromfázisú rend (three-phase-check)', 'PR-leírás sablon', 'repó-szintű őr-tesztek']);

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
    writeLog(ctx.evDir, 'preflight', 'guard-tests', `${r.stdout}\n${r.stderr}`);
    return cmdResult(r, tests.join(', '));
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

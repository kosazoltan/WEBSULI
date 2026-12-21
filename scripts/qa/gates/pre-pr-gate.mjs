#!/usr/bin/env node
// PR előtti kapu (docs/minosegkapuk.md; terv E7, E8, D11). A push előtti kapu minden lépése + build + CI-azonos böngészős út
// (játék / UI) + eldobható DB-teszt (DB-változás) + PR-leírás sablon + a független ellenőr ítélete az aktuális fejre.
// Zöld esetben `pre-pr-<fej>.json` ÉS `pre-push-<fej>.json` bizonyíték (a hook a `gh pr create` és a `git push` előtt olvassa).
//
// Használat: node scripts/qa/gates/pre-pr-gate.mjs --body-file <PR-leírás.md> [--base origin/main] [--slice] [--strict]
//   --body-file  a PR-leírás tervezete (ha az ághoz már van nyitott PR, annak leírása is elég)
//   --strict     a NOT RUN lépés (pl. Docker nélküli DB-teszt) is bukás

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import {
  STATUS, argValue, cmdResult, createGate, externalResult, externalReviewEnabled, isMain, makeContext, readEvidence, resolveVerdict, verdictResult, writeEvidence, writeLog, parseNumstatZ, prodLineStats,
} from './lib.mjs';
import { evidenceRecord, freshMainStep, runPrePushSteps } from './pre-push-gate.mjs';
import { feladatSzinkron } from './feladat-szinkron.mjs';
import { stemOf } from './stage-gate.mjs';
import { evidenceStep, slotStep, writeBodySection } from '../../ops/gh-cost-guard/pre-pr.mjs';
import { guardMode, MAX_OPEN_AGENT_PRS, readPkg } from '../../ops/gh-cost-guard/lib.mjs';

export const WRAPPER_CONFIG = 'playwright.gate.local.mts';

/** Mi változott: UI, mely játékok, közös játékmotor, adatbázis. */
export function classifyChanges(changed, cfg) {
  const src = changed.filter((f) => f.startsWith('source/'));
  const games = Object.entries(cfg.games ?? {}).filter(([, k]) => { const re = new RegExp(k, 'i'); return src.some((f) => re.test(f)); }).map(([id]) => id);
  return {
    games,
    allGames: src.some((f) => (cfg.sharedGamePatterns ?? []).some((p) => f.startsWith(p))),
    ui: src.some((f) => (cfg.uiPatterns ?? []).some((p) => f.startsWith(p))),
    db: src.some((f) => (cfg.dbPatterns ?? []).some((p) => f.startsWith(p))),
  };
}

/**
 * Terv docs/specs/2026-11-23-kapu-spec-valasztas-szohatar.md: a tő akkor „említett”, ha ÖNÁLLÓ azonosítóként áll a teszt szövegében —
 * előtte és utána nem betű vagy számjegy (Unicode szerint; a kötőjel és az aláhúzás elválasztó, így a `home-views-nagy.png` és az
 * `/__admin-tabs-probe` is említés — 1. vak kör L1, L2). A részszó-keresés a `sync` tőre minden `async`-ot tartalmazó tesztet kiválasztott
 * (83-ból 83), a futás kifutott az időkeretből. A tő szó szerint értendő (a különleges karakterek nem mintaként).
 */
export function mentionsStem(text, stem) {
  const literal = String(stem).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}])${literal}(?![\\p{L}\\p{N}])`, "u").test(String(text));
}

/**
 * A futtatandó böngészős csomagok. Játéknál: a mobil mérő a játék-azonosítókra szűrve (külön futás, mert a `--grep` minden
 * spec-re hat), és egy futás a játék saját spec-jeivel + meta-mérő + lejárt-kupon spec. Más UI-nál: a változott komponens
 * nevét említő spec-ek. A változott spec-fájlok mindig benne vannak.
 * @returns {{ runs: { label: string, specs: string[], grep?: string }[], warning?: string }}
 */
export function pickE2eSpecs({ classification, specFiles, readSpec, cfg, changed, full = false }) {
  const runs = [];
  const ids = classification.allGames ? Object.keys(cfg.games ?? {}) : classification.games;
  const changedSpecs = changed.filter((f) => /^source\/tests\/[^/]+\.spec\.ts$/.test(f)).map((f) => basename(f));
  const mobile = cfg.mobileQualitySpec;
  if (ids.length) {
    runs.push({ label: `mobil mérő (${classification.allGames ? 'minden játék' : ids.join(', ')})`, specs: [mobile], grep: classification.allGames ? undefined : ids.join('|') });
    const res = ids.map((id) => new RegExp(cfg.games[id], 'i'));
    const own = specFiles.filter((s) => s !== mobile && res.some((re) => re.test(s)));
    if (full) {
      const rest = [...new Set([...own, ...(cfg.alwaysGameSpecs ?? []), ...changedSpecs.filter((s) => s !== mobile)])].sort();
      runs.push({ label: 'játék-spec-ek + meta-mérő + lejárt kupon', specs: rest });
      return { runs };
    }
    // KAPU-SZUKITES (docs/specs/2026-11-26-kapu-szukites.md): a teljes kör a CI-ben fut minden PR-on. Helyben egy játéknál a játék
    // saját spec-jei; közös motornál csak a változott tövet ÉMLÍTŐ játék-spec-ek — mindkét esetben a változott spec-ek is.
    const stems = changed.filter((f) => /^source\/client\/src\/.+\.(?:tsx?|css)$/.test(f)).map(stemOf).filter((s) => s.length >= 4);
    const picked = classification.allGames
      ? specFiles.filter((s) => s !== mobile && res.some((re) => re.test(s)) && stems.some((st) => mentionsStem(readSpec(s), st)))
      : own;
    const rest = [...new Set([...picked, ...changedSpecs.filter((s) => s !== mobile)])].sort();
    if (rest.length) runs.push({ label: 'játék-spec-ek (szűkített — teljes kör a CI-ben)', specs: rest });
    return { runs };
  }
  if (classification.ui || changedSpecs.length) {
    const stems = changed.filter((f) => /^source\/client\/src\/.+\.(?:tsx?|css)$/.test(f)).map(stemOf).filter((s) => s.length >= 4);
    const hit = specFiles.filter((s) => { const text = readSpec(s); return stems.some((st) => mentionsStem(text, st)); });
    const specs = [...new Set([...hit, ...changedSpecs])].sort();
    if (specs.length) runs.push({ label: 'UI-spec-ek (a változott komponenseket említők)', specs });
    else return { runs, warning: 'UI-változás, de egyetlen spec sem említi a változott komponenseket — írj böngészős próbát, vagy indokold a PR-ban' };
  }
  return { runs };
}

/** A PR-leírás kötelező részei; a hiányzók listája. */
/**
 * W4 (SQL #399; docs/specs/2026-11-18-merge-kapu-rest.md): a független ellenőr ítélete CSAK a helyi bizonyítékból
 * (`review-<fej>.json`, local-review.mjs / record-review.mjs) — ugyanaz a szabály, mint a merge-kapu V1-é. A PR-leírás vagy -komment
 * `Független ellenőr ítélete: …` sora tájékoztató, nem bizonyíték (bárki beírhatja).
 */
export function prVerdict({ head, evidence }) {
  return resolveVerdict({ head, evidence, texts: [] });
}

export function checkPrBody(body) {
  const b = String(body ?? '');
  const missing = [];
  if (!(/elfogad/i.test(b) && /^\s*[-*] \[[ xX]\]/m.test(b))) missing.push('elfogadási lista (`- [x]` tételek az „elfogadás” alatt)');
  if (!/futtatott ellenőrzés|ellenőrzések/i.test(b)) missing.push('„Futtatott ellenőrzések” szakasz (parancs + valós eredmény)');
  if (!/nem futtatott|NOT RUN/i.test(b)) missing.push('„Nem futtatott + ok” sor (NOT RUN + ok + kockázat, vagy „nincs”)');
  // PR #570 review: a vázlat-generátor (pr-body.mjs) kitöltetlen helyei — egyetlen maradt jelölés is bukás (a commitcímből lett
  // jelölőnégyzet sem pótolja az elfogadási listát, ha mellette KITÖLTENDŐ maradt).
  const todo = (b.match(/<!-- KITÖLTENDŐ -->/g) ?? []).length;
  if (todo) missing.push(`${todo} kitöltetlen \`KITÖLTENDŐ\` jelölés a leírásban`);
  return missing;
}

// A böngészős út időkorlátja (2026-11-23, PR-C: 556 teszt / 27 spec egy workerrel a harness 60 perces korlátjába ütközött 549 zöld és
// 0 bukás mellett): a harness korlátja WEBSULI_E2E_TIMEOUT_MIN-nel nő, a kapu saját korlátja mindig e fölött marad (a harness takarít).
export const E2E_HARNESS_TIMEOUT_MIN = 150;
export const E2E_EXEC_TIMEOUT_MS = (E2E_HARNESS_TIMEOUT_MIN + 10) * 60_000;

export function wrapperConfigSource() {
  return `// A scripts/qa/gates/pre-pr-gate.mjs generálja (docs/minosegkapuk.md) — NEM commitolandó (*.local.mts a .gitignore-ban).
// CI-azonos böngészős út: szoftveres WebGL (SwiftShader), egy worker, .only tiltva; a szervert a harness buildeli és saját porton indítja.
import base from './playwright.config.ts';

const swiftshader = ['--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

export default {
  ...base,
  workers: 1,
  forbidOnly: true,
  reporter: [['list']],
  use: {
    ...base.use,
    launchOptions: { ...(base.use?.launchOptions ?? {}), args: [...(base.use?.launchOptions?.args ?? []), ...swiftshader] },
  },
};
`;
}

export function e2eArgs(run) {
  return ['--import', 'tsx', 'scripts/run-e2e-tests.ts', '--config', WRAPPER_CONFIG, '--workers=1',
    ...(run.grep ? ['--grep', run.grep] : []), ...run.specs.map((s) => `tests/${s}`)];
}

/**
 * Terv docs/specs/2026-11-23-aranyos-kapuk.md (A5): ha ugyanerre a fejre zöld push-bizonyíték van, a push-lépéseket nem ismételjük —
 * csak a `git fetch` és a friss main (C-61) ellenőrzése fut, mert a main közben mozdulhatott. Különben a push-kapu minden lépése.
 */
export async function prePushOrReuse({ gate, ctx, head, slice = false }) {
  const { git } = ctx;
  const pushed = readEvidence(ctx.evDir, `pre-push-${head}`);
  // 1. vak kör L9: csak TISZTA fán (nincs commitolatlan és nem követett fájl) hivatkozhatunk a fejre szóló bizonyítékra — különben a
  // kapu mást tesztelne, mint amire a bizonyítékot írja; ilyenkor a teljes push-kapu fut (és a tisztasági lépése megbukik).
  const clean = git.trackedDirty().length === 0 && git.untracked().length === 0;
  if (!(clean && pushed?.ok === true && pushed.head === head)) return runPrePushSteps({ gate, ctx, slice });
  gate.add('push-kapu lépései', STATUS.SKIP, `zöld push-bizonyíték ugyanerre a fejre (${String(pushed.at ?? '').slice(0, 16)}) — nem ismételjük`);
  await gate.step('git fetch', () => {
    const r = git.run(['fetch', ctx.base.split('/')[0], '--quiet']);
    return r.code === 0 ? { status: STATUS.PASS } : { status: STATUS.FAIL, note: 'a fetch nem sikerült (hálózat?)', detail: r.stderr };
  });
  await freshMainStep({ gate, ctx });
  return { changed: git.changedFiles(ctx.base, ctx.root) };
}

/** FELADAT#273: the Gemini second opinion runs only when gates.config.json switches it on (off by owner decision 2026-12-02). */
export async function externalSecondOpinion({ gate, ctx, head }) {
  if (!externalReviewEnabled(ctx.cfg)) return;
  await gate.step('külső (Gemini) ellenőr — második vélemény', () => externalResult(readEvidence(ctx.evDir, `external-${head}`), head));
}

async function main() {
  const args = process.argv.slice(2);
  const strict = args.includes('--strict');
  const ctx = makeContext({ base: argValue(args, '--base') });
  const { exec, git, root, src, cfg, node } = ctx;
  const gate = createGate('pre-pr-gate', { strict });
  const head = git.head();
  const bodyFile = argValue(args, '--body-file');

  // 1) Olcsó, gyors lépések előre: PR-leírás és ítélet (a drága futás előtt derüljön ki, ha hiányzik).
  let prBody = null;
  let prTexts = [];
  const gh = exec('gh', ['--version'], { cwd: root, timeoutMs: 15_000 }).code === 0;
  if (gh) {
    const l = exec('gh', ['pr', 'list', '--head', git.branch(), '--state', 'open', '--json', 'number', '--limit', '1'], { cwd: root, timeoutMs: 30_000 });
    const n = l.code === 0 ? JSON.parse(l.stdout || '[]')[0]?.number : undefined;
    if (n) {
      const v = exec('gh', ['pr', 'view', String(n), '--json', 'body,comments'], { cwd: root, timeoutMs: 30_000 });
      if (v.code === 0) { const j = JSON.parse(v.stdout); prBody = j.body ?? ''; prTexts = [prBody, ...(j.comments ?? []).map((c) => c.body)]; }
    }
  }

  await gate.step('PR-leírás sablon', () => {
    let body = prBody;
    let from = 'a nyitott PR leírása';
    if (bodyFile) {
      if (!existsSync(bodyFile)) return { status: STATUS.FAIL, note: `a --body-file nem létezik: ${bodyFile}` };
      body = readFileSync(bodyFile, 'utf8');
      from = basename(bodyFile);
      prTexts = [body, ...prTexts.slice(1)];
    }
    if (body == null) return { status: STATUS.FAIL, note: 'nincs PR-leírás — add meg a tervezetet: --body-file <út> (elfogadási lista, futtatott ellenőrzések, nem futtatott + ok)' };
    const missing = checkPrBody(body);
    return missing.length ? { status: STATUS.FAIL, note: `hiányzik (${from}): ${missing.join('; ')}` } : { status: STATUS.PASS, note: from };
  });

  // GH-COST-GUARD G3.6 (docs/specs/2026-12-02-gh-cost-guard-g3g4.md): ≤ MAX_OPEN_AGENT_PRS (6, owner 2026-12-06) open agent PRs for a NEW PR — checked before the expensive
  // steps; over the limit the gate stops here (PR-NYITAS-VAR) and the chain waits (`pre-pr.mjs --open --wait`).
  const slot = await gate.step(`GH-COST-GUARD G3.6 nyitott ügynök-PR (≤${MAX_OPEN_AGENT_PRS})`, () => (gh
    ? slotStep({ exec, root, branch: git.branch() })
    : { status: STATUS.FAIL, note: 'nincs gh — a nyitott ügynök-PR-ok száma nem ellenőrizhető (fail-closed)' }));
  if (slot.status === STATUS.FAIL) {
    gate.log('GH-COST-GUARD PR-NYITAS-VAR — a drága lépések nem futnak; a lánc várjon, a központi merge fogyasztja a nyitott ügynök-PR-okat');
    process.exit(gate.finish());
  }

  // Függőség-biztonsági útmutató 5 (docs/security/README.md): javítható HIGH/CRITICAL sebezhetőség a lockban -> nincs PR.
  // Olcsó (~10 s), ezért a drága lépések előtt fut; kilépés 2 = a trivy hiányzik (környezeti hiba, szintén FAIL).
  await gate.step('trivy: javítható HIGH/CRITICAL sebezhetőség', () => {
    const r = exec(node, [join(root, 'scripts/security/trivy-gate.mjs')], { cwd: root, timeoutMs: 10 * 60_000 });
    writeLog(ctx.evDir, 'pre-pr-gate', 'trivy', `${r.stdout}\n${r.stderr}`);
    if (r.code === 2) return { status: STATUS.FAIL, note: 'környezeti hiba: a trivy nem futtatható (winget install AquaSecurity.Trivy)', detail: r.stderr };
    return cmdResult(r, (r.stdout.match(/^trivy: .*$/m) || [''])[0]);
  });

  // Terv docs/specs/2026-11-23-aranyos-kapuk.md (A1, A2): kis javításnál (≤ 30 éles sor) az ítélet nem kötelező.
  const numstat = git.run(['diff', '--numstat', '-z', '--no-renames', `${ctx.base}...HEAD`]);
  const small = numstat.code === 0 ? prodLineStats(parseNumstatZ(numstat.stdout), cfg.smallFix) : null;
  await gate.step('független ellenőr ítélete a fejre', () => verdictResult(
    prVerdict({ head, evidence: readEvidence(ctx.evDir, `review-${head}`) }), head, small));

  await externalSecondOpinion({ gate, ctx, head });

  // 2) A push előtti kapu lépései — A5: ha ugyanerre a fejre zöld push-bizonyíték van, nem ismételjük (csak fetch + C-61).
  const { changed } = await prePushOrReuse({ gate, ctx, head, slice: args.includes('--slice') });

  const cls = classifyChanges(changed, cfg);
  const dockerOk = () => exec('docker', ['version', '--format', '{{.Server.Version}}'], { cwd: root, timeoutMs: 30_000 }).code === 0;
  const specFiles = readdirSync(join(src, 'tests')).filter((f) => f.endsWith('.spec.ts')).sort();
  const { runs, warning } = pickE2eSpecs({ classification: cls, specFiles, readSpec: (s) => { /* olvashatatlan spec → '' → legfeljebb kevesebb UI-spec + WARN (ártalmatlan) */ try { return readFileSync(join(src, 'tests', s), 'utf8'); } catch { return ''; } }, cfg, changed,
    // KAPU-SZUKITES: GATE_E2E_FULL=1 vagy gates.config.json `e2eFull: true` → a régi, teljes helyi kiválasztás.
    full: process.env.GATE_E2E_FULL === '1' || cfg.e2eFull === true });

  // A6: a böngészős út maga buildel (playwright webServer) — külön build csak akkor, ha nincs böngészős futás és kód változott.
  await gate.step('npm run build', () => {
    if (runs.length) return { status: STATUS.SKIP, note: 'a böngészős út buildel' };
    if (!changed.some((f) => /^source\/(client|server|shared)\//.test(f))) return { status: STATUS.SKIP, note: 'nincs kliens- / szerver- / közös kód változás' };
    const r = exec('npm', ['run', 'build'], { cwd: src, timeoutMs: 20 * 60_000 });
    writeLog(ctx.evDir, 'pre-pr-gate', 'build', `${r.stdout}\n${r.stderr}`);
    return cmdResult(r);
  });

  if (warning) gate.add('böngészős út (UI)', STATUS.WARN, warning);
  if (!runs.length && !warning) gate.add('böngészős út (CI-azonos)', STATUS.SKIP, 'nincs játék- / UI-változás');
  if (runs.length) {
    writeFileSync(join(src, WRAPPER_CONFIG), wrapperConfigSource());
    const docker = dockerOk();
    for (const run of runs) {
      await gate.step(`böngészős út: ${run.label}`, () => {
        if (!docker) return { status: STATUS.FAIL, note: `NOT RUN → bukás: nincs Docker (az eldobható Postgres kell). Parancs: (cd source && node ${e2eArgs(run).join(' ')})` };
        gate.log(`[pre-pr-gate] futtatás: (cd source && node ${e2eArgs(run).join(' ')})`);
        const r = exec(node, e2eArgs(run), { cwd: src, timeoutMs: E2E_EXEC_TIMEOUT_MS, env: { ...process.env, WEBSULI_E2E_TIMEOUT_MIN: String(E2E_HARNESS_TIMEOUT_MIN) } });
        writeLog(ctx.evDir, 'pre-pr-gate', `e2e-${run.label}`, `${r.stdout}\n${r.stderr}`);
        return cmdResult(r, `${run.specs.length} spec, szoftveres WebGL, buildelt szerver, workers=1`);
      });
    }
  }

  await gate.step('DB-integrációs teszt (test:learning-db)', () => {
    if (!cls.db) return { status: STATUS.SKIP, note: 'nincs tároló / séma / migráció változás (a CI mindig futtatja)' };
    if (!dockerOk()) return { status: STATUS.NOT_RUN, note: 'nincs Docker — az eldobható Postgres nem indítható; kockázat: a DB-út csak a CI-ban fut' };
    const r = exec('npm', ['run', 'test:learning-db'], { cwd: src, timeoutMs: 30 * 60_000 });
    writeLog(ctx.evDir, 'pre-pr-gate', 'learning-db', `${r.stdout}\n${r.stderr}`);
    return cmdResult(r);
  });

  // GH-COST-GUARD G3.1: the E1 evidence of the worktree is bound to HEAD (strict once `gate:evidence` exists; until then WARN).
  const guard = guardMode({ pkg: readPkg(root) });
  await gate.step(`GH-COST-GUARD G3.1 evidence == HEAD (${guard === 'strict' ? 'szigorú' : 'átmenet'})`, () => evidenceStep({ root, head, mode: guard }));

  const code = gate.finish();
  // GH-COST-GUARD G3.4: a green gate writes the „## Helyi kapu eredmény” section + the agent-PR footer into the body file.
  if (code === 0 && bodyFile) {
    writeBodySection({ bodyFile, root, head, mode: guard, gateResults: gate.results, pushRecord: readEvidence(ctx.evDir, `pre-push-${head}`) });
    gate.log(`[pre-pr-gate] PR-leírás: „## Helyi kapu eredmény” szakasz + ügynök-PR lábléc beírva (${basename(bodyFile)})`);
  }
  const rec = evidenceRecord('pre-pr', head, gate);
  writeEvidence(ctx.evDir, `pre-pr-${head}`, rec);
  // A pre-push bizonyítékot csak zöld esetben írjuk felül (egy korábbi zöld push-kaput egy bukott PR-kapu ne töröljön).
  if (code === 0) writeEvidence(ctx.evDir, `pre-push-${head}`, { ...rec, kind: 'pre-push', via: 'pre-pr-gate' });
  gate.log(`[pre-pr-gate] bizonyíték: pre-pr-${head.slice(0, 12)}${code === 0 ? ` + pre-push-${head.slice(0, 12)}` : ''} (ok=${code === 0})`);
  // K-FELADATDB: a feladat-nyilvántartás szinkronja — nem blokkoló, a kapu eredményét nem érinti.
  gate.log(`[pre-pr-gate] feladat-nyilvántartás: ${feladatSzinkron({ exec, root }).note}`);
  process.exit(code);
}

if (isMain(import.meta.url)) main();

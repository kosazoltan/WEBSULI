// GH-COST-GUARD v2 G2.8 / R7 counters — docs/specs/2026-12-02-gh-cost-guard-g3g4.md.
// Log: <GH_COST_GUARD_DIR|D:/tmp/gh-push-szamlalo>/<YYYY-MM-DD>.log, line `<iso>\t<kind>\t<repo>\t<agent>\t<detail>`.
//   node push-szamlalo.mjs check  [--kind push|dispatch] [--agent A] [--repo R]   exit 0 = room left, 76 push / 77 dispatch = BLOCK
//   node push-szamlalo.mjs record [--kind push|dispatch] [--agent A] [--repo R] [--detail D]   (refuses over the limit, same codes)
//   node push-szamlalo.mjs count  [--kind …] [--agent A] [--repo R]
//   node push-szamlalo.mjs ci-hiba record --pr N --sig "<failing checks>"   exit 78 + HALT file + TRAP candidate at the 3rd same in a row
//   node push-szamlalo.mjs ci-hiba ok --pr N                                  success: history + HALT cleared
//   node push-szamlalo.mjs ci-hiba status --pr N                              exit 78 when halted
// push = max MAX_PUSHES_PER_DAY (30, owner 2026-12-04 #328)/day/repo/agent (agent: --agent | GH_COST_GUARD_AGENT | `websuli` for the WEBSULI repo — one budget for the whole
// WEBSULI system, owner decision 2026-12-02 | current branch elsewhere); dispatch (workflow run / rerun) = max 5/day/repo.
// Owner decision 2026-12-02 („10 push felett írásos engedéllyel futtathatja csak”, budget since raised): over the daily budget only
// with a written owner permit:
// <GH_COST_GUARD_PERMIT_DIR|D:/tmp/gh-push-engedely>/<YYYY-MM-DD>.txt, lines `engedély: +N push, tulajdonos űrlap <time>` → limit
// MAX_PUSHES_PER_DAY + ΣN. Only the main session writes that file, after the owner's form answer. Blocked → `PUSH-ENGEDELY-KELL` line, exit 76.
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { argValue, isMain, makeGit, realExec } from '../../qa/gates/lib.mjs';
import { appendLine, ciFailDecision, counterDir, countEntries, EXIT, haltFile, isHalted, limitFor, localDay, readText } from './lib.mjs';

const DEFAULT_REPO = 'kosazoltan/WEBSULI';
export const SHARED_AGENT = 'websuli';

export function permitDirOf(env = process.env) { return env.GH_COST_GUARD_PERMIT_DIR || 'D:/tmp/gh-push-engedely'; }

/** Sum of the owner's written push permits for the day (`engedély: +N push, …` lines); anything else is ignored. */
export function readPermit({ permitDir = permitDirOf(), day = localDay() }) {
  let n = 0;
  for (const l of readText(join(permitDir, `${day}.txt`)).split(/\r?\n/)) {
    const m = /^\s*enged[ée]ly:\s*\+(\d+)\s*push\b/i.exec(l);
    if (m) n += Number(m[1]);
  }
  return n;
}

/** Push agent identity: explicit env, else the shared WEBSULI budget, else the current branch (other repos). */
export function defaultAgent({ repo, env = process.env, branch }) {
  if (env.GH_COST_GUARD_AGENT) return env.GH_COST_GUARD_AGENT;
  if (repo === DEFAULT_REPO) return SHARED_AGENT;
  try { return branch() || 'ismeretlen'; } catch { return 'ismeretlen'; }
}

export function pushLimitMessage({ count, limit, who, day = localDay(), permitDir = permitDirOf() }) {
  return `PUSH-ENGEDELY-KELL: ${count}/${limit} ma (${who}) — BLOCK; a napi keret (${limit}) felett csak írásos tulajdonosi engedéllyel: a fő session `
    + `űrlapon kérdez, majd sort ír: ${join(permitDir, `${day}.txt`).replace(/\\/g, '/')} ← "engedély: +N push, tulajdonos űrlap <időpont>"; `
    + 'addig kötegeld a commitokat helyben';
}

export function counterCheck({ dir, kind, repo, agent, day = localDay(), permitDir = permitDirOf() }) {
  const text = readText(join(dir, `${day}.log`));
  const count = countEntries(text, { kind, repo, agent: kind === 'dispatch' ? null : agent });
  const permit = kind === 'push' ? readPermit({ permitDir, day }) : 0;
  const limit = limitFor(kind) + permit;
  return { count, limit, permit, ok: count < limit, code: count < limit ? 0 : (kind === 'dispatch' ? EXIT.DISPATCH_LIMIT : EXIT.PUSH_LIMIT) };
}

export function counterRecord({ dir, kind, repo, agent, detail = '', day = localDay(), at = new Date(), permitDir = permitDirOf() }) {
  const c = counterCheck({ dir, kind, repo, agent, day, permitDir });
  if (!c.ok) return c;
  appendLine(join(dir, `${day}.log`), [at.toISOString(), kind, repo, agent, String(detail).replace(/[\t\n]/g, ' ')].join('\t'));
  return { ...c, count: c.count + 1 };
}

export function ciFailRecord({ dir, n, sig, at = new Date() }) {
  const hist = join(dir, 'ci-hiba', `pr-${n}.log`);
  const history = readText(hist).split('\n').filter(Boolean).map((l) => l.split('\t')[1]);
  const clean = String(sig).replace(/[\t\n]/g, ' ').trim();
  appendLine(hist, `${at.toISOString()}\t${clean}`);
  const d = ciFailDecision(history, clean);
  if (d.halt) {
    mkdirSync(join(dir, 'halt'), { recursive: true });
    writeFileSync(haltFile(dir, n), `${JSON.stringify({ pr: Number(n), sig: clean, run: d.run, at: at.toISOString() })}\n`);
    appendLine(join(dir, 'TRAP-jelolt.md'), `- ${at.toISOString().slice(0, 10)} – #${n}: ugyanaz a CI-hiba ${d.run}× egymás után (${clean}) – HALT; `
      + 'javítás: előbb a helyi kapu hiányát pótold (R2.7), a CI-t ne használd fejlesztési körnek (R2.6)');
  }
  return { ...d, code: d.halt ? EXIT.CI_HALT : 0 };
}

export function ciFailOk({ dir, n }) {
  rmSync(join(dir, 'ci-hiba', `pr-${n}.log`), { force: true });
  rmSync(haltFile(dir, n), { force: true });
}

function main() {
  const args = process.argv.slice(2);
  const dir = counterDir();
  const say = (s) => process.stdout.write(`${s}\n`);
  if (args[0] === 'ci-hiba') {
    const n = argValue(args, '--pr');
    if (!/^\d+$/.test(String(n))) { console.error('ci-hiba: --pr <N> kell'); process.exit(2); }
    if (args[1] === 'record') {
      const r = ciFailRecord({ dir, n, sig: argValue(args, '--sig', '?') });
      say(r.halt ? `CI-HALT #${n}: ugyanaz a CI-hiba ${r.run}× egymás után — megállás, jelentés, TRAP-jelölt: ${join(dir, 'TRAP-jelolt.md')}` : `ci-hiba #${n}: ${r.run}. azonos egymás után`);
      process.exit(r.code);
    }
    if (args[1] === 'ok') { ciFailOk({ dir, n }); say(`ci-hiba #${n}: törölve`); process.exit(0); }
    const h = isHalted(dir, n);
    say(h ? `CI-HALT #${n}` : `#${n}: nincs HALT`);
    process.exit(h ? EXIT.CI_HALT : 0);
  }
  const kind = argValue(args, '--kind', 'push');
  if (!['push', 'dispatch'].includes(kind)) { console.error('--kind push|dispatch'); process.exit(2); }
  const repo = argValue(args, '--repo', DEFAULT_REPO);
  const agent = argValue(args, '--agent') || defaultAgent({ repo, branch: () => makeGit(realExec, process.cwd()).branch() });
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const r = args[0] === 'record' ? counterRecord({ dir, kind, repo, agent, detail: argValue(args, '--detail', '') }) : counterCheck({ dir, kind, repo, agent });
  const who = kind === 'dispatch' ? repo : `${repo} / ${agent}`;
  if (args[0] === 'count') { say(String(r.count)); process.exit(0); }
  say(r.ok ? `${kind} ${r.count}/${r.limit} ma (${who})`
    : kind === 'push' ? pushLimitMessage({ count: r.count, limit: r.limit, who })
      : `DISPATCH-KERET-TELE: ${r.count}/${r.limit} ma (${who}) — BLOCK; ne indíts több workflow-futást ma`);
  process.exit(r.code);
}

if (isMain(import.meta.url)) main();

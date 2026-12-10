// GH-COST-GUARD v2 G3 (pre-PR) — docs/specs/2026-12-02-gh-cost-guard-g3g4.md.
// Library (the `gate:pr` steps) + CLI:
//   node scripts/ops/gh-cost-guard/pre-pr.mjs --check                       G3.6 + G3.1 in the current worktree (read-only)
//   node scripts/ops/gh-cost-guard/pre-pr.mjs --open --head <ág> --title <t> --body-file <f> [--base main] [--wait]
//        [--wait-max-min 360] [--poll-s 300] [--dry-run]
//     G3.6 slot (with --wait: polls, then exit 75 PR-NYITAS-VAR) → G3.1 evidence (strict: exit 21) → G3.4 section in the body
//     file → `gh pr create --draft --label agent` → G3.1–G3.4 re-verified on the opened PR → `gh pr ready` (G3.5).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { argValue, createGate, isMain, makeGit, realExec, STATUS } from '../../qa/gates/lib.mjs';
import {
  AGENT_LABEL, AGENT_MARKER, checkEvidence, decideOpenSlot, EXIT, guardMode, MAX_OPEN_AGENT_PRS, maxOpenAgentPrs, readPkg, renderGateSection,
  rowsFromGate, SECTION_TITLE, sectionFromEvidence, upsertGateSection,
} from './lib.mjs';

const msg = (e) => String(e?.message ?? e).split('\n')[0];

export function readEvidenceFile(root) {
  const p = join(root, '.gate', 'evidence.json');
  if (!existsSync(p)) return null;
  try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; }
}

export function listOpenPrs(exec, root) {
  const r = exec('gh', ['pr', 'list', '--state', 'open', '--limit', '300', '--json', 'number,headRefName,labels,body'], { cwd: root, timeoutMs: 60_000 });
  if (r.code !== 0) throw new Error(`gh pr list: ${(r.stderr || '').trim().split('\n')[0]}`);
  return JSON.parse(r.stdout || '[]');
}

/** G3.6 step result. Fail-closed when gh is unavailable. */
export function slotStep({ exec, root, branch, max = MAX_OPEN_AGENT_PRS }) {
  try {
    const d = decideOpenSlot({ openPrs: listOpenPrs(exec, root), branch, max });
    if (d.action === 'existing') return { status: STATUS.SKIP, note: 'az ágra már van nyitott PR — nem új nyitás', decision: d };
    if (d.action === 'wait') {
      return { status: STATUS.FAIL, decision: d,
        note: `PR-NYITAS-VAR: ${d.count} nyitott ügynök-PR (${d.numbers.map((x) => `#${x}`).join(', ')}) ≥ ${max} — a lánc várjon (pre-pr.mjs --open --wait), a központi merge fogyasztja` };
    }
    return { status: STATUS.PASS, note: `${d.count}/${max} nyitott ügynök-PR`, decision: d };
  } catch (e) {
    return { status: STATUS.FAIL, note: `G3.6 nem ellenőrizhető (fail-closed): ${msg(e)}` };
  }
}

/** G3.1 step result: strict → FAIL on any evidence problem, transition → WARN. */
export function evidenceStep({ root, head, mode, now = Date.now(), ev = readEvidenceFile(root) }) {
  const c = checkEvidence(ev, { headSha: head, now });
  if (c.ok) return { status: STATUS.PASS, note: `.gate/evidence.json: ${c.reason}` };
  return mode === 'strict'
    ? { status: STATUS.FAIL, note: `.gate/evidence.json: ${c.reason}` }
    : { status: STATUS.WARN, note: `ÁTMENET (nincs gate:evidence szkript a package.json-ban): ${c.reason}` };
}

/** G3.4: writes the section (+ agent marker) into the body file. Rows: valid E1 → evidence; otherwise the gate's own results. */
export function writeBodySection({ bodyFile, root, head, mode, gateResults = [], pushRecord = null, now = Date.now(), ev = readEvidenceFile(root) }) {
  const valid = checkEvidence(ev, { headSha: head, now }).ok;
  let section;
  if (valid) {
    section = sectionFromEvidence(ev);
  } else {
    const push = (pushRecord?.steps ?? []).map((s) => ({ name: `push: ${s.name}`, status: s.status }));
    const g = rowsFromGate([...push, ...gateResults]);
    section = renderGateSection({ headSha: head, mode, source: `gate:push${pushRecord ? ` (${pushRecord.at ?? '—'})` : ' (nincs rekord)'} + gate:pr lépései`, ...g, at: new Date(now).toISOString() });
  }
  writeFileSync(bodyFile, upsertGateSection(readFileSync(bodyFile, 'utf8'), section));
  return section;
}

export function bodyComplete(body, head) {
  return body.split(/\r?\n/).some((l) => l.trim() === SECTION_TITLE) && new RegExp(`head_sha: \`?${head}\\b`).test(body) && body.includes(AGENT_MARKER);
}

/**
 * Review #843 (Codex P2): an earlier attempt may have created the draft PR and then failed on `gh pr view` / `gh pr ready`.
 * A draft agent PR on this branch is completed (G3.5: head + body verified → ready); a ready PR is left alone.
 */
export function finishExisting({ exec, root, head, branch, dryRun = false, log = console.log }) {
  const v = exec('gh', ['pr', 'view', branch, '--json', 'number,headRefOid,body,isDraft,labels'], { cwd: root, timeoutMs: 60_000 });
  if (v.code !== 0) { log(`[gh-cost-guard] meglévő PR nem olvasható: ${(v.stderr || '').trim().split('\n')[0]}`); return 1; }
  const pr = JSON.parse(v.stdout || 'null');
  if (!pr?.isDraft) { log(`[gh-cost-guard] meglévő PR${pr ? ` #${pr.number}` : ''} — nyitás nincs (a leírást a lánc frissíti)`); return 0; }
  if (pr.headRefOid !== head || !bodyComplete(pr.body ?? '', head)) {
    log(`[gh-cost-guard] G3.5: a meglévő draft #${pr.number} draft marad — fej / leírás nem egyezik`);
    return 1;
  }
  if (dryRun) { log(`[gh-cost-guard] DRY: gh pr ready ${pr.number}`); return 0; }
  const r = exec('gh', ['pr', 'ready', String(pr.number)], { cwd: root, timeoutMs: 60_000 });
  log(`PR #${pr.number} ${r.code === 0 ? 'ready_for_review (félbeszakadt nyitás befejezve)' : 'DRAFT (gh pr ready bukott)'}`);
  return r.code === 0 ? 0 : 1;
}

const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * PRE-PR-READY-SORREND (docs/specs/2026-12-10-pre-pr-ready-sorrend.md): measured #872 — `gh pr ready` seconds after the draft
 * open let GitHub create the draft run AFTER the ready run; `cancel-in-progress` then cancelled the real run and the draft run's
 * jobs were skipped (`draft != true`). Waits (≤ tries × stepMs) until the head's ci.yml run exists. → 'megvan' | 'nincs' | 'ismeretlen'.
 */
export function waitDraftCiRun({ exec, root, head, sleep = sleepSync, tries = 12, stepMs = 10_000 }) {
  for (let i = 0; i < tries; i++) {
    const r = exec('gh', ['run', 'list', '--commit', head, '--workflow', 'ci.yml', '--json', 'databaseId'], { cwd: root, timeoutMs: 60_000 });
    let n;
    try { n = JSON.parse(r.stdout).length; } catch { return 'ismeretlen'; }
    if (r.code !== 0 || !Number.isInteger(n)) return 'ismeretlen';
    if (n > 0) return 'megvan';
    if (i < tries - 1) sleep(stepMs);
  }
  return 'nincs';
}

export function openPr({ exec = realExec, root, head, branch, base = 'main', title, bodyFile, wait = false, waitMaxMin = 360,
  pollS = 300, dryRun = false, log = console.log, sleep = sleepSync, now = Date.now, env = process.env }) {
  const mode = guardMode({ pkg: readPkg(root), env });
  log(`[gh-cost-guard] mód: ${mode} | ág: ${branch} | HEAD ${head.slice(0, 12)}`);
  const deadline = now() + waitMaxMin * 60_000;
  let slot;
  for (;;) {
    slot = slotStep({ exec, root, branch, max: maxOpenAgentPrs(env) });
    log(`[gh-cost-guard] G3.6 ${slot.status} — ${slot.note}`);
    if (slot.status !== STATUS.FAIL) break;
    if (!slot.decision || !wait || now() + pollS * 1000 > deadline) {
      log(`GH-COST-GUARD PR-NYITAS-VAR (${slot.decision ? 'slot' : 'hiba'}) — exit ${EXIT.PR_WAIT}`);
      return EXIT.PR_WAIT;
    }
    sleep(pollS * 1000);
  }
  if (slot.decision?.action === 'existing') return finishExisting({ exec, root, head, branch, dryRun, log });
  const ev = evidenceStep({ root, head, mode });
  log(`[gh-cost-guard] G3.1 ${ev.status} — ${ev.note}`);
  if (ev.status === STATUS.FAIL) return 21;
  if (!bodyComplete(readFileSync(bodyFile, 'utf8'), head)) writeBodySection({ bodyFile, root, head, mode });
  const create = ['pr', 'create', '--draft', '--head', branch, '--base', base, '--title', title, '--body-file', bodyFile, '--label', AGENT_LABEL];
  if (dryRun) { log(`[gh-cost-guard] DRY: gh ${create.join(' ')} ; gh pr ready <N>`); return 0; }
  exec('gh', ['label', 'create', AGENT_LABEL, '--color', '5319e7', '--description', `GH-COST-GUARD: a lánc nyitotta (max ${maxOpenAgentPrs(env)} nyitott)`, '--force'], { cwd: root, timeoutMs: 60_000 });
  const c = exec('gh', create, { cwd: root, timeoutMs: 120_000 });
  if (c.code !== 0) { log(`[gh-cost-guard] gh pr create bukott: ${(c.stderr || '').trim().split('\n')[0]}`); return 1; }
  const v = exec('gh', ['pr', 'view', branch, '--json', 'number,headRefOid,body,isDraft'], { cwd: root, timeoutMs: 60_000 });
  const pr = v.code === 0 ? JSON.parse(v.stdout) : null;
  if (!pr || pr.headRefOid !== head || !bodyComplete(pr.body ?? '', head)) {
    log(`[gh-cost-guard] G3.5: a PR draft marad — fej / leírás nem egyezik (${pr ? `#${pr.number}` : 'nincs PR'})`);
    return 1;
  }
  log(`[gh-cost-guard] draft CI-futás: ${waitDraftCiRun({ exec, root, head, sleep })}`);
  const r = exec('gh', ['pr', 'ready', String(pr.number)], { cwd: root, timeoutMs: 60_000 });
  log(`PR #${pr.number} ${r.code === 0 ? 'ready_for_review' : 'DRAFT (gh pr ready bukott)'}`);
  return r.code === 0 ? 0 : 1;
}

function main() {
  const args = process.argv.slice(2);
  const git = makeGit(realExec, process.cwd());
  const root = git.top();
  const head = git.head();
  const branch = argValue(args, '--head') ?? git.branch();
  if (args.includes('--open')) {
    const title = argValue(args, '--title');
    const bodyFile = argValue(args, '--body-file');
    if (!title || !bodyFile || !existsSync(bodyFile)) { console.error('Használat: pre-pr.mjs --open --head <ág> --title <cím> --body-file <létező fájl>'); process.exit(2); }
    process.exit(openPr({ root, head, branch, base: argValue(args, '--base', 'main'), title, bodyFile, wait: args.includes('--wait'),
      waitMaxMin: Number(argValue(args, '--wait-max-min', '360')), pollS: Number(argValue(args, '--poll-s', '300')), dryRun: args.includes('--dry-run') }));
  }
  const mode = guardMode({ pkg: readPkg(root) });
  const gate = createGate('gh-cost-guard pre-pr');
  const s = slotStep({ exec: realExec, root, branch });
  gate.add(`G3.6 nyitott ügynök-PR (≤${MAX_OPEN_AGENT_PRS})`, s.status, s.note);
  const e = evidenceStep({ root, head, mode });
  gate.add(`G3.1 evidence == HEAD (${mode})`, e.status, e.note);
  process.exit(gate.finish());
}

if (isMain(import.meta.url)) main();

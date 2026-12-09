#!/usr/bin/env node
// GH-COST-GUARD R5.17 / R0.6 (docs/specs/2026-12-02-gh-cost-guard-ci.md): the required "Playwright E2E" and "Unit Tests" checks
// are NOT test runs. They verify that the PR body carries the local gate result ("## Helyi kapu eredmény") bound to the PR head
// SHA with result PASS (strict E1 mode), plus — per check — a full green local E2E count (`--check e2e`) or PASS `unit` and
// `integration` rows (`--check unit`).
// E2E and unit tests run only locally (R2.2, R2.3; owner decision 2026-12-02). Non-PR events (push to main) pass.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const SECTION_TITLE = '## Helyi kapu eredmény';

/** The text of the "## Helyi kapu eredmény" section (until the next level-1/2 heading), or null. */
export function extractSection(body) {
  const lines = String(body ?? '').replace(/\r\n?/g, '\n').split('\n');
  const start = lines.findIndex((l) => l.trim().normalize('NFC') === SECTION_TITLE.normalize('NFC'));
  if (start < 0) return null;
  const out = [];
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,2}\s/.test(line)) break;
    out.push(line);
  }
  return out.join('\n');
}

const strip = (s) => s.replace(/[`*]/g, '');

export const CHECKS = ['e2e', 'unit'];

/**
 * @param {{ event: string, body: string, headSha: string, check?: 'e2e' | 'unit' }} input
 * @returns {{ ok: boolean, reasons: string[], summary: string }}
 */
export function verifyEvidence({ event, body, headSha, check = 'e2e' }) {
  if (!CHECKS.includes(check)) return { ok: false, reasons: [`ismeretlen --check: ${check}`], summary: 'FAIL' };
  if (event !== 'pull_request') return { ok: true, reasons: [], summary: `nem PR-esemény (${event || 'ismeretlen'}) — nincs mit ellenőrizni` };
  const reasons = [];
  const head = String(headSha ?? '').trim().toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(head)) reasons.push(`érvénytelen PR fej-SHA: "${headSha}"`);
  const section = extractSection(body);
  if (section === null) {
    return { ok: false, reasons: [`a PR-leírásban nincs "${SECTION_TITLE}" szakasz (G3.4)`], summary: 'FAIL' };
  }
  const text = strip(section);
  const shas = [...new Set([...text.matchAll(/head_sha\s*[:=]\s*([0-9a-fA-F]{40})\b/g)].map((m) => m[1].toLowerCase()))];
  if (shas.length === 0) reasons.push('nincs head_sha: <40 hex> sor');
  else if (shas.length > 1) reasons.push(`több eltérő head_sha: ${shas.join(', ')}`);
  else if (head && shas[0] !== head) reasons.push(`head_sha ${shas[0]} ≠ PR fej ${head} (a helyi kapu egy korábbi commiton futott)`);
  // Review #844 (Codex P1): the numbers must come from the full local gate (gate:full → E1 evidence, G2), not from the
  // narrowed transition-mode gate run — a section that declares the transition mode (`mód: ÁTMENET`) fails.
  if (/\bmód\s*:\s*ÁTMENET/i.test(text)) reasons.push('átmeneti mód (nincs E1 evidence / gate:full) — a szigorú, teljes helyi kapu eredménye kell');
  const results = [...text.matchAll(/\bresult\s*[:=]\s*([A-Za-z]+)/g)].map((m) => m[1].toUpperCase());
  if (results.length === 0) reasons.push('nincs result: PASS sor');
  else if (results.some((r) => r !== 'PASS')) reasons.push(`result ≠ PASS (${results.join(', ')})`);
  // FULL-FAILFAST: a check row marked NOT RUN (gate:full fail-fast) is missing evidence — never accepted (fail-closed).
  for (const r of text.matchAll(/^\s*(?:[-*]\s*([\w.-]+)\s*:|\|\s*([\w.-]+)\s*\|)\s*NOT RUN\b/gm)) {
    reasons.push(`${r[1] ?? r[2]}: NOT RUN — hiányzó bizonyíték (nem futott le: gate:full fail-fast vagy kihagyott láb; teljes zöld futás kell)`);
  }
  let detail = '';
  if (check === 'e2e') {
    const e2e = /\be2e\b[^\n\d]*?(\d+)\s*\/\s*(\d+)/i.exec(text);
    if (!e2e) reasons.push('nincs e2e: <passed>/<total> sor');
    else {
      const [passed, total] = [Number(e2e[1]), Number(e2e[2])];
      if (total === 0) reasons.push('e2e total = 0 (nem futott helyi E2E)');
      else if (passed !== total) reasons.push(`e2e ${passed}/${total} — nem minden teszt ment át`);
      detail = `e2e ${passed}/${total}`;
    }
    const flaky = /\bflaky\s*[:=]?\s*(\d+)/i.exec(text);
    if (flaky && Number(flaky[1]) !== 0) reasons.push(`flaky = ${flaky[1]} (E1.1: 0 kell)`);
  } else {
    // `unit` row of the local evidence: table row (`| unit | PASS | … |`), list item (`- unit: PASS`) or inline (`unit PASS 9m`).
    // Review #844 (Codex P1): the DB-integration suite (E1 check `integration`, test:learning-db) left the CI too, so its local
    // PASS is required here as well — a NOT RUN (e.g. no Docker) blocks.
    for (const name of ['unit', 'integration']) {
      const states = [...text.matchAll(new RegExp(`\\b${name}\\b[^\\S\\n]*[|:]?[^\\S\\n]*(PASS|FAIL|SKIP|WARN|NOT RUN|N\\/A|n\\/a)\\b`, 'g'))].map((m) => m[1].toUpperCase());
      if (states.length === 0) reasons.push(`nincs ${name}-sor (${name}: PASS) a helyi kapu eredményében`);
      else if (states.some((st) => st !== 'PASS')) reasons.push(`${name} ≠ PASS (${states.join(', ')})`);
    }
    detail = 'unit + integration PASS';
  }
  const ok = reasons.length === 0;
  return { ok, reasons, summary: ok ? `PASS: head_sha ${head.slice(0, 12)}, ${detail}` : 'FAIL' };
}

function arg(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

export function main(argv = process.argv.slice(2), log = console.log) {
  const event = arg(argv, '--event') ?? '';
  const bodyFile = arg(argv, '--body-file');
  const body = bodyFile ? readFileSync(bodyFile, 'utf8') : '';
  const check = arg(argv, '--check') ?? 'e2e';
  const r = verifyEvidence({ event, body, headSha: arg(argv, '--head') ?? '', check });
  log(`[verify-evidence ${check}] ${r.summary}`);
  for (const reason of r.reasons) log(`::error::verify-evidence: ${reason}`);
  if (!r.ok) {
    log(`A PR-leírásba a helyi kapu eredménye kell (GH-COST-GUARD G3.4 / R5.17), pl.:\n${SECTION_TITLE}\n- head_sha: <a PR fej-SHA-ja>\n- mód: SZIGORÚ (E1 evidence)\n- e2e: 42/42 (flaky 0)\n- unit: PASS\n- integration: PASS\n- result: PASS\nA leírás frissítése után: gh run rerun <run-id> --failed (új push nem kell).`);
  }
  return r.ok ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exit(main());

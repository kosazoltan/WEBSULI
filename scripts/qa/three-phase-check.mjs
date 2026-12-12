#!/usr/bin/env node
// Háromfázisú rend CI-ellenőrzése (docs/specs/2026-10-15-haromfazis-ci-ellenorzes.md; tulajdonosi döntés 2026-10-15).
// Terv → végrehajtási utasítás → kód: érdemi kódváltozás csak akkor, ha a PR-ben van végrehajtási utasítás, az létező tervre hivatkozik,
// és a kód nem korábbi commitban készült, mint a végrehajtási utasítás. Az utasítás tartalmát és a tervet az ELSŐ KÓDCOMMIT állapotán igazolja
// (review #236). Egysoros, egyfájlos javítás kivétel (figyelmeztetéssel; docs/agent-haromfazisu-munka.md).
//
// Használat: node scripts/qa/three-phase-check.mjs [--base origin/main]

import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CODE = /^source\/(server|shared|client\/src)\//;
const EXEC = /^docs\/specs\/[^/]+-vegrehajtas\.md$/;

export const isCode = (path) => CODE.test(path) && !/\.test\.[cm]?[jt]sx?$/.test(path);

/**
 * Tiszta döntés: a diff-fájlok, az időrendi commitok és a commit-állapot szerinti fájlolvasás alapján (`readFileAt(path, sha)`,
 * `existsAt(path, sha)`; `sha = null` → HEAD).
 */
export function decideThreePhase({ files: allFiles, commits: allCommits, readFileAt, existsAt, upstream }) {
  // Q-3 (#144): a mainen tartalmilag már meglévő (pl. squash-beolvadt korábbi szelet) commit nem része a vizsgálatnak — sem a
  // sorrendnek, sem a fájllistának (csak azok a fájlok maradnak, amelyeket a megmaradó commitok érintenek).
  const commits = upstream?.size ? allCommits.filter((c) => !upstream.has(c.sha)) : allCommits;
  const touched = upstream?.size ? new Set(commits.flatMap((c) => c.files)) : null;
  const files = touched ? allFiles.filter((f) => touched.has(f.path)) : allFiles;
  const code = files.filter((f) => isCode(f.path));
  if (!code.length) return { ok: true, reason: 'Nincs kódváltozás (dokumentum, teszt, szkript vagy workflow).' };
  const lines = code.reduce((n, f) => n + (f.added || 0) + (f.deleted || 0), 0);
  // Review #236 (P1): a szabály „egy soros, egy fájlos” kivétele — legfeljebb 1 hozzáadott és 1 törölt sor.
  if (code.length === 1 && (code[0].added || 0) <= 1 && (code[0].deleted || 0) <= 1) {
    return { ok: true, reason: `Egysoros javítás (${code[0].path}).`, warning: 'A kis javítás terve a commit-üzenetben / a chatben legyen (docs/agent-haromfazisu-munka.md).' };
  }
  const execs = files.map((f) => f.path).filter((p) => EXEC.test(p));
  if (!execs.length) {
    return { ok: false, reason: `Nincs végrehajtási utasítás: ${code.length} kódfájl, ${lines} sor változott, de a PR nem tartalmaz docs/specs/*-vegrehajtas.md fájlt.` };
  }
  // Review #236 (P1): az utasításnak és a tervnek az első kódcommit idején kellett léteznie (egy utólag kitöltött utasítás nem elég).
  const firstCode = commits.findIndex((c) => c.files.some(isCode));
  const at = firstCode >= 0 ? commits[firstCode].sha : null;
  const withPlan = execs.filter((p) => {
    const text = readFileAt(p, at) ?? '';
    const refs = [...text.matchAll(/docs\/specs\/([^\s`)]+?\.md)/g)].map((m) => `docs/specs/${m[1]}`).filter((r) => !EXEC.test(r));
    return refs.some((r) => existsAt(r, at));
  });
  if (!withPlan.length) {
    const when = at ? ` az első kódcommit (${at.slice(0, 7)}) idején` : '';
    return { ok: false, reason: `A végrehajtási utasítás (${execs.join(', ')})${when} nem hivatkozik létező tervfájlra (docs/specs/<név>.md).` };
  }
  const firstExec = commits.findIndex((c) => c.files.some((p) => withPlan.includes(p)));
  if (firstExec === -1 || (firstCode !== -1 && firstCode < firstExec)) {
    const sha = firstCode >= 0 ? commits[firstCode].sha.slice(0, 7) : '?';
    return { ok: false, reason: `Sorrend: a kód (${sha}) korábbi commitban készült, mint a végrehajtási utasítás (${withPlan.join(', ')}).` };
  }
  return { ok: true, reason: `Rendben: terv + végrehajtási utasítás (${withPlan.join(', ')}), a kód utána.` };
}

/**
 * Review #662 (Codex, Vercel): a base-en már meglévő commitok felismerése TARTALOM szerint (a `git cherry` patch-id-je a több commitból
 * squash-olt előzményt nem ismeri fel, és a szóköz-eltérést figyelmen kívül hagyja). Az ág legelső commitjaiból álló leghosszabb
 * előtagot keressük, amelynek végállapotában az előtag által érintett MINDEN fájl bájtra azonos a base-beli fájllal (`blobAt(path, sha)`;
 * `sha = 'BASE'` → base; hiányzó fájl → null). Az ilyen előtag (pl. egy squash-beolvadt korábbi szelet összes commitja) nem része a
 * vizsgálatnak; ami utána jön, igen.
 */
export function upstreamPrefix(commits, blobAt, isAncestorArg) {
  const kept = new Set();
  // Alapértelmezés (lineáris történet): a korábbi commit őse a későbbinek.
  const idx = new Map(commits.map((c, j) => [c.sha, j]));
  const isAncestor = isAncestorArg ?? ((a, b) => idx.get(a) < idx.get(b));
  // 12-11 (#806): több main-beolvasztás után a `log --reverse` sorrend nem leszármazási lánc — egy korábbi commit nem feltétlenül
  // őse a későbbinek, és annak fáján a korábbi commit fájlja hiányzik (null === base null). Ezért a k-adik commit fáján CSAK a
  // saját ősei (és saját maga) által érintett fájlok számítanak, és a kimaradó halmaz a legjobb k ős-lánca — egy nem-ős saját
  // commit (pl. a végrehajtási utasítás egy párhuzamos vonalon) vizsgált marad.
  // Review #889: a teljes tartományt nézzük (a `log --reverse` időrend nem topologikus: az ős a leszármazott UTÁN is állhat).
  const chainOf = (k) => commits.filter((c, j) => j === k || isAncestor(c.sha, commits[k].sha));
  for (let k = 0; k < commits.length; k++) {
    const sha = commits[k].sha;
    const chain = chainOf(k);
    const touched = new Set(chain.flatMap((c) => c.files));
    // Review #889: MINDEN base-azonosnak bizonyult ős-lánc megmarad (párhuzamos láncoknál nem csak az utolsó).
    if ([...touched].every((f) => blobAt(f, sha) === blobAt(f, 'BASE'))) for (const c of chain) kept.add(c.sha);
  }
  return kept;
}

function git(argv) {
  // Review #889: nagy tartomány (rev-list --parents, log --name-only) kimenete meghaladhatja az alap 1 MiB-et → ENOBUFS.
  return execFileSync('git', argv, { encoding: 'utf8', maxBuffer: 1024 * 1024 * 1024 }).trim();
}

function main() {
  const args = process.argv.slice(2);
  const i = args.indexOf('--base');
  const base = i >= 0 ? args[i + 1] : 'origin/main';
  const mergeBase = git(['merge-base', base, 'HEAD']);
  const files = git(['diff', '--numstat', `${mergeBase}...HEAD`]).split('\n').filter(Boolean).map((line) => {
    const [added, deleted, path] = line.split('\t');
    return { path, added: Number(added) || 0, deleted: Number(deleted) || 0 };
  });
  const log = git(['log', '--reverse', '--no-merges', '--name-only', '--format=@@%H', `${mergeBase}..HEAD`]);
  const commits = log.split('@@').filter(Boolean).map((chunk) => {
    const [sha, ...rest] = chunk.trim().split('\n');
    return { sha, files: rest.filter(Boolean) };
  });
  // Q-3 + review #662: a base-en tartalmilag (bájtra) már meglévő commit-előtag kiszűrése.
  const blobAt = (p, sha) => { try { return git(['rev-parse', `${sha === 'BASE' ? base : sha}:${p}`]); } catch { return null; } };
  let upstream = new Set();
  // 12-11 (#806): ős-reláció a tartomány szülőlistájából, memóriában (egy git-hívás, nem commit-páronként).
  const parents = new Map(git(['rev-list', '--parents', `${mergeBase}..HEAD`]).split('\n').filter(Boolean).map((l) => { const [c, ...p] = l.split(' '); return [c, p]; }));
  // Review #889: csak az utolsó lekérdezett commit ős-halmaza marad memóriában (az upstreamPrefix egymás után ugyanarra kérdez) → O(n) memória.
  let lastSha = null; let lastSeen = null;
  const ancOf = (sha) => {
    if (sha === lastSha) return lastSeen;
    const seen = new Set(); const stack = [...(parents.get(sha) ?? [])];
    while (stack.length) { const c = stack.pop(); if (seen.has(c) || !parents.has(c)) continue; seen.add(c); stack.push(...parents.get(c)); }
    lastSha = sha; lastSeen = seen; return seen;
  };
  const isAncestor = (a, b) => ancOf(b).has(a);
  try { upstream = upstreamPrefix(commits, blobAt, isAncestor); } catch { /* régi viselkedés */ }
  const readFileAt = (p, sha) => { try { return execFileSync('git', ['show', `${sha ?? 'HEAD'}:${p}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; } };
  const existsAt = (p, sha) => readFileAt(p, sha) !== null;
  const result = decideThreePhase({ files, commits, readFileAt, existsAt, upstream });
  if (result.warning) console.log(`[három-fázis] Figyelmeztetés: ${result.warning}`);
  console.log(`[három-fázis] ${result.ok ? 'OK' : 'HIBA'}: ${result.reason}`);
  process.exit(result.ok ? 0 : 1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();

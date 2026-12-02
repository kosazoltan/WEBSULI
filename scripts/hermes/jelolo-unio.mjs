#!/usr/bin/env node
// LANC-NINCSUJ-JELOLO (docs/specs/2026-12-02-lanc-nincsuj-jelolo.md)
// Deterministic resolver for the OLD closing-loop append conflicts (open PRs written before the per-entry file format):
//   - "nincs-uj" marker lines appended to memory/*.yaml, memory/index.qmd, TRAP.md → time-ordered union;
//   - cards appended to kanban/experience.yaml (`- id: max+1`) → incoming (main) cards keep their ids, the current
//     branch's cards follow, renumbered from max(id)+1.
// Anything else (a side changed the common part, or appended other lines) → the file is left untouched and the exit code is 2 ("NEM-JELOLO").
// Usage (inside a repo with a conflicted merge): node scripts/hermes/jelolo-unio.mjs <file…>
// The caller (merge-main2.sh) runs `git add` on success and `git merge --abort` on failure.
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const MARKER = /^\s*(?:#|<!--)\s*zaro-hurok:\s*(\d{4}-\d{2}-\d{2}T[0-9:.]+(?:Z|[+-]\d{2}:?\d{2})?)\s+nincs-uj\b.*$/;
const CARD_START = /^\s*-\s*id:\s*"?(\d+)"?\s*$/;
const CARD_FIELD = /^\s{4,}\w+:/;

// The three merge stages come from the index (`git show :1:/:2:/:3:<path>`): a textual conflict hunk is useless here,
// because git moves the identical lines of two appended cards (`status:`, `date:`) out of the hunk.
function stage(n, path) {
  const r = spawnSync('git', ['show', `:${n}:${path.replaceAll('\\', '/')}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : null;
}
const splitLines = (t) => { const l = t.split(/\r?\n/); if (l.at(-1) === '') l.pop(); return l; };

/** Lines appended after the common base, or null when the side changed anything inside the base. */
function appended(base, side) {
  if (side.length < base.length) return null;
  for (let i = 0; i < base.length; i++) if (side[i] !== base[i]) return null;
  return side.slice(base.length);
}

function markerUnion(lines) {
  const seen = new Set();
  return lines.filter((l) => l.trim() !== '').filter((l) => (seen.has(l.trim()) ? false : seen.add(l.trim())))
    .sort((a, b) => Date.parse(a.match(MARKER)[1]) - Date.parse(b.match(MARKER)[1]));
}

/** Card blocks + marker lines of an appended tail, or null if it holds anything else. */
function cardBlocks(tail) {
  const cards = []; const markers = []; let cur = null;
  for (const l of tail) {
    if (CARD_START.test(l)) { cur = [l]; cards.push(cur); continue; }
    if (cur && CARD_FIELD.test(l)) { cur.push(l); continue; }
    if (MARKER.test(l)) { markers.push(l); cur = null; continue; }
    // Review #761: a blank line inside a card (multi-line `|` value) belongs to the card — dropping it would change the value.
    if (l.trim() === '') { if (cur) cur.push(l); continue; }
    return null;
  }
  return { cards, markers };
}

function resolveFile(path) {
  const [b, o, t] = [1, 2, 3].map((n) => stage(n, path));
  if (o === null || t === null) return { ok: false, why: 'nincs ütköző index-állapot (:2:/:3:)' };
  // Review #761: the line ending comes from the WORKING file (with core.autocrlf=true the index blob is LF while the checkout is CRLF).
  let raw = o;
  try { raw = readFileSync(path, 'utf8'); } catch { /* no working file: the index side decides */ }
  const eol = (raw.match(/\r\n/g) || []).length * 2 > (raw.match(/\n/g) || []).length ? '\r\n' : '\n';
  const base = splitLines(b ?? ''); const ours = appended(base, splitLines(o)); const theirs = appended(base, splitLines(t));
  if (!ours || !theirs) return { ok: false, why: 'NEM-JELOLO: valamelyik oldal a közös részt is módosította (nem csak a végére fűzött)' };
  let tail;
  if (/(^|[\\/])kanban[\\/]experience\.ya?ml$/.test(path)) {
    const oc = cardBlocks(ours); const tc = cardBlocks(theirs);
    if (!oc || !tc) return { ok: false, why: 'NEM-JELOLO: experience.yaml végén nem csak kártya / jelölő van' };
    let max = Math.max(0, ...[...base, ...theirs].map((l) => (l.match(CARD_START) || [])[1]).filter(Boolean).map(Number));
    tail = [...tc.cards.flat()];
    for (const c of oc.cards) { max += 1; tail.push(c[0].replace(/id:\s*"?\d+"?/, `id: ${max}`), ...c.slice(1)); }
    tail.push(...markerUnion([...tc.markers, ...oc.markers]));
  } else {
    const all = [...theirs, ...ours];
    if (!all.every((l) => l.trim() === '' || MARKER.test(l))) return { ok: false, why: 'NEM-JELOLO: a végére fűzött részben nem csak zaro-hurok nincs-uj jelölősor van' };
    tail = markerUnion(all);
  }
  writeFileSync(path, [...base, ...tail].join(eol) + eol);
  return { ok: true };
}

const files = process.argv.slice(2);
if (!files.length) { console.error('Használat: node scripts/hermes/jelolo-unio.mjs <fájl…>'); process.exit(64); }
let rc = 0;
for (const f of files) {
  let r;
  try { r = resolveFile(f); } catch (e) { r = { ok: false, why: String(e?.message || e) }; }
  console.log(`${r.ok ? 'FELOLDVA' : 'MARAD'} ${f}${r.ok ? '' : ` — ${r.why}`}`);
  if (!r.ok) rc = 2;
}
process.exit(rc);

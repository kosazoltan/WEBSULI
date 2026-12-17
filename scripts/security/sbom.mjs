#!/usr/bin/env node
// CycloneDX SBOM per release (docs/security/FUGGOSEG-BIZTONSAGI-UTMUTATO.md 5). Cheap, no CI: exports the given commit with
// a private index and runs `npm sbom --package-lock-only --omit=dev --sbom-format cyclonedx` on its source/ lockfile — what the
// deployed server installs. Default ref: the commit the live API reports (/api/health `revision`), else origin/main.
//   node scripts/security/sbom.mjs [--ref <sha|ref>] [--live] [--out D:/tmp/sbom]
// Output: <out>/websuli-<sha12>.cdx.json (+ an index line in <out>/index.tsv). Exit 0 ok, 2 environment error.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NPM, defaultOutRoot, run, withExportedTree } from './lib.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const arg = (name, def) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : def; };
export const HEALTH_URL = 'https://websuli.vip/api/health';

/** Component count + metadata check of a CycloneDX document (pure, unit-tested). */
export function sbomStats(doc) {
  if (doc?.bomFormat !== 'CycloneDX') return { ok: false, why: 'not a CycloneDX document' };
  const components = doc.components || [];
  return { ok: components.length > 0, why: components.length ? '' : 'no components', components: components.length, specVersion: doc.specVersion };
}

async function liveRevision() {
  try {
    const r = await fetch(HEALTH_URL, { signal: AbortSignal.timeout(15_000) });
    const j = await r.json();
    return typeof j.revision === 'string' && /^[0-9a-f]{7,40}$/.test(j.revision) ? j.revision : null;
  } catch { return null; }
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) {
  let ref = arg('--ref', null);
  if (!ref && process.argv.includes('--live')) {
    ref = await liveRevision();
    if (!ref) { console.error(`sbom: no revision from ${HEALTH_URL}`); process.exit(2); }
  }
  ref ||= 'origin/main';
  const out = arg('--out', defaultOutRoot('sbom'));
  let sha, r;
  try {
    ({ sha, r } = withExportedTree(root, ref, out, ({ sha, src }) => ({
      sha, r: run(NPM, ['sbom', '--package-lock-only', '--omit=dev', '--sbom-format', 'cyclonedx', '--sbom-type', 'application'], { cwd: join(src, 'source') }),
    })));
  } catch (e) { console.error(`sbom: ${e.message}`); process.exit(2); }
  if (r.code !== 0) { console.error(`sbom: npm sbom failed (exit ${r.code}): ${r.stderr.slice(0, 300)}`); process.exit(2); }
  let doc;
  try { doc = JSON.parse(r.stdout); } catch { console.error(`sbom: npm sbom produced no JSON (exit ${r.code}): ${r.stderr.slice(0, 300)}`); process.exit(2); }
  const st = sbomStats(doc);
  if (!st.ok) { console.error(`sbom: ${st.why}`); process.exit(2); }
  const file = join(out, `websuli-${sha.slice(0, 12)}.cdx.json`);
  writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`);
  const idx = join(out, 'index.tsv');
  if (!existsSync(idx) || !readFileSync(idx, 'utf8').includes(sha)) appendFileSync(idx, `${new Date().toISOString()}\t${sha}\t${ref}\t${st.components}\t${file}\n`);
  console.log(`sbom: ${file} (CycloneDX ${st.specVersion}, ${st.components} components, ref ${ref})`);
}

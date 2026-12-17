#!/usr/bin/env node
// Override inventory audit (docs/security/FUGGOSEG-BIZTONSAGI-UTMUTATO.md 2.2 / 5; docs/security/dependency-overrides.md).
// Every npm `overrides` / `resolutions` pin of package.json and source/package.json must
//   1. have a row in docs/security/dependency-overrides.md (reason / CVE + removal condition),
//   2. still target a package that is in the lockfile (an orphan pin is stale and must be deleted),
//   3. not resolve BELOW what a parent package asks for, and not hold back a MAJOR line a parent asks for
//      (the "stale CVE pin becomes the vulnerability" class).
// Upward pins (override newer than a parent's range) are allowed but must be explained in the inventory.
// Exit: 0 PASS, 1 problem found, 2 environment error (missing lockfile / semver).
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const INVENTORY = 'docs/security/dependency-overrides.md';

/** Flatten npm overrides ({ a: "1", b: { c: "2" } }) into [{ name, spec, path }] — `path` is the parent chain. */
export function flattenOverrides(obj, path = []) {
  const out = [];
  for (const [key, val] of Object.entries(obj || {})) {
    if (key === '.') continue;
    const at = key.startsWith('@') ? `@${key.slice(1).split('@')[0]}` : key.split('@')[0]; // "pkg@range" selector -> pkg
    if (typeof val === 'string') out.push({ name: at, spec: val, path });
    else if (val && typeof val === 'object') {
      if (typeof val['.'] === 'string') out.push({ name: at, spec: val['.'], path });
      out.push(...flattenOverrides(val, [...path, at]));
    }
  }
  return out;
}

/** Package names listed in the inventory table (first column, backticked). */
export function inventoryNames(md) {
  const names = new Set();
  for (const line of md.split(/\r?\n/)) {
    const m = /^\|\s*`([^`]+)`\s*\|/.exec(line);
    if (m) names.add(m[1]);
  }
  return names;
}

/** The lock path node's resolver would pick for `name` when required from `from` (nested first, then hoisted). */
export function resolveFrom(lock, from, name) {
  let base = from;
  for (;;) {
    const candidate = base ? `${base}/node_modules/${name}` : `node_modules/${name}`;
    if (lock.packages?.[candidate]) return candidate;
    if (!base) return null;
    const cut = base.lastIndexOf('/node_modules/');
    base = cut === -1 ? '' : base.slice(0, cut);
  }
}

/** Lock copies of `name` and the parents that declare a range for it (with the copy each parent resolves to). */
export function lockView(lock, name) {
  const copies = [];
  const parents = [];
  for (const [path, info] of Object.entries(lock.packages || {})) {
    if (path === `node_modules/${name}` || path.endsWith(`/node_modules/${name}`)) copies.push({ path, version: info.version });
    if (path === '') continue; // the root manifest's own range is the override's sibling, not a parent
    for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
      const range = info[field]?.[name];
      if (range) parents.push({ path, range, resolved: resolveFrom(lock, path, name) });
    }
  }
  return { copies, parents };
}

/** Problems (FAIL) and notes (WARN) for one override. */
export function judge(ov, view, semver, inventory) {
  const fail = [];
  const warn = [];
  const label = `${[...ov.path, ov.name].join(' > ')}@${ov.spec}`;
  if (!inventory.has(ov.name)) fail.push(`${label}: missing from ${INVENTORY} (reason, CVE, removal condition)`);
  if (!view.copies.length) {
    fail.push(`${label}: no copy in the lockfile — orphan pin, delete it`);
    return { fail, warn };
  }
  if (/^\d+\.\d+\.\d+$/.test(ov.spec)) warn.push(`${label}: exact pin — newer patches of the same line are held back`);
  // A nested override (`{ "engine.io-client": { "ws": … } }`) only acts under its own parent package.
  const owner = ov.path.at(-1);
  const scoped = owner ? view.parents.filter((p) => p.path === `node_modules/${owner}` || p.path.endsWith(`/node_modules/${owner}`)) : view.parents;
  for (const parent of scoped) {
    let floor;
    try { floor = semver.minVersion(parent.range); } catch { floor = null; }
    if (!floor) continue;
    for (const copy of view.copies.filter((c) => c.path === parent.resolved)) {
      if (!semver.valid(copy.version)) continue;
      if (semver.major(copy.version) < semver.major(floor)) {
        fail.push(`${label}: ${copy.path}@${copy.version} holds back a major line — ${parent.path} asks ${parent.range}`);
      } else if (semver.lt(copy.version, floor)) {
        fail.push(`${label}: ${copy.path}@${copy.version} is below ${parent.path}'s floor ${floor.version} (${parent.range})`);
      }
    }
    if (!semver.intersects(parent.range, ov.spec) && semver.gt(semver.minVersion(ov.spec), floor)) {
      warn.push(`${label}: upward pin past ${parent.path} (${parent.range}) — keep the inventory reason current`);
    }
  }
  return { fail, warn };
}

export function auditOverrides({ manifests, lock, semver, inventoryMd }) {
  const inventory = inventoryNames(inventoryMd);
  const fail = [];
  const warn = [];
  const seen = new Set();
  for (const { file, json } of manifests) {
    for (const key of ['overrides', 'resolutions']) {
      for (const ov of flattenOverrides(json[key])) {
        seen.add(ov.name);
        const r = judge(ov, lockView(lock, ov.name), semver, inventory);
        fail.push(...r.fail.map((x) => `${file} ${key}: ${x}`));
        warn.push(...r.warn.map((x) => `${file} ${key}: ${x}`));
      }
    }
  }
  for (const name of inventory) if (!seen.has(name)) warn.push(`${INVENTORY}: \`${name}\` is listed but no longer pinned — drop the row`);
  return { fail, warn, count: seen.size };
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) {
  const lockPath = join(root, 'source', 'package-lock.json');
  let semver;
  try { semver = createRequire(join(root, 'source', 'package.json'))('semver'); } catch {
    console.error('overrides: semver not installed (run npm ci in source/) — environment error'); process.exit(2);
  }
  if (!existsSync(lockPath)) { console.error('overrides: source/package-lock.json missing'); process.exit(2); }
  const manifests = ['package.json', 'source/package.json'].filter((f) => existsSync(join(root, f)))
    .map((file) => ({ file, json: JSON.parse(readFileSync(join(root, file), 'utf8')) }));
  const inventoryMd = existsSync(join(root, INVENTORY)) ? readFileSync(join(root, INVENTORY), 'utf8') : '';
  const { fail, warn, count } = auditOverrides({ manifests, lock: JSON.parse(readFileSync(lockPath, 'utf8')), semver, inventoryMd });
  for (const x of warn) console.log(`OVERRIDES WARN ${x}`);
  for (const x of fail) console.log(`OVERRIDES FAIL ${x}`);
  console.log(`overrides: ${count} pin(s), ${fail.length} blocking, ${warn.length} warning(s)`);
  process.exit(fail.length ? 1 : 0);
}

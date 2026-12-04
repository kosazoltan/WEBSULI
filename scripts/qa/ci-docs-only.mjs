#!/usr/bin/env node
// GH-COST-GUARD R5.3 + required checks (docs/specs/2026-12-02-gh-cost-guard-ci.md): the main CI ignores documentation paths;
// the companion workflow (ci-docs.yml) reports the required check names ONLY when every changed file of the PR is such a path.
// Mixed PRs run the real CI, and the companion's jobs are renamed + skipped, so a no-op can never mask a real failure.
import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** The single source of the ignored (documentation / memory) paths: ci.yml paths-ignore == ci-docs.yml paths == this. */
export const DOCS_PATHS = ['**.md', 'docs/**', 'memory/**', 'kanban/**', 'vault/**', 'TRAPS.md', '.gate/**'];

/** GitHub Actions path-filter glob → RegExp (`**` crosses `/`, `*` and `?` do not). */
export function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i += 1) {
    const ch = glob[i];
    if (ch === '*' && glob[i + 1] === '*') { re += '.*'; i += 1; if (glob[i + 1] === '/') { re = `${re.slice(0, -2)}(?:.*/)?`; i += 1; } continue; }
    if (ch === '*') { re += '[^/]*'; continue; }
    if (ch === '?') { re += '[^/]'; continue; }
    re += /[.+^${}()|[\]\\]/.test(ch) ? `\\${ch}` : ch;
  }
  return new RegExp(`^${re}$`);
}

const COMPILED = DOCS_PATHS.map(globToRegExp);

export const isDocsPath = (path) => COMPILED.some((re) => re.test(path.replace(/\\/g, '/')));

/** true only for a non-empty list in which every file is a documentation path (empty / unknown → false, fail-closed). */
export function docsOnly(files) {
  const list = files.map((f) => f.trim()).filter(Boolean);
  return list.length > 0 && list.every(isDocsPath);
}

export function main(argv = process.argv.slice(2), log = console.log) {
  const i = argv.indexOf('--files');
  const text = readFileSync(i >= 0 ? argv[i + 1] : 0, 'utf8');
  const files = text.split(/\r?\n/);
  const result = docsOnly(files);
  const other = files.filter((f) => f.trim() && !isDocsPath(f.trim()));
  log(`[ci-docs-only] docs_only=${result} (${files.filter((f) => f.trim()).length} fájl${other.length ? `; nem dokumentum pl.: ${other.slice(0, 3).join(', ')}` : ''})`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `docs_only=${result}\n`);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exit(main());

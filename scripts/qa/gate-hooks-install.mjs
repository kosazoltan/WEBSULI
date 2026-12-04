#!/usr/bin/env node
// Plain git-hook fallback for GH-COST-GUARD (lefthook.yml is the preferred wiring when lefthook is installed).
//   node scripts/qa/gate-hooks-install.mjs [--dir <hooks dir>]   (default: `git rev-parse --git-path hooks`)
// NOTE: in a repo with linked worktrees the hooks dir is shared by every worktree (and every agent lane): installing a
// ~40-60 min pre-push there is an owner decision (docs/specs/2026-12-02-gh-g1g2-kapuk.md).
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const i = process.argv.indexOf('--dir');
const dir = resolve(i > 0 ? process.argv[i + 1] : execFileSync('git', ['rev-parse', '--git-path', 'hooks'], { cwd: root, encoding: 'utf8' }).trim());
mkdirSync(dir, { recursive: true });
const hooks = {
  'pre-commit': 'node scripts/qa/gate-commit.mjs --staged',
  'commit-msg': 'node scripts/qa/gate-commit.mjs msg "$1"',
  'pre-push': 'node scripts/qa/ci-local.mjs --no-fix && node scripts/qa/gate-evidence.mjs',
};
// Owner decision 2026-12-02: the shared hooks dir gets only G1 (`--only g1`: pre-commit + commit-msg); the full G2 runs from
// the chain scripts before PR / merge. A branch that does not have the gate yet (older worktree) is not blocked by it.
const onlyG1 = process.argv.includes('--only') && process.argv[process.argv.indexOf('--only') + 1] === 'g1';
for (const [name, cmd] of Object.entries(hooks)) {
  if (onlyG1 && name === 'pre-push') continue;
  const file = join(dir, name);
  const script = cmd.includes('gate-commit') ? 'scripts/qa/gate-commit.mjs' : 'scripts/qa/ci-local.mjs';
  writeFileSync(file, `#!/bin/sh\n# GH-COST-GUARD (scripts/qa/gate-hooks-install.mjs)\ncd "$(git rev-parse --show-toplevel)" || exit 1\n[ -f ${script} ] || { echo "GH-COST-GUARD: ${script} missing on this branch — hook skipped"; exit 0; }\n${cmd}\n`);
  chmodSync(file, 0o755);
  console.log(`installed ${file}`);
}

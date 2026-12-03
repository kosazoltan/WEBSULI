// Shared helpers of scripts/security/* (docs/security/README.md): export a commit's tree without touching any checkout
// (its own index and work tree; the repository's index, HEAD and worktrees stay untouched).
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

export const isWin = process.platform === 'win32';
export const NPM = isWin ? 'npm.cmd' : 'npm';

export function run(cmd, args, opts = {}) {
  // npm.cmd needs cmd.exe on Windows; constant arguments only (no `shell: true`, DEP0190).
  const [c, a] = isWin && cmd === NPM ? ['cmd.exe', ['/d', '/s', '/c', NPM, ...args]] : [cmd, args];
  const r = spawnSync(c, a, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...opts });
  return { code: r.error ? null : r.status, stdout: r.stdout || '', stderr: r.stderr || (r.error ? String(r.error.message) : '') };
}

/** `git archive <ref>` into `dir` (fresh). Returns the full commit SHA. Throws on failure. */
export function exportTree(repo, ref, dir) {
  const sha = run('git', ['rev-parse', '--verify', `${ref}^{commit}`], { cwd: repo });
  if (sha.code !== 0) throw new Error(`unknown ref ${ref}: ${sha.stderr.trim()}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  // Pure git (no tar: git-bash's GNU tar reads "D:/…" as a remote host): a throwaway index, then checkout-index into `dir`.
  const env = { ...process.env, GIT_INDEX_FILE: `${dir}.index` };
  const t = run('git', ['read-tree', sha.stdout.trim()], { cwd: repo, env });
  const c = t.code === 0 ? run('git', [`--work-tree=${dir}`, 'checkout-index', '--all', '--force'], { cwd: repo, env }) : t;
  rmSync(`${dir}.index`, { force: true });
  if (c.code !== 0) throw new Error(`tree export failed: ${c.stderr.trim()}`);
  return sha.stdout.trim();
}

export const today = () => new Date().toISOString().slice(0, 10);
export const defaultOutRoot = (name) => process.env.WEBSULI_SECURITY_OUT || (isWin ? `D:/tmp/${name}` : join('/tmp', name));

// Shared helpers of scripts/security/* (docs/security/README.md): export a commit's tree without touching any checkout
// (its own index and work tree; the repository's index, HEAD and worktrees stay untouched).
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const isWin = process.platform === 'win32';
export const NPM = isWin ? 'npm.cmd' : 'npm';

export function run(cmd, args, opts = {}) {
  // npm.cmd needs cmd.exe on Windows; constant arguments only (no `shell: true`, DEP0190).
  const [c, a] = isWin && cmd === NPM ? ['cmd.exe', ['/d', '/s', '/c', NPM, ...args]] : [cmd, args];
  const r = spawnSync(c, a, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...opts });
  return { code: r.error ? null : r.status, stdout: r.stdout || '', stderr: r.stderr || (r.error ? String(r.error.message) : '') };
}

/** Run a synchronous consumer on a fresh checkout. The index and its lock are private siblings of the empty tree. */
export function withExportedTree(repo, ref, out, consume, exec = run) {
  const rev = exec('git', ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`], { cwd: repo });
  if (rev.code !== 0) throw new Error(`unknown ref ${ref}: ${rev.stderr.trim()}`);
  const sha = rev.stdout.trim();
  mkdirSync(out, { recursive: true });
  const scratch = mkdtempSync(join(resolve(out), '.export-'));
  try {
    const src = join(scratch, 'src');
    mkdirSync(src);
    const env = { ...process.env, GIT_INDEX_FILE: join(scratch, 'index'), GIT_WORK_TREE: src };
    for (const args of [['read-tree', sha], ['checkout-index', '--all']]) {
      const result = exec('git', args, { cwd: repo, env });
      if (result.code !== 0) throw new Error(`tree export failed: ${result.stderr.trim()}`);
    }
    return consume({ sha, src, scratch });
  } finally {
    rmSync(scratch, { recursive: true, force: true, maxRetries: 3 });
  }
}

export const today = () => new Date().toISOString().slice(0, 10);
export const defaultOutRoot = (name) => process.env.WEBSULI_SECURITY_OUT || (isWin ? `D:/tmp/${name}` : join('/tmp', name));

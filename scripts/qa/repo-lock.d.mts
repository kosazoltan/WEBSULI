// Types for the TypeScript caller source/scripts/run-e2e-tests.ts (E2E-REPO-ZAR); the implementation is repo-lock.mjs.
export type ReleaseLock = (() => void) & { inherited?: boolean };
export interface AcquireOptions {
  slug?: string;
  dir?: string;
  kind?: string;
  worktree?: string;
  agent?: string;
  repo?: string;
  waitMs?: number;
  pollMs?: number;
  log?: (line: string) => void;
  env?: NodeJS.ProcessEnv;
}
export const STALE_MS: number;
export const HEARTBEAT_MS: number;
export const WAIT_LOG_MS: number;
export const HELD_ENV: string;
export function repoSlug(cwd?: string): string;
export function lockPath(slug: string, dir?: string): string;
export function lockState(content: string, now?: number, isAlive?: (pid: number) => boolean): 'free' | 'held' | 'stale';
export function waitLogDue(now: number, lastLog: number, everyMs?: number): boolean;
export function lockInheritance(o?: { env?: NodeJS.ProcessEnv; content?: string; now?: number; isAlive?: (pid: number) => boolean }): { inherit: boolean; reason: string };
export function acquireRepoLock(o?: AcquireOptions): Promise<ReleaseLock>;
export function acquireOrInheritRepoLock(o?: AcquireOptions): Promise<ReleaseLock>;

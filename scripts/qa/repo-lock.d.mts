// Types for TypeScript callers (E2E-REPO-ZAR); the implementation is repo-lock.mjs.
export type ReleaseLock = (() => void) & { inherited?: boolean; file?: string; setChild?: (pid?: number) => void };
export interface AcquireOptions {
  slug?: string;
  dir?: string;
  kind?: string;
  worktree?: string;
  agent?: string;
  repo?: string;
  nehez?: boolean;
  waitMs?: number;
  slots?: number;
  pollMs?: number;
  heartbeatMs?: number;
  isAlive?: (pid: number) => boolean;
  log?: (line: string) => void;
  env?: NodeJS.ProcessEnv;
}
export const STALE_MS: number;
export const HEARTBEAT_MS: number;
export const WAIT_LOG_MS: number;
export const DEFAULT_WAIT_MIN: number;
export const GUARD_STALE_MS: number;
export const HELD_ENV: string;
export function repoSlug(cwd?: string): string;
export function lockPath(slug: string, dir?: string, slot?: number): string;
export const REPO_SLOTS_DEFAULT: number;
export function repoSlots(env?: Record<string, string | undefined>): number;
export function lockContentFor(opts?: { slug?: string; dir?: string; env?: Record<string, string | undefined>; slots?: number }): string;
export function pidAlive(pid: number): boolean;
export function waitMinutes(env: NodeJS.ProcessEnv | Record<string, string | undefined>, keys: string[], fallback?: number): number;
export function lockState(content: string, now?: number, isAlive?: (pid: number) => boolean): 'free' | 'held' | 'stale';
export function describeHolder(content: string): string;
export function removeStaleLock(file: string, inspected: string, o?: { isAlive?: (pid: number) => boolean; now?: () => number }): 'removed' | 'changed' | 'busy';
export function waitLogDue(now: number, lastLog: number, everyMs?: number): boolean;
export function lockInheritance(o?: { env?: NodeJS.ProcessEnv; content?: string; now?: number; isAlive?: (pid: number) => boolean }): { inherit: boolean; nehez: boolean; reason: string };
export function acquireRepoLock(o?: AcquireOptions): Promise<ReleaseLock>;
export function acquireOrInheritRepoLock(o?: AcquireOptions): Promise<ReleaseLock>;
export function killTree(pid: number | undefined): void;

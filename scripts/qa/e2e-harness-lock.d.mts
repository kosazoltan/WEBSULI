// Types for the TypeScript caller source/scripts/run-e2e-tests.ts (#858); the implementation is e2e-harness-lock.mjs.
import type { ChildProcess } from 'node:child_process';
export interface HarnessLocks {
  release: () => void;
  setChild: (pid?: number) => void;
  args: string[];
  inherited: boolean;
  nehez: boolean;
}
export function hasWorkersArg(argv: string[]): boolean;
export function acquireHarnessLocks(o?: {
  cwd?: string;
  argv?: string[];
  env?: NodeJS.ProcessEnv;
  slug?: string;
  dir?: string;
  log?: (line: string) => void;
  nehezSh?: string;
  flagDir?: string;
  waitMs?: number;
  pollMs?: number;
}): Promise<HarnessLocks>;
export function stopTree(child: ChildProcess | undefined, o?: { kill?: (pid: number | undefined) => void; timeoutMs?: number }): Promise<void>;

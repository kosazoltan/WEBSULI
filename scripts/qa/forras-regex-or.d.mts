// Types for TypeScript callers (S9 forras-regex guard); the implementation is forras-regex-or.mjs.
export const BASELINE_FILE: string;
export const BASELINE_MAX: number;
export function isCodePath(lit: string): boolean;
export function classify(text: string): { sourceRegex: boolean; indok: string | null };
export function listTestFiles(root?: string): string[];
export function readBaseline(file?: string): string[];
export interface ScanResult {
  ok: boolean;
  violations: { file: string }[];
  allowed: { file: string; why: string }[];
  stale: string[];
  grown: boolean;
}
export function scan(options?: { root?: string; baseline?: string[]; files?: string[]; max?: number }): ScanResult;

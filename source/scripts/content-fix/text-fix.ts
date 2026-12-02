// docs/specs/2026-12-02-p7c-szovegcsere.md — owner-approved, deterministic lesson text fixes (no model call).
// Pure helpers: conditional path-based replacement, idempotency, read-back check and the admin repair artefact.
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { lessonRepairSchema, markRepairCandidate, type LessonRepair } from "../../shared/lesson-repair";
import { lessonSchema, type Lesson } from "../../shared/lesson-schema";
import { repairHash } from "../../server/lib/canonical-hash";

/** Whole-value replacement (deep equality) or a substring replacement that must occur exactly once. */
export type TextFix = { path: string; from: unknown; to: unknown } | { path: string; find: string; replace: string };

const fixSchema = z.union([
  // Review #769: no empty substring replacement — a deletion is not recognisable as applied (not idempotent); delete with
  // whole `from` / `to` values instead.
  z.object({ path: z.string().min(1), find: z.string().min(1), replace: z.string().min(1) }).strict(),
  z.object({ path: z.string().min(1), from: z.unknown(), to: z.unknown() }).strict()
    .refine(f => "from" in f && "to" in f, "from + to kell"),
]);
export const textFixFileSchema = z.object({
  decision: z.string().optional(),
  lessons: z.array(z.object({
    item: z.string().min(1), htmlFileId: z.string().min(1), lessonId: z.string().optional(), note: z.string().optional(),
    fixes: z.array(fixSchema).min(1),
  })).min(1),
});
export type TextFixFile = z.infer<typeof textFixFileSchema>;
export const parseTextFixFile = (input: unknown): TextFixFile => textFixFileSchema.parse(input);

const keysOf = (path: string) => path.split(".").filter(Boolean);

function parentOf(root: unknown, path: string): { parent: Record<string, unknown> | unknown[]; key: string | number } {
  const keys = keysOf(path);
  let node: unknown = root;
  for (const k of keys.slice(0, -1)) {
    if (node === null || typeof node !== "object") throw new Error(`Az útvonal nem létezik: ${path}`);
    node = Array.isArray(node) ? node[Number(k)] : (node as Record<string, unknown>)[k];
  }
  const last = keys.at(-1);
  if (node === null || typeof node !== "object" || last === undefined) throw new Error(`Az útvonal nem létezik: ${path}`);
  const key = Array.isArray(node) ? Number(last) : last;
  if (!(key in (node as object))) throw new Error(`Az útvonal nem létezik: ${path}`);
  return { parent: node as Record<string, unknown> | unknown[], key };
}

export function valueAt(root: unknown, path: string): unknown {
  const { parent, key } = parentOf(root, path);
  return (parent as Record<string | number, unknown>)[key];
}

const countOf = (haystack: string, needle: string) => haystack.split(needle).length - 1;

/** Review #769: occurrences of the old text OUTSIDE the new text (an appending fix's new text contains the old one). */
const oldOutsideNew = (value: string, find: string, replace: string) =>
  replace.includes(find) ? value.split(replace).reduce((n, part) => n + countOf(part, find), 0) : countOf(value, find);

/** "old": the expected old value is present; "new": already replaced; "other": neither (never written). */
function stateOf(value: unknown, fix: TextFix): "old" | "new" | "other" {
  if ("find" in fix) {
    if (typeof value !== "string") return "other";
    // Appending fix (the new text contains the old one): the new text decides, or the old text would match again.
    if (fix.replace.includes(fix.find) && value.includes(fix.replace)) {
      // Review #769: the new text is there, but an untouched old sentence beside it means a partial fix — never "already".
      const left = oldOutsideNew(value, fix.find, fix.replace);
      if (left > 0) throw new Error(`Az új szöveg mellett a régi is megmaradt (${left}×): ${fix.path}; kézi ellenőrzés kell.`);
      return "new";
    }
    const olds = countOf(value, fix.find);
    if (olds === 1) return "old";
    if (olds > 1) throw new Error(`A keresett szöveg nem pontosan egyszer szerepel (${olds}×): ${fix.path}`);
    return fix.replace && value.includes(fix.replace) ? "new" : "other";
  }
  if (isDeepStrictEqual(value, fix.from)) return "old";
  return isDeepStrictEqual(value, fix.to) ? "new" : "other";
}

/**
 * Conditional apply: every fix must find its exact old value (substring: exactly once), otherwise nothing is written.
 * Idempotent: when every fix already shows the new value the status is "already" and the lesson is returned unchanged;
 * a partially applied state is an error (someone else edited the lesson — inspect by hand).
 */
export function applyTextFixes<T>(lesson: T, fixes: readonly TextFix[]): { lesson: T; status: "apply" | "already" } {
  const states = fixes.map(f => {
    const s = stateOf(valueAt(lesson, f.path), f);
    if (s === "other") throw new Error(`A jelenlegi érték nem a várt régi szöveg: ${f.path}`);
    return s;
  });
  if (states.every(s => s === "new")) return { lesson, status: "already" };
  if (states.some(s => s === "new")) throw new Error(`A csere részben már alkalmazva van (${fixes.filter((_, i) => states[i] === "new").map(f => f.path).join(", ")}); kézi ellenőrzés kell.`);
  const copy = structuredClone(lesson);
  for (const f of fixes) {
    const { parent, key } = parentOf(copy, f.path);
    const target = parent as Record<string | number, unknown>;
    target[key] = "find" in f ? (target[key] as string).replace(f.find, () => f.replace) : structuredClone(f.to);
  }
  // Review #769: an earlier fix on the same field may consume a later one's old text — check every target before the
  // candidate is returned (the CLI only reads back after the write transaction).
  const missed = textFixMismatches(copy, fixes);
  if (missed.length) throw new Error(`A csere visszaolvasása eltér (${missed.join(", ")}); kézi ellenőrzés kell.`);
  return { lesson: copy, status: "apply" };
}

/** Read-back: the paths whose value is not the fixed one. */
export function textFixMismatches(lesson: unknown, fixes: readonly TextFix[]): string[] {
  return fixes.filter(f => {
    try {
      const value = valueAt(lesson, f.path);
      if (!("find" in f)) return !isDeepStrictEqual(value, f.to);
      return typeof value !== "string" || !value.includes(f.replace) || oldOutsideNew(value, f.find, f.replace) > 0;
    } catch { return true; }
  }).map(f => f.path);
}

/** The same `lesson-repair-fusion-1` artefact the admin preview stores (applied by `applyStructuredImprovement`). */
export function buildTextFixRepair(input: { current: { id: string; version: number; json: unknown }; candidate: Lesson; materialHash: string; sourceHash: string; note: string }): LessonRepair {
  const previousLesson = lessonSchema.parse(input.current.json);
  return markRepairCandidate(lessonRepairSchema.parse({
    kind: "lesson-repair-fusion-1", lessonId: input.current.id, baseVersion: input.current.version,
    baselineHash: repairHash(input.current.json), baselineMaterialHash: input.materialHash, sourceHash: input.sourceHash,
    previousLesson, candidate: lessonSchema.parse(input.candidate), ownerInstruction: input.note,
  }));
}

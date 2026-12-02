/**
 * Spec 2026-12-01-gyartas-glosszarium-100: workflow step errors are stored as the thrown message; a ZodError message is a raw
 * JSON issue list (owner's phone showed `[{"code":"too_big",…,"path":["glossary"]}]`). This turns it into a short Hungarian
 * sentence; the raw text stays available as collapsed technical detail. Non-Zod text is returned unchanged.
 */
export type WorkflowErrorDescription = { summary: string; details?: string };

// zod 3 names the checked value's kind `type`, zod 4 `origin` (SEC-04b-4, review #797) — both are read.
type Issue = { code?: unknown; path?: unknown; maximum?: unknown; minimum?: unknown; type?: unknown; origin?: unknown; message?: unknown };

const FIELD_LABELS: Record<string, string> = {
  glossary: "A szójegyzék", methods: "A módszerek listája", tasks: "A feladatok listája", quiz: "A kvízkérdések listája",
  sections: "A fejezetek listája", blocks: "A blokkok listája", experience: "A gyakorlórész", bankPlan: "A bankterv",
};

function fieldLabel(path: unknown[]): string {
  const keys = path.filter((p): p is string => typeof p === "string");
  const root = [...keys].reverse().find(k => FIELD_LABELS[k]);
  // Review #751: the index of the labelled (innermost known) list, not the first number of the path (sections[2].blocks[5] → 6.).
  const rootAt = root ? path.lastIndexOf(root) : -1;
  const index = rootAt >= 0 && typeof path[rootAt + 1] === "number" ? path[rootAt + 1] as number : undefined;
  const base = root ? FIELD_LABELS[root] : keys.length ? `A(z) „${keys.join(".")}” mező` : "Az eredmény";
  const last = keys.at(-1);
  return index !== undefined && root ? `${base} ${index + 1}. elemének ${last && last !== root ? `„${last}” mezője` : "értéke"}` : base;
}

function describeIssue(issue: Issue): string {
  const label = fieldLabel(Array.isArray(issue.path) ? issue.path : []);
  const unit = (issue.origin ?? issue.type) === "string" ? "karakter" : "elem";
  if (issue.code === "too_big" && typeof issue.maximum === "number") return `${label} túl hosszú: legfeljebb ${issue.maximum} ${unit} lehet.`;
  if (issue.code === "too_small" && typeof issue.minimum === "number") return `${label} túl rövid: legalább ${issue.minimum} ${unit} kell.`;
  if (issue.code === "invalid_type") return `${label}: hiányzó vagy hibás típusú érték.`;
  return `${label}: ${typeof issue.message === "string" ? issue.message : "érvénytelen érték"}.`.replace(/\.\.$/, ".");
}

function parseIssues(text: string): Issue[] | undefined {
  const start = text.indexOf("["), end = text.lastIndexOf("]");
  if (start < 0 || end <= start) return undefined;
  try {
    const parsed: unknown = JSON.parse(text.slice(start, end + 1));
    if (Array.isArray(parsed) && parsed.length && parsed.every(i => i && typeof i === "object" && "code" in i && Array.isArray((i as Issue).path))) return parsed as Issue[];
  } catch { /* not JSON */ }
  return undefined;
}

export function describeWorkflowError(text: string): WorkflowErrorDescription {
  const issues = parseIssues(text);
  if (issues) {
    const shown = issues.slice(0, 3).map(describeIssue);
    const more = issues.length > 3 ? ` (+${issues.length - 3} további eltérés)` : "";
    return { summary: shown.join(" ") + more, details: text };
  }
  // The stored error is cut at 1600 characters: a truncated Zod list does not parse, but is still not for the owner's eyes.
  if (/"code":\s*"[a-z_]+"/.test(text) && /"path":\s*\[/.test(text)) {
    return { summary: "A program ellenőrzése elutasította a lépés eredményét (a technikai részletek lent).", details: text };
  }
  return { summary: text };
}

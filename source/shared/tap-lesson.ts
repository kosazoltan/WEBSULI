/** Koppintós lecke az 1–2. osztálynak (docs/specs/2026-12-28-tananyag-f18-kezdo-kor.md): a tárolt JSON alakja és a számok gépi ellenőrzése. */
import { z } from "zod";

/** `html_files.content_type` értéke. */
export const TAP_CONTENT_TYPE = "kezdo";
export const TAP_ITEMS = ["cseresznye", "alma", "ceruza", "cipo", "ujj", "erme", "gomb"] as const;
export type TapItem = (typeof TAP_ITEMS)[number];

const pictureSchema = z.object({
  item: z.enum(TAP_ITEMS),
  box: z.enum(["tanyer", "doboz", "lap"]),
  /** Csoportonként a darabszám; `[5, 5, 5]` = három tányéron öt-öt. */
  groups: z.array(z.number().int().min(0).max(10)).min(1).max(10),
}).strict();
export type TapPictureData = z.infer<typeof pictureSchema>;

const optionSchema = z.object({ label: z.string().trim().min(1).max(24).optional(), picture: pictureSchema.optional() }).strict()
  .refine((o) => o.label !== undefined || o.picture !== undefined, "a válasznak felirat vagy kép kell");

const taskSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,24}$/),
  /** A szülői mondatban így szerepel, pl. „6 · 5”. */
  topic: z.string().trim().min(1).max(40),
  prompt: z.string().trim().min(1).max(110),
  /** A felolvasott szöveg: „3 · 5” helyett „háromszor öt”. */
  say: z.string().trim().min(1).max(200),
  picture: pictureSchema.optional(),
  /** Ha a válasz szám: a kifejezés, amelynek értéke a helyes gomb. */
  expression: z.string().regex(/^\d+(?: [·:+−] \d+)*$/).optional(),
  options: z.array(optionSchema).min(2).max(4),
  correct: z.number().int().min(0).max(3),
  hint: z.object({ text: z.string().trim().min(1).max(140), say: z.string().trim().min(1).max(200), picture: pictureSchema.optional(),
    /** Mit számol a kép a segítségnél: az összes darabot (alap), a csoportokat, vagy csak egy csoportot. */
    count: z.enum(["darab", "csoport", "egy"]).optional() }).strict(),
}).strict();
export type TapTask = z.infer<typeof taskSchema>;

const roundSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,24}$/),
  title: z.string().trim().min(1).max(40),
  /** A kör elején elhangzó egy-két mondat. */
  intro: z.string().trim().min(1).max(180),
  say: z.string().trim().min(1).max(260),
  picture: pictureSchema.optional(),
  tasks: z.array(taskSchema).min(8).max(10),
}).strict();
export type TapRound = z.infer<typeof roundSchema>;

const evaluate = (expression: string): number => {
  let sum = 0;
  for (const [, sign, term] of `+${expression.replace(/\s/g, "")}`.matchAll(/([+−])([\d·:]+)/g)) {
    let value = 0, op = "";
    for (const part of term!.split(/([·:])/)) { if (part === "·" || part === ":") op = part; else value = op === "·" ? value * Number(part) : op === ":" ? value / Number(part) : Number(part); }
    sum += sign === "−" ? -value : value;
  }
  return sum;
};
export { evaluate as evaluateTapExpression };

/** A szövegben álló, hamis egyenlőségek („5 + 5 + 5 = 3 · 5 = 15” minden oldala egyenlő kell legyen). */
export function falseEquations(text: string): string[] {
  return [...text.matchAll(/\d[\d\s·:+−=]*\d/g)].map((m) => m[0]).filter((run) => {
    if (!run.includes("=")) return false;
    const sides = run.split("=").map((s) => s.trim());
    return sides.some((s) => !/^\d+(?:\s*[·:+−]\s*\d+)*$/.test(s)) || new Set(sides.map(evaluate)).size !== 1;
  });
}

const total = (p: TapPictureData) => p.groups.reduce((a, b) => a + b, 0);
const PRODUCT = /^(\d+) · (\d+)$/;

/** Egy feladat tartalmi hibái, magyarul. */
export function tapTaskProblems(task: TapTask): string[] {
  const out: string[] = [];
  const right = task.options[task.correct];
  if (!right) return ["nincs ilyen sorszámú helyes válasz"];
  if (new Set(task.options.map((o) => JSON.stringify(o))).size !== task.options.length) out.push("két egyforma válasz");
  for (const text of [task.prompt, task.say, task.hint.text, task.hint.say, right.label ?? ""]) for (const wrong of falseEquations(text)) out.push(`hamis egyenlőség: ${wrong}`);
  const numeric = task.options.every((o) => o.label !== undefined && /^\d+$/.test(o.label));
  if (numeric && !task.expression) out.push("számos válaszhoz kell a kifejezés");
  if (task.expression) {
    const value = evaluate(task.expression);
    if (Number(right.label) !== value) out.push(`a helyes gomb ${right.label ?? "kép"}, a kifejezés értéke ${value}`);
    const amount = task.expression.includes(":") ? Number(task.expression.split(" : ")[0]) : value;
    // Puszta szám: a csoportok száma vagy egy csoport mérete a kérdés, nem az összes darab.
    const shows = (p: TapPictureData) => total(p) === amount || (/^\d+$/.test(task.expression!) && (p.groups.length === value || p.groups.every((n) => n === value)));
    for (const [name, picture] of [["kép", task.picture], ["segítő kép", task.hint.picture]] as const) if (picture && !shows(picture)) out.push(`a ${name} ${total(picture)} darabot mutat, ${amount} kellene`);
  }
  if (task.picture && right.label && /^\d+(?: \+ \d+)+$/.test(right.label) && right.label !== task.picture.groups.join(" + ")) out.push(`a kép nem ${right.label}`);
  // Képhez illő szorzás: a · b csak „a darab egyforma, b elemű csoport” lehet.
  const product = PRODUCT.exec(right.label ?? "");
  if (product && task.picture) {
    const [groups, size] = [Number(product[1]), Number(product[2])];
    if (task.picture.groups.length !== groups || task.picture.groups.some((n) => n !== size)) out.push(`a kép nem ${right.label}`);
    if (task.options.some((o) => o !== right && o.label && PRODUCT.test(o.label) && evaluate(o.label) === groups * size)) out.push("van másik, ugyanannyit érő szorzás is a válaszok között");
  }
  return out;
}

export const tapLessonSchema = z.object({
  version: z.literal(1),
  title: z.string().trim().min(1).max(90),
  description: z.string().trim().min(1).max(200),
  subject: z.string().trim().min(1).max(32),
  classroom: z.union([z.literal(1), z.literal(2)]),
  rounds: z.array(roundSchema).min(1).max(8),
  parentGuide: z.array(z.string().trim().min(1).max(300)).min(1).max(6),
}).strict().superRefine((lesson, ctx) => {
  const add = (message: string) => ctx.addIssue({ code: "custom", message });
  if (new Set(lesson.rounds.map((r) => r.id)).size !== lesson.rounds.length) add("ismétlődő körazonosító");
  const seen = new Set<string>();
  for (const round of lesson.rounds) {
    for (const text of [round.intro, round.say]) for (const wrong of falseEquations(text)) add(`${round.id}: hamis egyenlőség: ${wrong}`);
    for (const task of round.tasks) {
      if (seen.has(task.id)) add(`${round.id}/${task.id}: ismétlődő feladatazonosító`);
      seen.add(task.id);
      for (const problem of tapTaskProblems(task)) add(`${round.id}/${task.id}: ${problem}`);
    }
  }
});
export type TapLesson = z.infer<typeof tapLessonSchema>;

/** A tárolt tartalom; hibás tartalomnál null (a lejátszó ilyenkor érthető üzenetet mutat). */
export function parseTapLesson(content: string | null | undefined): TapLesson | null {
  try { const parsed = tapLessonSchema.safeParse(JSON.parse(content ?? "")); return parsed.success ? parsed.data : null; } catch { return null; }
}

/** P-033 SK5a: mutation table of the variety gate (SK2b) — the planned block pattern of each section. */
import { varietyGate, type VarietyGateInput } from "./variety-gate";
import type { GateMutationTable } from "./mutations";

type Section = { heading: string; blocks: Array<{ kind: string; animKind?: string }> };
const lessonOf = (sections: Section[]) => ({ sections }) as unknown as VarietyGateInput["lesson"];
const sectionsOf = (i: VarietyGateInput) => structuredClone(i.lesson.sections) as unknown as Section[];

export const varietyMutations: GateMutationTable<VarietyGateInput> = {
  gate: "variety",
  pass: () => ({
    lesson: lessonOf([
      { heading: "Terület", blocks: [{ kind: "explain" }, { kind: "animate", animKind: "process" }, { kind: "example" }, { kind: "try" }] },
      { heading: "Kerület", blocks: [{ kind: "explain" }, { kind: "example" }, { kind: "try" }] },
    ]),
    visuals: [],
    planned: [{ blocks: ["explain", "animate", "example", "try"] }, { blocks: ["explain", "example", "try"] }],
  }),
  run: (i) => varietyGate(i),
  mutations: [
    { name: "two planned blocks swapped", mutate: (i) => { const s = sectionsOf(i); s[1].blocks = [{ kind: "example" }, { kind: "explain" }, { kind: "try" }]; return { ...i, lesson: lessonOf(s) }; },
      expectProblem: /^2\. fejezet \(„Kerület”\): a kiosztott minta/ },
    { name: "the planned figure missing", mutate: (i) => { const s = sectionsOf(i); s[0].blocks = s[0].blocks.filter((b) => b.kind !== "animate"); return { ...i, lesson: lessonOf(s) }; },
      expectProblem: /^1\. fejezet \(„Terület”\): a kiosztott minta explain,animate,example,try/ },
    { name: "the closing section left out", mutate: (i) => ({ ...i, lesson: lessonOf(sectionsOf(i).slice(0, 1)) }), expectProblem: /^a fejezetszám 1, a kiosztott 2$/ },
    { name: "an unplanned block added", mutate: (i) => { const s = sectionsOf(i); s[1].blocks.splice(1, 0, { kind: "check" }); return { ...i, lesson: lessonOf(s) }; },
      expectProblem: /^2\. fejezet .*a kész blokksor explain,check,example,try/ },
  ],
};

/** P-033 SK5a: mutation table of the source coverage gate (SK1) — a shown process item and the ways it disappears. */
import { sourceVisualSchema, type SkippedSourceVisual, type SourceVisual } from "../../../shared/source-visuals";
import { sourceCoverageGate } from "./source-coverage-gate";
import type { GateMutationTable } from "./mutations";

type Block = Record<string, unknown>;
type Input = { blocks: Block[]; visuals: SourceVisual[]; skipped: SkippedSourceVisual[] };
const STEPS = ["Olvasd el a feladatot.", "Húzd alá az adatokat.", "Írd le a választ."];
const processBlock = (over: Block = {}): Block => ({ kind: "animate", animKind: "process", params: { steps: [...STEPS] }, caption: "A megoldás lépései", coversConceptIds: ["c"], sourceVisualId: "p1", ...over });
const firstAnimate = (i: Input) => i.blocks.findIndex((b) => b.kind === "animate");
const replaceBlock = (i: Input, over: Block): Input => ({ ...i, blocks: i.blocks.map((b, j) => (j === firstAnimate(i) ? { ...b, ...over } : b)) });

export const sourceCoverageMutations: GateMutationTable<Input> = {
  gate: "sourceCoverage",
  pass: () => ({
    blocks: [{ kind: "explain", text: "Így oldunk meg egy szöveges feladatot." }, processBlock()],
    visuals: [sourceVisualSchema.parse({ id: "p1", kind: "process", sourceFile: "a.pdf", page: 1, role: "a megoldás menete", conceptIds: [], data: { steps: [...STEPS] } })],
    skipped: [],
  }),
  run: (i) => sourceCoverageGate({ sections: [{ blocks: i.blocks }] }, i.visuals, i.skipped),
  mutations: [
    { name: "the source-bound block dropped", mutate: (i) => ({ ...i, blocks: i.blocks.filter((b) => b.kind !== "animate") }), expectProblem: /^p1 \(process\)/ },
    { name: "the steps reversed (fidelity)", mutate: (i) => replaceBlock(i, { params: { steps: [...STEPS].reverse() } }), expectProblem: /a tartalom hűsége \d+%/ },
    { name: "a block of the wrong figure kind", mutate: (i) => replaceBlock(i, { animKind: "illustration" }), expectProblem: /nem illik a tételhez/ },
    { name: "dropped with a reason not allowed for a process", mutate: (i) => ({ ...i, blocks: i.blocks.filter((b) => b.kind !== "animate"), skipped: [{ id: "p1", reason: "decorative" } as SkippedSourceVisual] }),
      expectProblem: /érvénytelen kihagyás \(decorative\)/ },
  ],
};

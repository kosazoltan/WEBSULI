import { test } from "node:test";
import assert from "node:assert/strict";
import { varietyGate, comparableKinds, type VarietyGateInput } from "../server/studio/gates/variety-gate";
import { legacyOpenerCount } from "../shared/variety-metrics";

const sec = (blocks: ReadonlyArray<any>) => ({ blocks });
const block = (kind?: string, animKind?: string, sourceVisualId?: string) => ({ kind, animKind, sourceVisualId });

test("SK2: varietyGate — tesztek", () => {
  // (1) a section whose blocks equal the planned blocks passes, metrics.mismatchedSections 0
  const t1: VarietyGateInput = {
    lesson: { sections: [sec([{ kind: "explain" }, { kind: "example" }])] } as any,
    visuals: [],
    planned: [{ blocks: ["explain", "example"] }],
  };
  const r1 = varietyGate(t1);
  assert.strictEqual(r1.ok, true);
  assert.strictEqual(r1.metrics.mismatchedSections, 0);

  // (2) planned explain,example,animate,check with actual explain,animate,example,check passes (animate position is free)
  const t2: VarietyGateInput = {
    lesson: { sections: [sec([{ kind: "explain" }, { kind: "animate", animKind: "a" }, { kind: "example" }, { kind: "check" }])] } as any,
    visuals: [],
    planned: [{ blocks: ["explain", "example", "animate", "check"] }],
  };
  const r2 = varietyGate(t2);
  assert.strictEqual(r2.ok, true);

  // (3) an extra animate passes
  const t3: VarietyGateInput = {
    lesson: { sections: [sec([{ kind: "explain" }, { kind: "animate", animKind: "a" }, { kind: "animate", animKind: "b" }, { kind: "example" }])] } as any,
    visuals: [],
    planned: [{ blocks: ["explain", "animate", "example"] }],
  };
  const r3 = varietyGate(t3);
  assert.strictEqual(r3.ok, true);

  // (4) a missing planned animate fails and the problem names the section number
  const t4: VarietyGateInput = {
    lesson: { sections: [{ heading: "Hiba", blocks: [{ kind: "explain" }, { kind: "example" }] }] } as any,
    visuals: [],
    planned: [{ blocks: ["explain", "animate", "example"] }],
  };
  const r4 = varietyGate(t4);
  assert.strictEqual(r4.ok, false);
  assert.ok(r4.problems[0].includes("1. fejezet („Hiba”):"));

  // (5) a reordered non-animate block (explain,check,example vs planned explain,example,check) fails
  const t5: VarietyGateInput = {
    lesson: { sections: [sec([{ kind: "explain" }, { kind: "check" }, { kind: "example" }])] } as any,
    visuals: [],
    planned: [{ blocks: ["explain", "example", "check"] }],
  };
  const r5 = varietyGate(t5);
  assert.strictEqual(r5.ok, false);

  // (6) with openerBlocks: 2, section 1 has two extra leading explain blocks and still passes, but without openerBlocks it fails
  const t6a: VarietyGateInput = {
    lesson: { sections: [sec([{ kind: "explain" }, { kind: "explain" }, { kind: "explain" }, { kind: "example" }])] } as any,
    visuals: [],
    planned: [{ blocks: ["explain", "example"] }],
    openerBlocks: 2,
  };
  assert.strictEqual(varietyGate(t6a).ok, true);

  const t6b: VarietyGateInput = {
    lesson: { sections: [sec([{ kind: "explain" }, { kind: "explain" }, { kind: "example" }])] } as any,
    visuals: [],
    planned: [{ blocks: ["explain", "example"] }],
  };
  assert.strictEqual(varietyGate(t6b).ok, false);

  // (7) planned with tryKind but blocks without try: an extra try block is ignored
  const t7: VarietyGateInput = {
    lesson: { sections: [sec([{ kind: "explain" }, { kind: "try" }, { kind: "example" }])] } as any,
    visuals: [],
    planned: [{ blocks: ["explain", "example"], tryKind: "try" }],
  };
  const r7 = varietyGate(t7);
  assert.strictEqual(r7.ok, true);

  // (8) sections with planned undefined are not checked (checkedSections counts only planned ones)
  const t8: VarietyGateInput = {
    lesson: { sections: [sec([{ kind: "explain" }]), sec([{ kind: "wrong" }])] } as any,
    visuals: [],
    planned: [undefined, { blocks: ["explain"] }],
  };
  const r8 = varietyGate(t8);
  assert.strictEqual(r8.metrics.checkedSections, 1);

  // (9) signal (not failure): a lesson with 3 sections and no try block -> ok stays true but problems contains a line starting with 'jelzés'
  const t9: VarietyGateInput = {
    lesson: { sections: [sec([{ kind: "explain" }]), sec([{ kind: "explain" }]), sec([{ kind: "explain" }])] } as any,
    visuals: [],
    planned: [{ blocks: ["explain"] }, { blocks: ["explain"] }, { blocks: ["explain"] }],
  };
  const r9 = varietyGate(t9);
  assert.strictEqual(r9.ok, true);
  assert.ok(r9.problems.some((p) => p.startsWith("jelzés: a try-arány")));

  // (10) legacyOpeners metric counts a check block feedback 'Jó próba, de...' when correctIndex points to another option
  const t10: VarietyGateInput = {
    lesson: {
      sections: [
        sec([{
          kind: "check",
          feedbackPerOption: ["Jó próba, de a 12 páros.", "Igen, mert osztható."],
          correctIndex: 1,
        }])
      ]
    } as any,
    visuals: [],
    planned: [],
  };
  const r10 = varietyGate(t10);
  assert.strictEqual(r10.metrics.legacyOpeners, 2, "a zárt lista „Jó próba” és „Igen” elemét is számolja (csak számlálás)");
});

test("SK2: comparableKinds — tesztek", () => {
  const plan = { blocks: ["explain", "example", "animate", "check"], tryKind: "try" } as any;
  const blocks = [
    { kind: "explain" },
    { kind: "animate", animKind: "a" },
    { kind: "example" },
    { kind: "try" }, // should be dropped because plan.blocks doesn't include "try"
    { kind: "check" },
  ];
  const res = comparableKinds(blocks as any, plan);
  assert.deepStrictEqual(res.sequence, ["explain", "example", "check"]);
  assert.strictEqual(res.animates, 1);
});

// Review #674: fejezetszám-eltérés és a nyitóblokkok közé szúrt ábra.
test("SK2b: elhagyott / terven felüli fejezet → probléma; nyitóblokkok közötti ábra nem eltérés", () => {
  const missing = varietyGate({ lesson: { sections: [sec([{ kind: "explain" }])] } as any, visuals: [], planned: [{ blocks: ["explain"] }, { blocks: ["recap"] }] });
  assert.strictEqual(missing.ok, false);
  assert.ok(missing.problems.some((p) => p.includes("fejezetszám 1, a kiosztott 2")));
  const extra = varietyGate({ lesson: { sections: [sec([{ kind: "explain" }]), sec([{ kind: "recap" }])] } as any, visuals: [], planned: [{ blocks: ["explain"] }] });
  assert.strictEqual(extra.ok, false);
  const opener = varietyGate({
    lesson: { sections: [sec([{ kind: "explain" }, { kind: "animate", animKind: "a" }, { kind: "explain" }, { kind: "explain" }, { kind: "example" }])] } as any,
    visuals: [], planned: [{ blocks: ["explain", "example"] }], openerBlocks: 2,
  });
  assert.strictEqual(opener.ok, true, opener.problems.join("; "));
});

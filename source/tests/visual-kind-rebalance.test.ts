import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { lessonSchema, type Lesson } from "../shared/lesson-schema";
import { VARIETY_VISUAL_PARAMS_CONTRACT, VISUAL_PARAMS_CONTRACT } from "../shared/lesson-visual-params";
import { kindRebalanceTargets, planVisualKinds, visualKindCounts } from "../shared/visual-kind-plan";
import { applyVisualPatch } from "../server/studio/visual-patch";
import { checkAnimatorResult } from "../server/studio/step-io";
import { buildKindRebalanceRequest, onlyTargetedReplacements, rebalanceVisualKinds, KIND_REBALANCE_STATION } from "../server/studio/visual-kind-rebalance";

// P-030-FAJTA-EGYHANGU (docs/specs/2026-11-30-p030-fajta-egyhangu.md): célzott ábrafajta-javító forduló a tárolt S10 leckén
// (12/12 wordBuilder) — csak a kijelölt ábrák cseréje, a szokásos ábrafolt-ellenőrzéssel; a lecke többi része bájtra azonos.

const s10 = JSON.parse(readFileSync(new URL("./fixtures/s10-szavak-vazlat.json", import.meta.url), "utf8")) as { subject: string; outline: Array<{ heading: string }>; lesson: unknown };
const lesson = lessonSchema.parse(s10.lesson) as Lesson;
const plan = planVisualKinds(s10.outline, s10.subject, [VISUAL_PARAMS_CONTRACT, VARIETY_VISUAL_PARAMS_CONTRACT].join("\n"));
const targets = kindRebalanceTargets(lesson, plan);
const conceptIds = [...new Set(lesson.sections.flatMap((s) => s.blocks.flatMap((b) => ("coversConceptIds" in b ? b.coversConceptIds : []))))];
const concepts = conceptIds.map((id) => ({ localId: id, term: id, definition: `${id} meghatározása.`, examWeight: "core" as const }));
const fit = (base: Lesson, json: unknown): Lesson | null => {
  const patched = applyVisualPatch(base, json, concepts, { sourceVisualKinds: false });
  const checked = patched ? lessonSchema.safeParse(patched.lesson) : null;
  return patched && checked?.success && checkAnimatorResult(base, checked.data).ok ? checked.data : null;
};
const PARAMS: Record<string, unknown> = {
  venn: { sets: ["képző", "jel"] },
  process: { steps: ["szótő", "képző", "jel", "rag"] },
  sentenceParts: { parts: ["[szótő] kutyá", "[jel] i", "[rag] ról"] },
};
const figureFor = (t: (typeof targets)[number], kind = t.to) => {
  const old = lesson.sections[t.section].blocks[t.block] as { coversConceptIds?: string[] };
  const covers = (old.coversConceptIds ?? []).slice(0, 1);
  return { replace: t.block, animKind: kind, params: PARAMS[kind] ?? PARAMS.process, caption: `Ábra: ${covers.join(" ")}`, coversConceptIds: covers };
};
const reply = (visuals: (t: (typeof targets)[number]) => unknown[]) => {
  const bySection = new Map<number, unknown[]>();
  for (const t of targets) bySection.set(t.section, [...(bySection.get(t.section) ?? []), ...visuals(t)]);
  return JSON.stringify({ sections: [...bySection].map(([index, v]) => ({ index, visuals: v })) });
};
const nonAnimate = (l: Lesson) => JSON.stringify(l.sections.map((s) => s.blocks.filter((b) => b.kind !== "animate")));
const share = (l: Lesson) => { const c = visualKindCounts(l); const total = Object.values(c).reduce((a, b) => a + b, 0); return Math.max(...Object.values(c)) / total; };

test("P-030: a javító kérés a jelzett állomás, és pontosan a célokat sorolja (fejezet, blokk, régi → kért fajta)", () => {
  assert.equal(targets.length, 8);
  const request = buildKindRebalanceRequest(lesson, targets);
  assert.match(request, new RegExp(`^A PROGRAM ELLENŐRZÉSE \\(${KIND_REBALANCE_STATION}\\)`));
  for (const t of targets) assert.ok(request.includes(`(index ${t.section}), blokk i=${t.block}: most „wordBuilder” → kért fajta „${t.to}”`), JSON.stringify(t));
});

test("P-030: a célzott forduló után a legnagyobb fajta-arány ≤ 40%, a lecke sémahelyes, a nem-ábra blokkok bájtra azonosak, egy hívás", async () => {
  const sent: string[] = [];
  const result = await rebalanceVisualKinds({ lesson, plan, send: async (r) => { sent.push(r); return { text: reply((t) => [figureFor(t)]) }; }, parse: JSON.parse, fit });
  assert.equal(sent.length, 1);
  assert.equal(result.failure, undefined);
  assert.equal(result.targets, 8);
  assert.equal(result.replaced, 8);
  assert.ok(share(result.lesson) <= 0.4, JSON.stringify(visualKindCounts(result.lesson)));
  assert.ok(lessonSchema.safeParse(result.lesson).success);
  assert.equal(nonAnimate(result.lesson), nonAnimate(lesson));
});

test("P-030: a régi fajtájú, a nem kért és a hozzáadó ábra kiesik; csak rossz válasznál az eredeti lecke marad", async () => {
  const bad = JSON.parse(reply((t) => [figureFor(t, "wordBuilder"), { ...figureFor(t), replace: undefined, after: 0 }])) as unknown;
  assert.deepEqual(onlyTargetedReplacements(bad, targets), { sections: [] });
  assert.deepEqual(onlyTargetedReplacements({ sections: [{ index: 0, visuals: [{ ...figureFor(targets[0]), replace: 99 }] }] }, targets), { sections: [] });
  assert.equal(onlyTargetedReplacements("nem folt", targets), null);
  const kept = await rebalanceVisualKinds({ lesson, plan, send: async () => ({ text: JSON.stringify(bad) }), parse: JSON.parse, fit });
  assert.equal(kept.lesson, lesson);
  assert.equal(kept.replaced, 0);
  assert.ok(kept.failure);
});

test("P-030: levágott válasz → eredeti lecke; nincs túlreprezentált fajta / nincs terv → nincs hívás", async () => {
  const cut = await rebalanceVisualKinds({ lesson, plan, send: async () => ({ text: "{", truncated: true }), parse: JSON.parse, fit });
  assert.equal(cut.lesson, lesson);
  assert.equal(cut.failure, "a válasz levágódott");
  let calls = 0;
  const none = await rebalanceVisualKinds({ lesson, plan: null, send: async () => { calls++; return { text: "{}" }; }, parse: JSON.parse, fit });
  assert.equal(none.targets, 0);
  assert.equal(calls, 0);
});

test("review #717: a tartalék fajták együtt sem lépik át a keretet — 8 × process válaszból csak a keretig (4) fogad el, új 40% feletti fajta nincs", async () => {
  const counts = visualKindCounts(lesson);
  const allProcess = JSON.parse(reply((t) => [figureFor(t, "process")])) as unknown;
  const kept = onlyTargetedReplacements(allProcess, targets, { counts, cap: 4 });
  assert.equal(kept!.sections.reduce((n, s) => n + s.visuals.length, 0), 4);
  const result = await rebalanceVisualKinds({ lesson, plan, send: async () => ({ text: JSON.stringify(allProcess) }), parse: JSON.parse, fit });
  assert.equal(result.replaced, 4);
  assert.ok((visualKindCounts(result.lesson).process ?? 0) <= 4, JSON.stringify(visualKindCounts(result.lesson)));
  // A kért (`to`) fajta mindig elfogadható: a célok a helyét lefoglalták.
  const mixed = JSON.parse(reply((t) => [figureFor(t, t.alternatives.includes("process") ? "process" : t.to)])) as unknown;
  const both = onlyTargetedReplacements(mixed, targets, { counts, cap: 4 })!;
  const kinds = both.sections.flatMap((s) => s.visuals.map((v) => (v as { animKind: string }).animKind));
  assert.ok(kinds.filter((k) => k === "process").length <= 4, kinds.join(","));
});

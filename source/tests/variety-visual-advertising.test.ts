import assert from "node:assert/strict";
import test from "node:test";

import { AUTHOR_BLOCK_CATALOG, authorBlockCatalog, buildAnimatorPrompt, buildAuthorPrompt, buildSchemaRetryUser, buildSectionDesignerPrompt } from "../server/studio/step-io";
import { runWithLessonVariety } from "../server/studio/lesson-variety-flag";
import * as params from "../shared/lesson-visual-params";

/**
 * TGM S6c-2b (docs/specs/2026-11-29-tgm-s6c2b-abrak-prompt.md): the four advertised-but-undescribed kinds (fraction, map,
 * wordBuilder, sentenceParts) get their parameter shape with a valid example in the producer prompts — ONLY when the run's
 * lesson-variety flag is on. With the flag off every prompt stays byte-identical (pattern: TGM S3a-1a, PR #678).
 */

const KINDS = ["fraction", "map", "wordBuilder", "sentenceParts"] as const;
type Kind = (typeof KINDS)[number];
type Schemas = Record<Kind, { safeParse(v: unknown): { success: boolean; error?: { issues: unknown } } }>;
const p = params as unknown as Record<string, unknown> & typeof params;
const EXAMPLES = () => p.VARIETY_VISUAL_PARAM_EXAMPLES as Record<Kind, unknown>;
const SCHEMAS = () => p.VARIETY_VISUAL_PARAM_SCHEMAS as Schemas;
const CONTRACT = () => p.VARIETY_VISUAL_PARAMS_CONTRACT as string;
const contract = (sourceVisuals: boolean, variety?: boolean) => (params.visualParamsContract as (s: boolean, v?: boolean) => string)(sourceVisuals, variety);

const lesson = { title: "T", subject: "matematika", classroom: 6, mapId: "m", sourceOnly: true, misconceptions: [],
  sections: [{ heading: "H", probaEnabled: false, blocks: [{ kind: "explain", depth: "core", readAloud: false, coversConceptIds: ["c1"], text: "x" }] }] } as never;
const map = { title: "T", subject: "matematika", classroom: 6, concepts: [{ localId: "c1", term: "tört", definition: "d", quote: "q" }] };
const SECTIONS = [{ heading: "H", conceptIds: ["c1"], blocks: [] }] as never[];

function prompts(m: object = map) {
  return {
    author: buildAuthorPrompt(SECTIONS as never, m as never, []),
    retry: buildSchemaRetryUser("Invalid animKind"),
    catalog: authorBlockCatalog(),
    animator: buildAnimatorPrompt(lesson, m as never),
    designer: buildSectionDesignerPrompt(lesson, 0, m as never),
  };
}
const onPrompts = (m?: object) => runWithLessonVariety(true, async () => prompts(m));
const offPrompts = (m?: object) => runWithLessonVariety(false, async () => prompts(m));

test("B1: BE változatosság — a szerző, a javító, a katalógus, az ábrakészítő és a tervező megkapja a négy fajta alakját a példával", async () => {
  const on = await onPrompts();
  for (const [name, prompt] of Object.entries(on)) {
    for (const kind of KINDS) {
      assert.ok(prompt.includes(`${kind} — `), `${name}: a(z) ${kind} alakja`);
      assert.ok(prompt.includes(JSON.stringify(EXAMPLES()[kind])), `${name}: a(z) ${kind} példája`);
    }
  }
  assert.equal(contract(false, true), `${params.VISUAL_PARAMS_CONTRACT}\n${CONTRACT()}`);
  assert.equal(contract(true, true), `${params.VISUAL_PARAMS_CONTRACT}\n${CONTRACT()}\n${params.SOURCE_VISUAL_PARAMS_CONTRACT}`);
});

test("B2: a szerződés minden példája átmegy a szigorú sémán; a megjelenítő korlátain túli érték elbukik", () => {
  assert.deepEqual(Object.keys(EXAMPLES()).sort(), [...KINDS].sort());
  assert.deepEqual(Object.keys(SCHEMAS()).sort(), [...KINDS].sort());
  for (const kind of KINDS) {
    const parsed = SCHEMAS()[kind].safeParse(EXAMPLES()[kind]);
    assert.ok(parsed.success, `${kind}: ${parsed.success ? "" : JSON.stringify(parsed.error?.issues)}`);
    assert.ok(CONTRACT().includes(`${kind} — `) && CONTRACT().includes(JSON.stringify(EXAMPLES()[kind])), `${kind}: a példa a szerződésben`);
  }
  const bad: Array<[Kind, unknown]> = [
    ["fraction", { numerator: 3, denominator: 25 }],
    ["fraction", { numerator: "3", denominator: 4 }],
    ["map", { spots: Array.from({ length: 9 }, (_, i) => ({ label: `P${i}`, x: 10 * i, y: 50 })) }],
    ["map", { spots: [{ label: "Buda", x: 120, y: 50 }] }],
    ["wordBuilder", { parts: ["kéz"] }],
    ["sentenceParts", { parts: ["A macska", "alszik"] }],
    ["sentenceParts", { parts: ["[alany] A macska", "[állítmány] alszik"], extra: 1 }],
  ];
  for (const [kind, value] of bad) assert.equal(SCHEMAS()[kind].safeParse(value).success, false, `${kind}: ${JSON.stringify(value)}`);
  // A szóépítő eredménye a megadott result (a program nem képez szót) — a példában szerepel.
  assert.match(JSON.stringify(EXAMPLES().wordBuilder), /"result":/u);
});

test("B3: BE — az ábrakészítő ajánlósora a négy fajtát is ajánlja (matematika, nyelvtan, történelem)", async () => {
  const pick = async (subject: string) => (await onPrompts({ ...map, subject })).animator.split("\n").find((l) => l.startsWith("TANTÁRGYI ÁBRA-AJÁNLÁS")) ?? "";
  assert.match(await pick("matematika"), /— fraction, numberLine/u);
  assert.match(await pick("magyar nyelvtan"), /— sentenceParts, wordBuilder, venn\./u);
  assert.match(await pick("történelem"), /— timeline, map, process\./u);
});

test("K1: KI változatosság — minden prompt bájtra a bővítés előtti, a szerződés és a négy alak sehol", async () => {
  const off = await offPrompts();
  assert.equal(contract(false), params.VISUAL_PARAMS_CONTRACT);
  assert.equal(contract(false, false), params.VISUAL_PARAMS_CONTRACT);
  assert.equal(contract(true, false), `${params.VISUAL_PARAMS_CONTRACT}\n${params.SOURCE_VISUAL_PARAMS_CONTRACT}`);
  assert.equal(off.catalog, AUTHOR_BLOCK_CATALOG);
  for (const [name, prompt] of Object.entries(off)) {
    assert.ok(!prompt.includes(CONTRACT()), `${name}: a szerződés KI állapotban nincs a promptban`);
    for (const kind of KINDS) assert.ok(!prompt.includes(`${kind} — `), `${name}: a(z) ${kind} alakja KI állapotban nincs`);
  }
  // Ellenpróba: a BE prompt valóban más.
  const on = await onPrompts();
  for (const name of Object.keys(off) as Array<keyof typeof off>) assert.notEqual(on[name], off[name], name);
});

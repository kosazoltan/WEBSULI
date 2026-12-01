import assert from "node:assert/strict";
import test from "node:test";

import { AUTHOR_BLOCK_CATALOG, authorBlockCatalog, buildAnimatorPrompt, buildAuthorPrompt, buildSchemaRetryUser, buildSectionDesignerPrompt } from "../server/studio/step-io";
import { PROMPT_ANIM_KINDS, PROMPT_SOURCE_ANIM_KINDS, promptAnimKinds } from "../shared/lesson-schema";
import {
  SOURCE_TABLE_BLOCK_ROWS, SOURCE_VISUAL_PARAM_EXAMPLES, SOURCE_VISUAL_PARAMS_CONTRACT, VISUAL_PARAMS_CONTRACT, VISUAL_PARAM_SCHEMAS, visualParamsContract,
} from "../shared/lesson-visual-params";

/**
 * TGM S3a-1a (docs/specs/2026-11-29-tgm-s3a1a-forras-fajtak-hirdetese.md): the five source-visual kinds are advertised to the
 * producer (author catalog, schema-retry message, animator, section designer) ONLY when the prompt map carries a drawable
 * source-visual inventory (the engine puts one there only with STUDIO_SOURCE_VISUALS on). Without it every prompt stays byte-identical.
 */

const SOURCE_KINDS = ["table", "ruleBox", "compareCards", "decisionTree", "pictureCards"];
const TABLE_ITEM = { id: "v1", kind: "table", sourceFile: "a.pdf", page: 2, role: "A mértékegységek váltása.", conceptIds: ["c1"],
  data: { headers: ["mm", "cm"], rows: [["10", "1"]] } };
const PHOTO_ITEM = { id: "v2", kind: "photo", sourceFile: "a.pdf", page: 3, role: "Fénykép.", conceptIds: ["c1"], data: { description: "egy vonalzó" } };

const lesson = { title: "T", subject: "matematika", classroom: 6, mapId: "m", sourceOnly: true, misconceptions: [],
  sections: [{ heading: "H", probaEnabled: false, blocks: [{ kind: "explain", depth: "core", readAloud: false, coversConceptIds: ["c1"], text: "x" }] }] } as never;
const baseMap = { title: "T", subject: "matematika", classroom: 6, concepts: [{ localId: "c1", term: "hosszúság", definition: "d", quote: "q" }] };
const SECTIONS = [{ heading: "H", conceptIds: ["c1"], blocks: [] }] as never[];

function prompts(map: object) {
  return {
    author: buildAuthorPrompt(SECTIONS as never, map as never, []),
    animator: buildAnimatorPrompt(lesson, map as never),
    designer: buildSectionDesignerPrompt(lesson, 0, map as never),
  };
}
const ON_MAP = { ...baseMap, visuals: [TABLE_ITEM] };

test("E1: BE + leltár — mind a négy prompt felsorolja az öt forrás-fajtát és az alakjukat; a sourceImage soha", () => {
  assert.deepEqual([...PROMPT_SOURCE_ANIM_KINDS], SOURCE_KINDS);
  assert.deepEqual(promptAnimKinds(true), [...PROMPT_ANIM_KINDS, ...SOURCE_KINDS]);
  assert.deepEqual(promptAnimKinds(false), [...PROMPT_ANIM_KINDS]);
  const all = { ...prompts(ON_MAP), retry: buildSchemaRetryUser("Invalid animKind", undefined, true), catalog: authorBlockCatalog(true) };
  for (const [name, prompt] of Object.entries(all)) {
    for (const kind of SOURCE_KINDS) {
      assert.ok(prompt.includes(`${kind} — `), `${name}: a(z) ${kind} alakja a promptban`);
      assert.ok(prompt.includes(JSON.stringify(SOURCE_VISUAL_PARAM_EXAMPLES[kind as keyof typeof SOURCE_VISUAL_PARAM_EXAMPLES])), `${name}: a(z) ${kind} példája`);
    }
    assert.ok(!/\bsourceImage\b/.test(prompt), `${name}: a sourceImage-et a program tölti, nem hirdetjük`);
  }
  for (const name of ["author", "retry", "catalog"] as const) {
    const animate = all[name].split("\n").find((line) => line.includes('"kind": "animate"')) ?? "";
    const enumeration = animate.match(/"animKind": (.*?), "params"/)?.[1] ?? "";
    assert.deepEqual(enumeration.split("|").map((v) => JSON.parse(v)), [...PROMPT_ANIM_KINDS, ...SOURCE_KINDS], `${name}: a felsorolás`);
  }
  for (const name of ["animator", "designer"] as const) {
    assert.ok(all[name].includes(`animKind is one of: ${[...PROMPT_ANIM_KINDS, ...SOURCE_KINDS].join(", ")}.`), `${name}: a hirdetett lista`);
  }
});

test("E2: a szerződés minden példája átmegy a szigorú megjelenítő-sémán (alak = séma), és a szerződésben szerepel", () => {
  assert.deepEqual(Object.keys(SOURCE_VISUAL_PARAM_EXAMPLES).sort(), [...SOURCE_KINDS].sort());
  for (const kind of SOURCE_KINDS) {
    const example = SOURCE_VISUAL_PARAM_EXAMPLES[kind as keyof typeof SOURCE_VISUAL_PARAM_EXAMPLES];
    const parsed = VISUAL_PARAM_SCHEMAS[kind as keyof typeof VISUAL_PARAM_SCHEMAS].safeParse(example);
    assert.ok(parsed.success, `${kind}: ${parsed.success ? "" : JSON.stringify(parsed.error.issues)}`);
    assert.ok(SOURCE_VISUAL_PARAMS_CONTRACT.includes(JSON.stringify(example)), `${kind}: a példa a szerződésben`);
  }
  assert.equal(visualParamsContract(false), VISUAL_PARAMS_CONTRACT);
  assert.equal(visualParamsContract(true), `${VISUAL_PARAMS_CONTRACT}\n${SOURCE_VISUAL_PARAMS_CONTRACT}`);
});

test("E3: BE — kiemelés-tiltás (J8), nagy tábla bontása (J11), a hosszú forrástábla azonos sourceVisualId-jú blokkokra, az ábrakészítő forrás-elsőbbsége", () => {
  assert.match(SOURCE_VISUAL_PARAMS_CONTRACT, /\*\*/, "a ** jelölés tiltása szerepel");
  assert.match(SOURCE_VISUAL_PARAMS_CONTRACT, /kiemelés/i);
  assert.ok(SOURCE_VISUAL_PARAMS_CONTRACT.includes(`${SOURCE_TABLE_BLOCK_ROWS} sor`), "a blokkonkénti sorhatár számmal");
  assert.match(SOURCE_VISUAL_PARAMS_CONTRACT, /sourceVisualId/);
  assert.match(SOURCE_VISUAL_PARAMS_CONTRACT, /telefon|kisebb tábl/i, "a nagy tábla bontása (J11)");
  const { animator, designer } = prompts(ON_MAP);
  for (const [name, prompt] of Object.entries({ animator, designer })) {
    assert.match(prompt, /FIRST/, `${name}: a forrástételek elsőbbsége`);
    assert.match(prompt, /pictureCard[^\n]*pictureCards/, `${name}: a leltárfajta → ábrafajta megfeleltetés`);
    assert.match(prompt, /colorCode[^\n]*headerTones/, `${name}: a színkód tónusként`);
    assert.match(prompt, /at most 4/, `${name}: a fejezetenkénti összkorlát`);
  }
});

test("E4: KI (nincs leltár, vagy csak fénykép) — a négy prompt bájtra a bővítés előtti", () => {
  const off = prompts(baseMap);
  const photoOnly = prompts({ ...baseMap, visuals: [PHOTO_ITEM] });
  assert.deepEqual(photoOnly, off, "a csak-fényképes leltár nem kapcsolja be a hirdetést");
  assert.equal(authorBlockCatalog(), AUTHOR_BLOCK_CATALOG);
  assert.equal(authorBlockCatalog(false), AUTHOR_BLOCK_CATALOG);
  assert.equal(buildSchemaRetryUser("x"), buildSchemaRetryUser("x", undefined, false));
  for (const [name, prompt] of Object.entries({ ...off, retry: buildSchemaRetryUser("x") })) {
    for (const kind of [...SOURCE_KINDS, "sourceImage"]) assert.ok(!new RegExp(`\\b${kind}\\b`).test(prompt), `${name}: a(z) ${kind} KI állapotban nincs a promptban`);
    assert.ok(!prompt.includes(SOURCE_VISUAL_PARAMS_CONTRACT), `${name}: a forrás-szerződés KI állapotban nincs a promptban`);
  }
  // Ellenpróba: a BE prompt valóban más (a KI-egyezés nem üres feltétel).
  const on = prompts(ON_MAP);
  for (const name of ["author", "animator", "designer"] as const) assert.notEqual(on[name], off[name]);
});

import test from "node:test";
import assert from "node:assert/strict";
import { buildAuthorPrompt, buildLektorPrompt, type PromptMap } from "../server/studio/step-io";
import { lektorLessonView } from "../server/studio/lektor-view";
import { authorSourceBoundIds } from "../server/studio/single-run/engine";
import type { MapConcept } from "../server/studio/coverage";
import { standardFusionFixture } from "../shared/fixtures/lesson-fusion";
import { sourceVisualSchema, type SourceVisual } from "../shared/source-visuals";
import type { Lesson } from "../shared/lesson-schema";

/* docs/specs/2026-12-02-p028-s3b2-szerzo-lektor-forrasabra.md (P-028 S3b-2): the author places source-bound tables / boxes /
   cards / trees as animate blocks with sourceVisualId and does not repeat them in prose; the lektor compares each marked block
   with its inventory item (contradicts_source); without an inventory nothing changes. */

const table: SourceVisual = sourceVisualSchema.parse({
  id: "v1", kind: "table", verified: "text", sourceFile: "lap.pdf", page: 1, role: "Mértékegységek.", conceptIds: [],
  data: { headers: ["mennyiség", "mértékegység"], rows: [["terület", "cm²"], ["hosszúság", "cm"]] },
});
const concepts: MapConcept[] = [{ localId: "area", examWeight: "core", term: "terület", definition: "A síkidom által lefedett rész nagysága.", quote: "A téglalap területe az oldalak szorzata." }];
const lesson = standardFusionFixture();
const base: PromptMap = { title: "Terület", subject: lesson.subject, classroom: lesson.classroom, concepts };
const withVisuals: PromptMap = { ...base, visuals: [table] };
const outlineSections = [{ heading: lesson.sections[0].heading, conceptIds: ["area"], plannedBlocks: ["explain" as const], animationSuggestions: [] }];

const PLACE = /táblázat[^\n]*szabálydoboz[^\n]*összehasonlító kártya[^\n]*képes kártya[^\n]*döntési fa[^\n]*animate[^\n]*table\|ruleBox\|compareCards\|pictureCards\|decisionTree[^\n]*sourceVisualId/i;
const NO_REPEAT = /forráshoz kötött blokk tartalmát prózában ne ismételd meg[^\n]*legfeljebb egy bevezető mondat/i;
const BUDGET = /forráshoz kötött[^\n]*nem számít bele a Tananyag lap szókeretébe/i;
const COMPARE = /forrástétel: <id>[^\n]*leltár azonos azonosítójú tételével[^\n]*hiányzó sor[^\n]*felcserélt oszlop[^\n]*elveszett ág[^\n]*contradicts_source[^\n]*blockPath/i;

test("S3b-2 E1/E2: with an inventory the author prompt places source items as animate blocks, no prose repeat, outside the budget", () => {
  const prompt = buildAuthorPrompt(outlineSections, withVisuals, []);
  assert.match(prompt, PLACE);
  assert.match(prompt, NO_REPEAT);
  assert.match(prompt, BUDGET);
});

test("S3b-2 E3: with an inventory the lektor prompt compares each marked block with its item (blocking contradicts_source)", () => {
  const prompt = buildLektorPrompt(lesson, withVisuals, [], undefined, undefined, undefined, undefined, ["v1"]);
  assert.match(prompt, COMPARE);
  // The program-measured missing list stays informational (S1b), not blocking.
  assert.match(prompt, /NEM jelenik meg \(tájékoztatás[^\n]*nem blokkoló jegyzet\): v1\./);
});

test("S3b-2 review #815 (split table): blocks of the same item are compared together — a row in the other continuation is not missing", () => {
  const prompt = buildLektorPrompt(lesson, withVisuals, [], undefined, undefined, undefined, undefined, []);
  assert.match(prompt, /ugyanarra a tételre több blokk[^\n]*együtt[^\n]*nem hiány/);
});

test("S3b-2 E5: without an inventory the author and lektor prompts carry none of the new rules", () => {
  const author = buildAuthorPrompt(outlineSections, base, []);
  const lektor = buildLektorPrompt(lesson, base);
  for (const re of [PLACE, NO_REPEAT, BUDGET]) assert.doesNotMatch(author, re);
  assert.doesNotMatch(lektor, COMPARE);
  assert.ok(!lektor.includes("forrástétel:"), "no marker in the lesson view without sourceVisualId");
});

test("S3b-2 E4: the lektor lesson view marks a sourceVisualId block with its item id; unmarked blocks are byte-identical", () => {
  const marked = structuredClone(lesson) as Lesson;
  const params = { headers: ["mennyiség", "mértékegység"], rows: [["terület", "cm²"]] };
  const sourceBlock = { kind: "animate", animKind: "table", params, caption: "Mértékegységek.", coversConceptIds: ["area"], sourceVisualId: "v1" };
  const plainBlock = { ...sourceBlock, sourceVisualId: undefined };
  (marked.sections[0].blocks as unknown[]).push(sourceBlock);
  const plain = structuredClone(lesson) as Lesson;
  (plain.sections[0].blocks as unknown[]).push(plainBlock);
  const markedView = lektorLessonView(marked);
  const plainView = lektorLessonView(plain);
  assert.match(markedView, /animate\/table: caption: Mértékegységek\.[^\n]*\| forrástétel: v1/);
  assert.equal(markedView.replace(" | forrástétel: v1", ""), plainView, "only the marker differs");
  assert.ok(!lektorLessonView(lesson).includes("forrástétel:"));
});

test("S3b-2 review #815: only drawable author blocks with an inventory id are protected from the label cleanup", () => {
  const withBlocks = structuredClone(lesson) as Lesson;
  const ok = { kind: "animate", animKind: "table", params: { headers: ["a", "b"], rows: [["1", "2"]] }, caption: "T.", coversConceptIds: ["area"], sourceVisualId: "v1" };
  (withBlocks.sections[0].blocks as unknown[]).push(ok, { ...ok, sourceVisualId: "kitalalt" }, { ...ok, params: { headers: [], rows: "x" } }, { ...ok, animKind: "process", params: { steps: ["a", "b"] } });
  assert.deepEqual(authorSourceBoundIds(withBlocks, [table]), ["v1"]);
  assert.deepEqual(authorSourceBoundIds(withBlocks, []), [], "no inventory → nothing protected");
});

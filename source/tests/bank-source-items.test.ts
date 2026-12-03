import { test } from "node:test";
import assert from "node:assert/strict";
import { standardFusionFixture } from "../shared/fixtures/lesson-fusion";
import { buildLessonExperience } from "../server/studio/experience-builder";
import { BANK_SOURCE_ITEMS_HEAD, sectionBankSourceItems } from "../server/studio/bank-source-items";
import { sourceVisualSchema, type SourceVisual } from "../shared/source-visuals";
import type { Lesson } from "../shared/lesson-schema";

/* docs/specs/2026-12-02-p028-s3b3-bank-forrastetel.md (P-028 S3b-3): the practice bank also gets the source's own exercises and
   tables of its section as data; the packet content key changes only when such items exist. */

const common = { sourceFile: "lap.pdf", page: 1, role: "A munkalap feladata.", conceptIds: [] as string[] };
const exercise = sourceVisualSchema.parse({ ...common, id: "v1", kind: "exercise", verified: "text", data: { instruction: "Számítsd ki a sárkány-feladat-ZK9 területét!", items: ["alap 9 cm, magasság 4 cm"], pictures: ["egy derékszögű háromszög"] } });
const table = sourceVisualSchema.parse({ ...common, id: "v2", kind: "table", verified: "text", data: { headers: ["alap", "magasság", "terület"], rows: [["6 cm", "5 cm", "táblasor-QX7"]] } });
const ruleBox = sourceVisualSchema.parse({ ...common, id: "v3", kind: "ruleBox", verified: "text", data: { tone: "rule", items: ["A terület = alap · magasság / 2."] } });
const INVENTORY: SourceVisual[] = [exercise, table, ruleBox];

function twoSectionLesson(): { lesson: Lesson; packets: unknown[] } {
  const lesson = standardFusionFixture();
  const second = structuredClone(lesson.sections[0]); second.heading = "Második összefüggés";
  second.blocks.forEach(b => { if ("coversConceptIds" in b) b.coversConceptIds = ["height"]; });
  lesson.sections.push(second);
  const packets = [0, 1].map(sectionIndex => {
    const e = structuredClone(standardFusionFixture().experience!);
    for (const i of [...e.methods, ...e.tasks, ...e.quiz]) { i.sectionIndex = sectionIndex; i.coversConceptIds = [sectionIndex ? "height" : "area"]; }
    if (sectionIndex) { e.methods.forEach(m => { if (m.kind === "gate") m.prompt = `A magasság alkalmazása: ${m.prompt}`; }); e.tasks.forEach(t => { t.q = `Második fejezet: ${t.q}`; }); e.quiz.forEach(q => { q.question = `Második fejezet: ${q.question}`; }); }
    return { methods: e.methods, tasks: e.tasks, quiz: e.quiz, glossary: [] };
  });
  return { lesson, packets };
}

async function build(sourceItems?: ReadonlyArray<ReadonlyArray<SourceVisual>>) {
  const { lesson, packets } = twoSectionLesson();
  const systems = new Map<number, string>();
  const experience = await buildLessonExperience(lesson, [], {
    ...(sourceItems ? { sourceItems } : {}),
    call: async (system) => {
      const section = Number(/sectionIndex=(\d+)/.exec(system)?.[1]);
      if (!systems.has(section)) systems.set(section, system);
      return structuredClone(packets[section]);
    },
  });
  return { systems, hashes: experience.bankPlan!.units.map(u => u.sourceHash) };
}

test("S3b-3 E1: section items = outline assignment + lesson block references, only exercise / table kinds", () => {
  const { lesson } = twoSectionLesson();
  (lesson.sections[1].blocks as unknown[]).push({ kind: "animate", animKind: "table", params: { headers: ["alap", "magasság", "terület"], rows: [["6 cm", "5 cm", "táblasor-QX7"]] }, caption: "Táblázat.", coversConceptIds: ["height"], sourceVisualId: "v2" });
  const outline = [{ sourceVisualIds: ["v1", "v3", "nincs"] }, {}];
  assert.deepEqual(sectionBankSourceItems(lesson, outline, INVENTORY).map(s => s.map(v => v.id)), [["v1"], ["v2"]]);
  assert.deepEqual(sectionBankSourceItems(lesson, outline, []).map(s => s.length), [0, 0], "empty inventory → nothing");
  assert.deepEqual(sectionBankSourceItems(lesson, [{ sourceVisualIds: ["v1", "v1"] }], INVENTORY).map(s => s.map(v => v.id)), [["v1"], ["v2"]], "no duplicates");
});

test("S3b-3 E2: the packet request carries the section's own exercise, not the other section's table", async () => {
  const { systems } = await build([[exercise], [table]]);
  const first = systems.get(0)!, second = systems.get(1)!;
  assert.ok(first.includes(BANK_SOURCE_ITEMS_HEAD), "head in section 0");
  assert.match(first, /ezekből is kérdezz; a képre hivatkozó feladatot csak úgy vedd át, hogy a kép tartalma a kérdés szövegében szerepel/);
  assert.ok(first.includes("Számítsd ki a sárkány-feladat-ZK9 területét!"), "own exercise");
  assert.ok(!first.includes("táblasor-QX7"), "not the other section's table");
  assert.ok(second.includes("táblasor-QX7") && !second.includes("Számítsd ki a sárkány-feladat-ZK9 területét!"));
  assert.ok(!first.includes('"verified"'), "program-internal field not sent");
});

test("S3b-3 E3: no items → content key and request byte-identical; items → only that section's key changes", async () => {
  const baseline = await build();
  const empty = await build([[], []]);
  assert.deepEqual(empty.hashes, baseline.hashes);
  assert.equal(empty.systems.get(0), baseline.systems.get(0));
  assert.equal(empty.systems.get(1), baseline.systems.get(1));
  const withItem = await build([[exercise], []]);
  assert.notEqual(withItem.hashes[0], baseline.hashes[0]);
  assert.equal(withItem.hashes[1], baseline.hashes[1]);
  const otherItem = await build([[table], []]);
  assert.notEqual(otherItem.hashes[0], withItem.hashes[0], "the key follows the item content");
});

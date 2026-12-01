import test from "node:test";
import assert from "node:assert/strict";
import { autofixOutlineWorld } from "../server/studio/tools/outline-autofix";
import { buildPedagoguePrompt, buildAuthorPrompt } from "../server/studio/step-io";
import { VISUAL_WORLD_IDS, visualWorld } from "../shared/lesson-visuals";

/* P-029 S4b (docs/specs/2026-12-01-p029-s4b-javitokor-megelozes.md): zárt világ-lista (E24) és a szókeret-mondat (E25). */

const plan = (world?: unknown) => ({ sections: [{ heading: "A", conceptIds: ["c1"], plannedBlocks: ["explain"] }], ...(world === undefined ? {} : { visual: { world } }) });

test("S4b (E24): listán kívüli visual.world → a javasolt világ; javaslat nélkül a kéretlen mező elhagyva; jelzés a fixes-ben", () => {
  const suggested = autofixOutlineWorld(plan("számegyenes-kaland"), "space");
  assert.deepEqual((suggested.outline as { visual?: unknown }).visual, { world: "space" });
  assert.equal(suggested.fixes.length, 1);
  assert.match(suggested.fixes[0], /számegyenes-kaland/);
  const dropped = autofixOutlineWorld(plan("számegyenes-kaland"));
  assert.equal((dropped.outline as { visual?: unknown }).visual, undefined);
  assert.equal(dropped.fixes.length, 1);
  const notObject = autofixOutlineWorld({ ...plan(), visual: "space" });
  assert.equal((notObject.outline as { visual?: unknown }).visual, undefined, "nem objektum alakú visual is elhagyva");
});

test("S4b (E24): érvényes világ és hiányzó visual változatlan, jelzés nélkül; a bemenet nem módosul", () => {
  for (const id of VISUAL_WORLD_IDS) assert.deepEqual(autofixOutlineWorld(plan(id), "space"), { outline: plan(id), fixes: [] });
  assert.deepEqual(autofixOutlineWorld(plan(), "space"), { outline: plan(), fixes: [] });
  assert.deepEqual(autofixOutlineWorld("nem terv"), { outline: "nem terv", fixes: [] });
  const raw = plan("rossz");
  autofixOutlineWorld(raw, "space");
  assert.deepEqual(raw, plan("rossz"), "a nyers terv nem módosul");
});

test("S4b (E24): javasolt világ mellett a kért alak a zárt listát nevezi meg", () => {
  const prompt = buildPedagoguePrompt({ title: "T", subject: "matematika", classroom: 3, concepts: [] }, visualWorld("dojo")!);
  assert.ok(prompt.includes(`"visual": { "world": "<az egyik: ${VISUAL_WORLD_IDS.join(" | ")}>" }`), "zárt lista a kért alakban");
  assert.doesNotMatch(prompt, /"world": string/);
});

test("S4b (E25): a tervező és a szerző prompt a rövidítő fordulót nevezi, nem a „jelzést rögzít” mondatot", () => {
  const map = { title: "T", subject: "matematika", classroom: 5, concepts: [{ localId: "c1", examWeight: "core" as const, term: "t", definition: "d" }] };
  const pedagogue = buildPedagoguePrompt(map);
  const author = buildAuthorPrompt([{ heading: "A", conceptIds: ["c1"], plannedBlocks: ["explain"], animationSuggestions: [] }], map, []);
  for (const prompt of [pedagogue, author]) {
    assert.doesNotMatch(prompt, /jelzést rögzít|minőségi jelzésként/);
  }
  assert.match(pedagogue, /a szókeret túllépésénél rövidítő fordulót kér/);
  assert.match(author, /túllépésnél a program rövidítő fordulót kér/);
});

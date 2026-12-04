import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getTableConfig } from "drizzle-orm/pg-core";
import { lessonResultLearnerFinals, lessonResultPartialHandoff } from "../shared/schema";

// EMAIL-FELBESZAKADT-DEPLOY: the Drizzle schema carries the 0050 migration's constraint / index names (a table created from the
// schema export behaves like the migrated one).
const migration = readFileSync(new URL("../migrations/0050_lesson_result_partial_handoff.sql", import.meta.url), "utf8");
test("lesson_result_partial_handoff: CHECKs and indexes match the 0050 migration", () => {
  const cfg = getTableConfig(lessonResultPartialHandoff);
  const checks = cfg.checks.map(c => c.name).sort();
  assert.deepEqual(checks, ["lesson_result_partial_handoff_pending_has_payload", "lesson_result_partial_handoff_status_check"]);
  for (const name of [...checks, ...cfg.indexes.map(i => i.config.name ?? "")]) assert.ok(migration.includes(name), name);
});
test("lesson_result_learner_finals: composite key and age index as in the 0050 migration", () => {
  const cfg = getTableConfig(lessonResultLearnerFinals);
  assert.deepEqual(cfg.primaryKeys[0].columns.map(c => c.name), ["owner_key", "lesson_id", "round_id"]);
  assert.ok(migration.includes("PRIMARY KEY (owner_key, lesson_id, round_id)"));
  assert.ok(migration.includes(cfg.indexes[0].config.name!));
});

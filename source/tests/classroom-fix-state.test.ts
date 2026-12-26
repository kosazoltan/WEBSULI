import assert from "node:assert/strict";
import { test } from "node:test";
import { classroomFixMatches } from "../scripts/content-fix/classroom-fix-state";

function snapshot(file: number, lesson: number, map: number) {
  return {
    file: { classroom: file },
    lessons: [{ id: "l", mapId: "m", json: { classroom: lesson } }],
    maps: [{ id: "m", classroom: map }],
  };
}

test("0 changes only the file category and preserves the original linked grades", () => {
  const before = snapshot(3, 2, 4);
  assert.equal(classroomFixMatches(snapshot(0, 2, 4), 0), true);
  assert.equal(classroomFixMatches(snapshot(0, 2, 4), 0, before), true);
  assert.equal(classroomFixMatches(snapshot(0, 2, 0), 0, before), false);
  assert.equal(classroomFixMatches(snapshot(0, 0, 4), 0, before), false);
  assert.equal(classroomFixMatches(before, 0), false);
});

test("a positive target requires the file, every lesson and its map, even before writing", () => {
  const before = snapshot(3, 3, 3);
  const ready = snapshot(2, 2, 2);
  assert.equal(classroomFixMatches(ready, 2, before), true);
  assert.equal(classroomFixMatches(ready, 2), true);
  assert.equal(classroomFixMatches(snapshot(2, 2, 3), 2), false);
  assert.equal(classroomFixMatches(snapshot(2, 3, 2), 2), false);
  assert.equal(classroomFixMatches({ ...ready, maps: [] }, 2), false);
  assert.equal(classroomFixMatches({ ...ready, lessons: [], maps: [] }, 2, before), false);
  assert.equal(classroomFixMatches({ ...ready, lessons: [], maps: [] }, 2), true);
});

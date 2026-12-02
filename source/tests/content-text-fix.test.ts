import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fusionFixture } from "../shared/fixtures/lesson-fusion";
import { lessonRepairSchema } from "../shared/lesson-repair";
import { assertRepairFresh, repairHash } from "../server/studio/structured-improvement";
import { applyTextFixes, buildTextFixRepair, parseTextFixFile, textFixMismatches, type TextFix } from "../scripts/content-fix/text-fix";

// docs/specs/2026-12-02-p7c-szovegcsere.md
const lesson = () => {
  const l = fusionFixture();
  Object.assign(l.sections[0].blocks[0], { text: "Első mondat. A hamis állítás itt áll. Utolsó mondat." });
  return l;
};
const textPath = "sections.0.blocks.0.text";
const titlePath = "title";

test("applyTextFixes: a részszöveg-csere és a teljes érték cseréje alkalmazódik, az eredeti érintetlen", () => {
  const original = lesson();
  const fixes: TextFix[] = [
    { path: textPath, find: "A hamis állítás itt áll.", replace: "Az igaz állítás itt áll." },
    { path: titlePath, from: original.title, to: "Új cím" },
  ];
  const out = applyTextFixes(original, fixes);
  assert.equal(out.status, "apply");
  assert.equal((out.lesson.sections[0].blocks[0] as { text: string }).text, "Első mondat. Az igaz állítás itt áll. Utolsó mondat.");
  assert.equal(out.lesson.title, "Új cím");
  assert.equal((original.sections[0].blocks[0] as { text: string }).text, "Első mondat. A hamis állítás itt áll. Utolsó mondat.");
  assert.deepEqual(textFixMismatches(out.lesson, fixes), []);
});

test("applyTextFixes: tömb- és objektumérték mély egyenlőséggel cserélődik", () => {
  const original = lesson();
  const task = original.experience!.tasks[0];
  const fixes: TextFix[] = [{ path: "experience.tasks.0.required", from: task.required, to: [["új"], ["kulcs"]] }];
  const out = applyTextFixes(original, fixes);
  assert.deepEqual(out.lesson.experience!.tasks[0].required, [["új"], ["kulcs"]]);
});

test("applyTextFixes: feltételes — eltérő régi érték, hiányzó vagy többször előforduló részszöveg esetén hibát dob", () => {
  const original = lesson();
  assert.throws(() => applyTextFixes(original, [{ path: titlePath, from: "nem ez a cím", to: "x" }]), /nem a várt/);
  assert.throws(() => applyTextFixes(original, [{ path: textPath, find: "nincs ilyen", replace: "x" }]), /nem a várt/);
  assert.throws(() => applyTextFixes(original, [{ path: textPath, find: "mondat", replace: "x" }]), /pontosan egyszer/);
  assert.throws(() => applyTextFixes(original, [{ path: "sections.99.blocks.0.text", find: "a", replace: "b" }]), /nem létezik/);
});

test("applyTextFixes: idempotens — a már alkalmazott csere nem ír újra; a részben alkalmazott állapot hiba", () => {
  const original = lesson();
  const fixes: TextFix[] = [
    { path: textPath, find: "A hamis állítás itt áll.", replace: "Az igaz állítás itt áll." },
    { path: titlePath, from: original.title, to: "Új cím" },
  ];
  const once = applyTextFixes(original, fixes).lesson;
  const again = applyTextFixes(once, fixes);
  assert.equal(again.status, "already");
  assert.deepEqual(again.lesson, once);
  const half = applyTextFixes(original, [fixes[0]]).lesson;
  assert.throws(() => applyTextFixes(half, fixes), /részben/);
});

test("applyTextFixes: a hozzáfűző csere (az új szöveg tartalmazza a régit) sem ismétlődik", () => {
  const fixes: TextFix[] = [{ path: textPath, find: "Utolsó mondat.", replace: "Utolsó mondat.\n\nKiegészítés." }];
  const once = applyTextFixes(lesson(), fixes).lesson;
  assert.equal((once.sections[0].blocks[0] as { text: string }).text.split("Kiegészítés.").length, 2);
  assert.equal(applyTextFixes(once, fixes).status, "already");
  assert.deepEqual(textFixMismatches(once, fixes), []);
});

test("textFixMismatches: a visszaolvasás az új értéktől eltérő útvonalakat adja", () => {
  const original = lesson();
  const fixes: TextFix[] = [{ path: titlePath, from: original.title, to: "Új cím" }, { path: textPath, find: "A hamis állítás itt áll.", replace: "Az igaz." }];
  assert.deepEqual(textFixMismatches(original, fixes), [titlePath, textPath]);
});

test("buildTextFixRepair: az admin-előnézet sémáját adja, és friss (assertRepairFresh) a tárolt leckére", () => {
  const original = lesson();
  const source = { subject: "matematika", classroom: original.classroom, concepts: [] };
  const { lesson: candidate } = applyTextFixes(original, [{ path: titlePath, from: original.title, to: "Új cím" }]);
  const current = { id: "lesson-1", version: 3, json: original };
  const repair = buildTextFixRepair({ current, candidate, materialHash: repairHash("meta"), sourceHash: repairHash(source), note: "P7C" });
  assert.doesNotThrow(() => lessonRepairSchema.parse(repair));
  assert.equal(repair.baseVersion, 3);
  assert.equal(repair.candidate.title, "Új cím");
  assert.doesNotThrow(() => assertRepairFresh(repair, current, source, repairHash("meta")));
});

test("parseTextFixFile: a P7C cserefájl 7 leckét ír le, mindegyik csere egyértelmű alakú", () => {
  const file = parseTextFixFile(JSON.parse(readFileSync(new URL("../scripts/content-fix/fixes/p7c-2026-12-02.json", import.meta.url), "utf8")));
  assert.equal(file.lessons.length, 7);
  for (const l of file.lessons) assert.ok(l.fixes.length > 0 && /^[0-9a-f-]{36}$/.test(l.htmlFileId));
  assert.throws(() => parseTextFixFile({ lessons: [{ htmlFileId: "x", item: "P7C-X", fixes: [{ path: "a" }] }] }));
});

// --- review #769 ---
test("review #769: an empty substring replacement is rejected by the schema (a deletion would not be idempotent)", () => {
  assert.throws(() => parseTextFixFile({ lessons: [{ item: "x", htmlFileId: "h", fixes: [{ path: textPath, find: "hamis ", replace: "" }] }] }));
});

test("review #769: an appending fix with a leftover old occurrence is not 'already' — it is an error, and read-back reports it", () => {
  const l = lesson();
  Object.assign(l.sections[0].blocks[0], { text: "Old. Correction. Old." });
  const fix: TextFix = { path: textPath, find: "Old.", replace: "Old. Correction." };
  assert.throws(() => applyTextFixes(l, [fix]), /kézi|egyszer/);
  assert.deepEqual(textFixMismatches(l, [fix]), [textPath]);
});

test("review #769: chained fixes on one field — a silently skipped later fix fails before the candidate is returned", () => {
  const fixes: TextFix[] = [
    { path: textPath, find: "hamis", replace: "igaz" },
    { path: textPath, find: "A hamis állítás", replace: "A helyes állítás" },
  ];
  assert.throws(() => applyTextFixes(lesson(), fixes), /visszaolvas|nem a várt/);
});

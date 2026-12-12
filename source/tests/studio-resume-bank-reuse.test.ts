import { test } from "node:test";
import assert from "node:assert/strict";
import { standardFusionFixture } from "../shared/fixtures/lesson-fusion";
import { buildLessonExperience, type ExperienceCheckpoint } from "../server/studio/experience-builder";

/* STUDIO-RESUME-BANK-UJRA (docs/specs/2026-12-11-studio-resume-bank-ujra.md): measured on job 98044a11 — the resume rebuilt every
   saved practice packet because a volatile identity field (skill snapshot / role-skill text / subject memory) had drifted between
   the run and the resume. The saved packet must be reused (still validated); a strict field change still rebuilds. */

const concepts = [{ localId: "area", term: "Terület", definition: "A szorzat fele", quote: "T = a · m / 2", examWeight: "core" as const }];
const neverCall = async () => { throw new Error("paid rebuild of a saved packet"); };

async function firstRun(memory: string) {
  const lesson = standardFusionFixture(); const e = lesson.experience!;
  let checkpoint: ExperienceCheckpoint | undefined;
  const packet = { methods: e.methods, tasks: e.tasks, quiz: e.quiz, glossary: [] };
  const built = await buildLessonExperience(lesson, concepts, { memory, call: async () => structuredClone(packet), save: async (cp) => { checkpoint = structuredClone(cp); } });
  return { lesson, built, checkpoint: checkpoint! };
}

test("A1 + R4: subject-memory drift between run and resume — the saved packet is reused without a model call, and logged", async () => {
  const { lesson, built, checkpoint } = await firstRun("Kémia: a moláris tömeg g/mol.");
  const fixes: string[] = [];
  const resumed = await buildLessonExperience(lesson, concepts, {
    checkpoint, memory: "Kémia: a moláris tömeg g/mol. Új tanulság: az anyagmennyiség jele n.", call: neverCall,
    onToolFix: (kind, list) => { if (kind === "bank-resume-reuse") fixes.push(...list); },
  });
  assert.deepEqual(resumed.quiz, built.quiz);
  assert.deepEqual(resumed.tasks, built.tasks);
  assert.ok(fixes.some((f) => /memory/.test(f)), fixes.join(" | "));
});

test("R4b: the reuse log names only the volatile fields that actually drifted", async () => {
  const { lesson, checkpoint } = await firstRun("régi");
  const fixes: string[] = [];
  await buildLessonExperience(lesson, concepts, { checkpoint, memory: "új", call: neverCall, onToolFix: (kind, list) => { if (kind === "bank-resume-reuse") fixes.push(...list); } });
  assert.ok(fixes.length && fixes.every((f) => /memory/.test(f) && !/skillVersion|roleSkill/.test(f)), fixes.join(" | "));
});

test("A2: a strict identity change (the owner request) still rebuilds", async () => {
  const { lesson, checkpoint } = await firstRun("M");
  let calls = 0;
  const e = lesson.experience!;
  await buildLessonExperience(lesson, concepts, {
    checkpoint, memory: "M", ownerRequest: "Csak szöveges feladatok legyenek.",
    call: async () => { calls++; return { methods: e.methods, tasks: e.tasks, quiz: e.quiz, glossary: [] }; },
  }).catch(() => undefined);
  assert.ok(calls > 0, "an owner-request change must not reuse the saved packet");
});

test("A3: a legacy checkpoint (no unit identities) with volatile drift — reused by section, no model call", async () => {
  const { lesson, built, checkpoint } = await firstRun("régi memória");
  const legacy: ExperienceCheckpoint = structuredClone(checkpoint);
  delete (legacy as { units?: unknown }).units;
  const resumed = await buildLessonExperience(lesson, concepts, { checkpoint: legacy, memory: "új memória", call: neverCall });
  assert.deepEqual(resumed.quiz, built.quiz);
});

test("A4: a partially migrated checkpoint (units has only other packets) still reuses the unit-less packet by section", async () => {
  const { lesson, built, checkpoint } = await firstRun("régi memória");
  const partial: ExperienceCheckpoint = structuredClone(checkpoint);
  partial.units = { "other-hash": { section: 99, strict: "x" } } as unknown as ExperienceCheckpoint["units"];
  const resumed = await buildLessonExperience(lesson, concepts, { checkpoint: partial, memory: "új memória", call: neverCall });
  assert.deepEqual(resumed.quiz, built.quiz);
});

test("R5: the exact-hash path is unchanged (same memory, no drift)", async () => {
  const { lesson, built, checkpoint } = await firstRun("M");
  const resumed = await buildLessonExperience(lesson, concepts, { checkpoint, memory: "M", call: neverCall });
  assert.deepEqual(resumed.quiz, built.quiz);
});

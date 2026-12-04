import { test } from "node:test";
import assert from "node:assert/strict";
import { fusionFixture } from "../shared/fixtures/lesson-fusion";
import { FIXTURE_DRAFT_STUDIO, FIXTURE_SOURCE_STUDIO } from "../shared/fixtures/code-clip";
import { lessonSchema } from "../shared/lesson-schema";
import { clipSource } from "../shared/lesson-clip";
import { clipBandFor } from "../shared/clip-style";
import { spokenHu } from "../shared/hu-numbers";
import type { CodeClipDraft } from "../shared/clip-scene";
import type { ClipDeps } from "../server/lesson-clips";
import { CODE_CLIP_VERSION, CODE_NARRATION_BUDGET_MS, estimateNarrationMs, makeChapterCodeClip, type CodeClipInput } from "../server/lesson-clips-code";
import { mediaId } from "../server/lesson-clip-media";

// KISFILM-POTLAS-BUKASOK (docs/specs/2026-12-01-kisfilm-potlas-bukasok.md): measured on the 12-01 backfill — 22/72 failures were the
// 75 s cap AFTER the paid voice (digits are read out, the 900-character cap counts them as digits), 11/72 were say-length problems
// the repair rounds never saw (a schema failure hid them).

function input(): CodeClipInput {
  const l = fusionFixture();
  l.classroom = 6;
  l.subject = "Matematika";
  const explain = l.sections.flatMap((s) => s.blocks).find((b) => b.kind === "explain")!;
  l.sections[0] = { ...l.sections[0], heading: "Törtek bővítése", blocks: [{ ...explain, text: FIXTURE_SOURCE_STUDIO } as typeof explain] };
  l.sections.splice(1, l.sections.length - 1);
  const lesson = lessonSchema.parse(l);
  return { title: lesson.title, subject: lesson.subject, classroom: 6, heading: lesson.sections[0].heading, source: clipSource(lesson, 0)!, animateIndexes: [], lessonId: "x", sectionIndex: 0 };
}

function deps(answers: string[]): ClipDeps & { prompts: string[]; spoken: string[] } {
  const prompts: string[] = [], spoken: string[] = [];
  return {
    prompts, spoken,
    chat: async (_s, user) => { prompts.push(user); return answers[Math.min(prompts.length - 1, answers.length - 1)]; },
    image: async () => { throw new Error("no image"); },
    check: async () => { throw new Error("no check"); },
    still: async () => { throw new Error("no still"); },
    speech: async (text) => { spoken.push(text); return Object.assign(Buffer.from(`hang:${text}`), { tts: "openai" }); },
    audioMs: () => 6200,
  };
}

const SUFFIX = " Így 3/4, 9/12 és 18/24 ugyanaz.";
/** Valid script (≤ 900 say characters), but its numbers read out push the narration past the ×1.18 tempo cap. */
function numberHeavy(): CodeClipDraft {
  const d = structuredClone(FIXTURE_DRAFT_STUDIO);
  for (const i of [0, 4, 5]) d.steps[i].say += SUFFIX;
  return d;
}
const shortReply = JSON.stringify({ say: FIXTURE_DRAFT_STUDIO.steps.map((s) => s.say) });

test("estimate: measured Nova coefficients (1080 ms per step + 78 ms per SPOKEN character)", () => {
  const steps = [{ say: "Az összeg 6695 forint." }];
  assert.equal(estimateNarrationMs(steps), 1080 + 78 * spokenHu(steps[0].say).length);
  assert.ok(spokenHu(steps[0].say).length > steps[0].say.length);
  assert.ok(CODE_NARRATION_BUDGET_MS <= 85_000 && CODE_NARRATION_BUDGET_MS / 1.18 < 75_000);
});

test("75 s root cause: the narration is shortened BEFORE the paid voice — the voice speaks the shortened script, the clip is made", async () => {
  const long = numberHeavy();
  assert.ok(long.steps.reduce((n, s) => n + s.say.length, 0) <= 900);
  assert.ok(estimateNarrationMs(long.steps) > CODE_NARRATION_BUDGET_MS, String(estimateNarrationMs(long.steps)));
  const d = deps([JSON.stringify(long), shortReply]);
  const r = await makeChapterCodeClip(input(), clipBandFor(6), d, async (_k, _m, b) => mediaId(b));
  assert.ok("clip" in r, JSON.stringify("problems" in r ? r.problems : ""));
  assert.equal(d.prompts.length, 2);
  assert.match(d.prompts[1], /"say"/);
  assert.equal(r.stats.chats, 2);
  assert.deepEqual(d.spoken, FIXTURE_DRAFT_STUDIO.steps.map((s) => spokenHu(s.say)));
});

test("an unusable shortening reply keeps the original script (no crash, the tempo and the 75 s gate still decide)", async () => {
  const long = numberHeavy();
  for (const reply of ["nem JSON", JSON.stringify({ say: ["túl kevés"] }), JSON.stringify({ say: long.steps.map(() => "x") })]) {
    const d = deps([JSON.stringify(long), reply]);
    const r = await makeChapterCodeClip(input(), clipBandFor(6), d, async (_k, _m, b) => mediaId(b));
    assert.ok("clip" in r, reply);
    assert.deepEqual(d.spoken, long.steps.map((s) => spokenHu(s.say)), reply);
  }
});

test("a schema failure no longer hides the say-length problems from the repair round", async () => {
  const bad = structuredClone(FIXTURE_DRAFT_STUDIO) as CodeClipDraft & { steps: Array<{ visual: Record<string, unknown> }> };
  const mistake = bad.steps.findIndex((s) => s.visual.kind === "mistake");
  (bad.steps[mistake].visual as { right: string }).right = "y".repeat(70);
  bad.steps[2].say = `${bad.steps[2].say} ${"Ez fontos.".repeat(5)}`;
  const d = deps([JSON.stringify(bad), JSON.stringify(FIXTURE_DRAFT_STUDIO)]);
  const r = await makeChapterCodeClip(input(), clipBandFor(6), d, async (_k, _m, b) => mediaId(b));
  assert.ok("clip" in r);
  assert.match(d.prompts[1], /3\. lépés szövege legfeljebb 130 karakter/);
  assert.match(d.prompts[1], /A "say" hossza most:/);
});

test("only say-length problems left after the repair rounds → one targeted shortening round, the clip is made", async () => {
  const long = structuredClone(FIXTURE_DRAFT_STUDIO);
  long.steps[2].say = `${long.steps[2].say} Ez nagyon fontos, ezt mindig jegyezd meg jól.`;
  assert.ok(long.steps[2].say.length > 130);
  const d = deps([JSON.stringify(long), JSON.stringify(long), JSON.stringify(long), shortReply]);
  const r = await makeChapterCodeClip(input(), clipBandFor(6), d, async (_k, _m, b) => mediaId(b));
  assert.ok("clip" in r, JSON.stringify("problems" in r ? r.problems : ""));
  assert.equal(d.prompts.length, 4);
  assert.match(d.prompts[3], /legfeljebb 130 karakter/);
  assert.equal(r.stats.chats, 4);
});

test("#754 review: a provider error in the optional shortening call keeps the original script; a full-script reply is accepted", async () => {
  const long = numberHeavy();
  const d = deps([JSON.stringify(long)]);
  const chat = d.chat;
  d.chat = async (s, u) => { if (d.prompts.length >= 1) { d.prompts.push(u); throw new Error("HTTP 503"); } return chat(s, u); };
  const r = await makeChapterCodeClip(input(), clipBandFor(6), d, async (_k, _m, b) => mediaId(b));
  assert.ok("clip" in r, JSON.stringify("problems" in r ? r.problems : ""));
  assert.deepEqual(d.spoken, long.steps.map((s) => spokenHu(s.say)));
  const full = deps([JSON.stringify(long), JSON.stringify(FIXTURE_DRAFT_STUDIO)]);
  const r2 = await makeChapterCodeClip(input(), clipBandFor(6), full, async (_k, _m, b) => mediaId(b));
  assert.ok("clip" in r2);
  assert.deepEqual(full.spoken, FIXTURE_DRAFT_STUDIO.steps.map((s) => spokenHu(s.say)));
});

test("#754 review: the code version is bumped — chapters failed with v1 get a new chance under the fixed generation", () => {
  assert.equal(CODE_CLIP_VERSION, 2);
});

test("#754 review: digits left as digits by spokenHu (7+ digit numbers) still count as spoken length", () => {
  const big = [{ say: "A szám 12345678." }];
  assert.ok(/\d/.test(spokenHu(big[0].say)));
  assert.ok(estimateNarrationMs(big) > 1080 + 78 * spokenHu(big[0].say).length);
});

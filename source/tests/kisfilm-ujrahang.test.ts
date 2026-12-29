import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fusionFixture } from "../shared/fixtures/lesson-fusion";
import { FIXTURE_DRAFT_STUDIO, FIXTURE_SOURCE_STUDIO } from "../shared/fixtures/code-clip";
import { lessonSchema } from "../shared/lesson-schema";
import { clipSource } from "../shared/lesson-clip";
import { clipBandFor } from "../shared/clip-style";
import type { ClipDeps } from "../server/lesson-clips";
import { codeClipCostUsd, makeChapterCodeClip, revoiceCodeClip, revoiceMaxUsd } from "../server/lesson-clips-code";
import { CODE_CLIP_LIMITS } from "../shared/clip-scene";
import { CLIP_SPEECH_ATTEMPTS } from "../server/lesson-clips";
import { mediaId } from "../server/lesson-clip-media";

// KISFILM-AOEDE-UJRAHANG (measured 2026-12-01): 43 backfilled code clips were voiced by the Nova fallback (Gemini 402).
// Re-voicing keeps the stored script and only makes new Gemini/Aoede audio — no text-model call.

function lesson6() {
  const l = fusionFixture();
  l.classroom = 6;
  l.subject = "Matematika";
  const explain = l.sections.flatMap((s) => s.blocks).find((b) => b.kind === "explain")!;
  l.sections[0] = { ...l.sections[0], heading: "Törtek bővítése", blocks: [{ ...explain, text: FIXTURE_SOURCE_STUDIO } as typeof explain] };
  l.sections.splice(1, l.sections.length - 1);
  return lessonSchema.parse(l);
}

function deps(tag: string, speech?: ClipDeps["speech"]): ClipDeps & { chats: number; only: unknown[] } {
  const d = {
    chats: 0,
    only: [] as unknown[],
    chat: async () => { d.chats++; return JSON.stringify(FIXTURE_DRAFT_STUDIO); },
    image: async () => { throw new Error("no image"); },
    check: async () => { throw new Error("no check"); },
    still: async () => { throw new Error("no still"); },
    speech: speech ?? (async (text: string, _voice: unknown, opts?: { only?: string }) => { d.only.push(opts?.only); return Object.assign(Buffer.from(`${tag}:${text}`), { tts: "openrouter-elevenlabs" }); }),
    hear: async (audio: Buffer) => audio.toString().replace(/^[a-z]+:/, ""),
    audioMs: () => 6200,
  } as ClipDeps & { chats: number; only: unknown[] };
  return d;
}

const put = async (_k: string, _m: string, bytes: Buffer) => mediaId(bytes);

async function novaClip() {
  const l = lesson6();
  const input = { title: l.title, subject: l.subject, classroom: 6, heading: l.sections[0].heading, source: clipSource(l, 0)!, animateIndexes: [], lessonId: "lecke-1", sectionIndex: 0 };
  const made = await makeChapterCodeClip(input, clipBandFor(6), deps("nova"), put);
  assert.ok("clip" in made, JSON.stringify((made as { problems?: unknown }).problems));
  return { input, clip: made.clip };
}

test("KISFILM-AOEDE-UJRAHANG: same script, new audio, no text call, every voice request asks only the grade narrator", async () => {
  const { input, clip } = await novaClip();
  const d = deps("aoede");
  const r = await revoiceCodeClip(clip, input, clipBandFor(6), d, put);
  assert.ok("clip" in r, JSON.stringify((r as { problems?: unknown }).problems));
  assert.equal(d.chats, 0);
  assert.equal(r.stats.chats, 0);
  assert.ok(d.only.length >= clip.steps.length && d.only.every((o) => o === "openrouter-elevenlabs"), JSON.stringify(d.only));
  assert.deepEqual(r.clip.steps.map((s) => s.say), clip.steps.map((s) => s.say));
  assert.equal(r.clip.title, clip.title);
  assert.ok(r.clip.steps.every((s, i) => s.audio && s.audio !== clip.steps[i].audio), "every step gets new audio");
});

test("KISFILM-AOEDE-UJRAHANG: a voice failure returns problems (the stored clip stays)", async () => {
  const { input, clip } = await novaClip();
  const r = await revoiceCodeClip(clip, input, clipBandFor(6), deps("x", async () => { throw new Error("openrouter-elevenlabs-hang: HTTP 402"); }), put);
  assert.ok("problems" in r);
  assert.match(r.problems.join(" "), /402/);
});

test("KISFILM-NYELVI: a media-save failure after paid synthesis returns problems WITH the stats (the spend can be booked)", async () => {
  const { input, clip } = await novaClip();
  const r = await revoiceCodeClip(clip, input, clipBandFor(6), deps("aoede"), async () => { throw new Error("db: media full"); });
  assert.ok("problems" in r, "no throw");
  assert.match(r.problems.join(" "), /media full/);
  assert.ok(r.stats.speeches > 0, "the paid speeches are in the stats");
});

test("KISFILM-NYELVI: the audit script rejects a non-finite / negative --cap in every paid mode", () => {
  const src = readFileSync(new URL("../scripts/kisfilm-nyelvi-audit.mts", import.meta.url), "utf8");
  assert.match(src, /!Number\.isFinite\(opt\.cap\) \|\| opt\.cap < 0/);
  assert.ok(src.indexOf("Number.isFinite(opt.cap)") < src.indexOf("if (opt.repairMarks)"), "checked before the first paid mode");
});

test("KISFILM-AOEDE-UJRAHANG: the script filters by --since, works under the clip lock and stops on the first failure", () => {
  const src = readFileSync(new URL("../scripts/kisfilm-ujrahang.mts", import.meta.url), "utf8");
  assert.match(src, /--since/);
  assert.match(src, /dbClipStore\.exclusive/);
  assert.match(src, /revoiceCodeClip\(/);
  assert.match(src, /stoppedBy/);
});

test("#735 review: re-voicing keeps the stored look (band / family / variant) — only the audio changes", async () => {
  const { input, clip } = await novaClip();
  const other = clip.band === "explorer" ? "adventure" : "explorer";
  const r = await revoiceCodeClip(clip, input, other, deps("aoede"), put);
  assert.ok("clip" in r, JSON.stringify((r as { problems?: unknown }).problems));
  assert.equal(r.clip.band, clip.band);
  assert.equal(r.clip.family, clip.family);
  assert.equal(r.clip.variant, clip.variant);
  const src = readFileSync(new URL("../server/lesson-clips-code.ts", import.meta.url), "utf8");
  assert.match(src.slice(src.indexOf("export async function revoiceCodeClip")), /clip\.fallback/, "the stored fallback video is kept");
});

test("#735 review: the cost cap reserves a full re-voice worst case (every step × every speech attempt, the mixed-voice re-record pass, a word-timing call per step)", () => {
  const steps = CODE_CLIP_LIMITS.steps[1];
  // first pass + unifyVoice re-record pass (mixed providers): each step × every attempt, twice; one timing call per step
  const worst = codeClipCostUsd({ chats: 0, speeches: 2 * steps * CLIP_SPEECH_ATTEMPTS, hears: 2 * steps * CLIP_SPEECH_ATTEMPTS, timings: steps });
  assert.ok(revoiceMaxUsd() >= worst, `${revoiceMaxUsd()} < ${worst}`);
  const src = readFileSync(new URL("../scripts/kisfilm-ujrahang.mts", import.meta.url), "utf8");
  assert.match(src, /summary\.totalUsd \+ revoiceMaxUsd\(\) > opt\.cap/);
});

test("#735 review + KISFILM-AKCENTUS-HANGCSERE: the script pins the ElevenLabs narrator and honours the lock-loss signal", () => {
  const src = readFileSync(new URL("../scripts/kisfilm-ujrahang.mts", import.meta.url), "utf8");
  assert.match(src, /REVOICE_PROVIDER = "openrouter-elevenlabs"/);
  assert.match(src, /dbClipStore\.putMedia, REVOICE_PROVIDER\)/);
  assert.match(src, /const remaining = opt\.cap - summary\.totalUsd/);
  assert.match(src, /const reserve = revoiceMaxUsd\(clip\.data\.steps\)/);
  assert.match(src, /if \(remaining < reserve\) return \{ budgetStop: true \}/);
  assert.match(src, /chatBudgetUsd: remaining - reserve, revoiceBudgetUsd: remaining/);
  assert.match(src, /summary\.stoppedBy = `hiba:/);
  const check = src.indexOf("isAccentedHungarianClip(row.voice, clip.data.steps.some");
  assert.ok(check > src.indexOf("dbClipStore.exclusive") && check < src.indexOf("await revoiceCodeClip("));
  assert.doesNotMatch(src, /opt\.(keys|skipFailed|voices)\b/);
  assert.match(src, /exclusive\(async \(signal\)/);
  const upsert = src.indexOf("dbClipStore.upsert");
  assert.ok(src.lastIndexOf(".aborted", upsert) > 0, "check the lock-loss signal before the upsert");
});

test("#918: reserve spoken characters for every attempt, including numeral expansion", () => {
  const steps = Array.from({ length: 10 }, () => ({ say: "a".repeat(140) }));
  assert.ok(revoiceMaxUsd(steps) >= revoiceMaxUsd() + 0.168);
  assert.ok(revoiceMaxUsd([{ say: "120 m" }]) > revoiceMaxUsd([{ say: "abcde" }]));
});

test("#918: no OpenRouter request or media write if only the flat estimate fits", async () => {
  const { input, clip } = await novaClip();
  const d = deps("test");
  const result = await revoiceCodeClip(clip, input, clipBandFor(6),
    { ...d, revoiceBudgetUsd: 0.16, chatBudgetUsd: 0 }, async () => assert.fail("media write"), "openrouter-elevenlabs");
  assert.ok("stopped" in result && result.stopped);
  assert.equal(d.only.length, 0);
  assert.equal(codeClipCostUsd(result.stats), 0);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { fusionFixture } from "../shared/fixtures/lesson-fusion";
import { FIXTURE_DRAFT_STUDIO, FIXTURE_SOURCE_STUDIO } from "../shared/fixtures/code-clip";
import { lessonSchema } from "../shared/lesson-schema";
import { clipSource } from "../shared/lesson-clip";
import { clipBandFor } from "../shared/clip-style";
import { codeClipVariantFor } from "../shared/clip-variants";
import type { CodeClip, CodeClipDraft } from "../shared/clip-scene";
import type { ClipDeps } from "../server/lesson-clips";
import { codeClipCostUsd, revoiceCodeClip, makeChapterCodeClip, type CodeClipInput } from "../server/lesson-clips-code";
import { mediaId } from "../server/lesson-clip-media";

// KISFILM-HOSSZ-UTOLAGOS-ROVIDITES (docs/specs/2026-12-12-kisfilm-hossz-utolagos-rovidites.md): the native re-voice of 12-12 left
// 25 clips at 76–104 s AFTER the paid voice (the stored script is never shortened before the voice). Owner decision: shorten the
// narration and voice the chapter once more.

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

const SUFFIX = " Ez egy hosszabbító mondat.";
function stored(): CodeClipDraft {
  const d = structuredClone(FIXTURE_DRAFT_STUDIO);
  for (const i of [0, 4, 5]) d.steps[i].say += SUFFIX;
  return d;
}
const shortReply = JSON.stringify({ say: FIXTURE_DRAFT_STUDIO.steps.map((s) => s.say) });

/** Re-voice-like deps: `chat` answers the stored script; a step carrying the suffix is 45 s (3 × 45 s > the 110 s cap). */
function deps(alwaysLong = false): ClipDeps & { spoken: string[] } {
  const spoken: string[] = [];
  return {
    spoken,
    chat: async () => JSON.stringify(stored()),
    image: async () => { throw new Error("no image"); },
    check: async () => { throw new Error("no check"); },
    still: async () => { throw new Error("no still"); },
    speech: async (text) => { spoken.push(text); return Object.assign(Buffer.from(`hang:${text}`), { tts: "openai" }); },
    audioMs: (b) => (alwaysLong || b.toString().includes("hosszabbító") ? 45_000 : 6_200),
  };
}

const put = async (_k: string, _m: string, b: Buffer) => mediaId(b);

test("a clip over the 110 s cap after the voice is shortened and voiced ONCE more — the clip is made, both passes are counted", async () => {
  const d = deps();
  const asks: string[] = [];
  const shortenChat = async (_s: string, u: string) => { asks.push(u); return shortReply; };
  const r = await makeChapterCodeClip(input(), clipBandFor(6), d, put, { fitNarration: false, shortenChat });
  assert.ok("clip" in r, JSON.stringify("problems" in r ? r.problems : ""));
  const n = FIXTURE_DRAFT_STUDIO.steps.length;
  assert.equal(asks.length, 1, "one shortening call");
  assert.equal(d.spoken.length, 2 * n, "two voice passes");
  assert.ok(r.stats.speeches >= 2 * n, `speeches=${r.stats.speeches}`);
  assert.ok(r.stats.ms <= 110_000, `ms=${r.stats.ms}`);
  assert.ok(r.clip.steps.every((s) => !s.say.includes("hosszabbító")), "the clip carries the shortened script");
});

test("an unusable shortening keeps the length failure (no second voice pass)", async () => {
  const d = deps();
  const r = await makeChapterCodeClip(input(), clipBandFor(6), d, put, { fitNarration: false, shortenChat: async () => "nem JSON" });
  assert.ok("problems" in r);
  assert.match(r.problems.join(" "), /110 mp/);
  assert.equal(d.spoken.length, FIXTURE_DRAFT_STUDIO.steps.length);
});

test("the retry happens at most once: still too long after shortening → the length failure stands", async () => {
  const d = deps(true);
  let asks = 0;
  const r = await makeChapterCodeClip(input(), clipBandFor(6), d, put, { fitNarration: false, shortenChat: async () => { asks++; return shortReply; } });
  assert.ok("problems" in r);
  assert.match(r.problems.join(" "), /110 mp/);
  assert.equal(asks, 1);
  assert.equal(d.spoken.length, 2 * FIXTURE_DRAFT_STUDIO.steps.length);
});

test("measured 12-12: a rejected shortening gets ONE feedback round with the reason — the second, valid reply is used", async () => {
  const d = deps();
  const asks: string[] = [];
  const shortenChat = async (_s: string, u: string) => { asks.push(u); return asks.length === 1 ? "Here is the shorter script: say: …" : shortReply; };
  const r = await makeChapterCodeClip(input(), clipBandFor(6), d, put, { fitNarration: false, shortenChat });
  assert.ok("clip" in r, JSON.stringify("problems" in r ? r.problems : ""));
  assert.equal(asks.length, 2);
  assert.match(asks[1], /NEM volt elfogadható: formátum/);
});

function meteredRevoice(chatBudgetUsd: number, canRepeatVoice?: (credits: number) => boolean) {
  const band = clipBandFor(6);
  const clip: CodeClip = { ...stored(), v: 3, kind: "code", band, family: "studio", variant: codeClipVariantFor("x", 0, "studio").id };
  let calls = 0;
  const chat: ClipDeps["chat"] = async (_system, _user, report) => {
    calls++;
    report?.(calls === 1 ? 0.04 : 0.06);
    return calls === 1 ? "nem JSON" : shortReply;
  };
  const speech: ClipDeps["speech"] = async (text) => Object.assign(Buffer.from(text), { tts: "gemini", usd: 0.01, credits: 2 });
  return revoiceCodeClip(clip, input(), band, { ...deps(), chatBudgetUsd, canRepeatVoice, chat, speech }, put);
}

test("A két fizetős rövidítés és mindkét hangfelvétel egyszer számít, a helyi vázlat díjmentes", async () => {
  const result = await meteredRevoice(2);
  assert.ok("clip" in result);
  const n = FIXTURE_DRAFT_STUDIO.steps.length;
  assert.equal(result.stats.chats, 2);
  assert.equal(result.stats.chatUsd, 0.1);
  assert.equal(result.stats.speeches, 2 * n);
  assert.equal(result.stats.ttsCredits, 4 * n);
  assert.equal(Math.round(result.stats.ttsUsd! * 100), 2 * n);
  assert.equal(codeClipCostUsd(result.stats), (100 + 24 * n) / 1000);
});

test("A visszajelző kör előtt számít az első hang és a sikertelen rövidítés díja", async () => {
  const n = FIXTURE_DRAFT_STUDIO.steps.length;
  const result = await meteredRevoice(0.48 + n * 0.012 + 0.02);
  assert.ok("problems" in result && result.stopped);
  assert.equal(result.stats.chats, 1);
  assert.equal(result.stats.chatUsd, 0.04);
  assert.equal(result.stats.speeches, n);
  assert.equal(codeClipCostUsd(result.stats), (40 + 12 * n) / 1000);
});

test("Ha a második hangfelvételhez nincs elég kredit, a rövidítő modell sem indul", async () => {
  const n = FIXTURE_DRAFT_STUDIO.steps.length;
  const result = await meteredRevoice(2, (credits) => { assert.equal(credits, 2 * n); return false; });
  assert.ok("problems" in result && result.stopped);
  assert.equal(result.stats.chats, 0);
  assert.equal(result.stats.ttsCredits, 2 * n);
});

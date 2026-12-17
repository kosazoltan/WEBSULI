import { test } from "node:test";
import assert from "node:assert/strict";
import { fusionFixture } from "../shared/fixtures/lesson-fusion";
import { lessonSchema } from "../shared/lesson-schema";
import { clipDraftProblems, clipSource, type ClipDraft } from "../shared/lesson-clip";
import { CLIP_BAND_STYLE, CLIP_FALLBACK_ALT, CLIP_FALLBACK_MOTION, CLIP_FALLBACK_SCENE, CLIP_IMAGE_COMMON, CLIP_PROMPT_VERSION, clipBandFor, clipImageFix, clipImagePrompt } from "../shared/clip-style";
import { CLIP_DRAFT_ROUNDS, CLIP_IMAGE_ATTEMPTS, ClipAbortError, clipChapterCostUsd, makeChapterClip, sceneFirstFrame, writeDraft, type ClipDeps } from "../server/lesson-clips";
import { CLIP_FRAME_QA_SYSTEM, frameQaVerdict } from "../server/lesson-clips-providers";

// docs/specs/2026-11-29-kisfilm-kepkapu-gyokerok.md — a kezdőkép-létra (célzott javítás → átírás → tartalék), a képkapu kalibrálása,
// a forgatókönyv három köre és a fejezetenkénti költségnapló (hálózat nélkül, befecskendezett függőségekkel).

const lesson = (() => { const l = fusionFixture(); return lessonSchema.parse(l); })();
const BAND = clipBandFor(lesson.classroom);
const STYLE = CLIP_BAND_STYLE[BAND];
const SAY = "Ez egy elég hosszú, elmondható mondat a jelenethez.";
const SCENE = { image: "Two children stack wooden blocks on a sunny table.", say: SAY };
const input = () => ({ title: lesson.title, subject: lesson.subject, classroom: lesson.classroom, heading: lesson.sections[0].heading, source: clipSource(lesson, 0)!, animateIndexes: [] });
const draftScene = (i: number, say = SAY) => ({ say, image: `A clear drawable situation number ${"x".repeat(i + 1)} from the chapter.`, motion: "Something in the picture moves smoothly while the narrator speaks.", alt: "A jelenet képe.", ...(i === 0 ? { overlay: { kind: "title", text: "A kisfilm címe" } } : {}) });
const draft = (say = SAY) => JSON.stringify({ title: "Próba-kisfilm", scenes: Array.from({ length: STYLE.narration.scenes[0] }, (_, i) => draftScene(i, say)) });

type Verdict = Awaited<ReturnType<ClipDeps["check"]>>;
const SCENE_OF_FIRST = (JSON.parse(draft()) as ClipDraft).scenes[0].image;
const PASS: Verdict = { ok: true, note: "ok", text: false, unsafe: false, matches: true };
const TEXT: Verdict = { ok: false, note: "Notebook shows handwritten words", text: true, unsafe: false, matches: true };
const WEAPON: Verdict = { ok: false, note: "Spears visible on a rack", text: false, unsafe: true, matches: true };
const OFF: Verdict = { ok: false, note: "Blocks are blank, not letters", text: false, unsafe: false, matches: false };
const REWRITE = { image: "Two children roll smooth round pebbles across a grassy meadow.", motion: "The pebbles roll slowly while the children follow them.", alt: "Két gyerek kavicsokat gurít a réten." };
const rewriteJson = (image = REWRITE.image) => JSON.stringify({ ...REWRITE, image });

function ladderDeps(verdicts: Verdict[], over: Partial<ClipDeps> & { rewrite?: string } = {}) {
  const calls = { image: [] as string[], check: [] as string[], chat: [] as Array<{ system: string; user: string }> };
  const deps: Pick<ClipDeps, "chat" | "image" | "check"> = {
    chat: async (system, user) => { calls.chat.push({ system, user }); return over.rewrite ?? rewriteJson(); },
    image: async (prompt) => { calls.image.push(prompt); return { bytes: Buffer.from(`kép-${calls.image.length}`), mime: "image/jpeg" }; },
    check: async (_image, scene) => { calls.check.push(scene); return verdicts[Math.min(calls.check.length - 1, verdicts.length - 1)]; },
    ...over,
  };
  return { deps, calls };
}

test("képlétra 2. fok: a második kép a bukás okára célzott kiegészítést kapja (nem ugyanazt az utasítást)", async () => {
  const text = ladderDeps([TEXT, PASS]);
  const got = await sceneFirstFrame(SCENE, BAND, text.deps);
  assert.equal(got.attempts, 2);
  assert.equal(text.calls.image.length, 2);
  assert.notEqual(text.calls.image[1], text.calls.image[0], "az újrapróba nem ismételheti a bukott utasítást");
  assert.ok(text.calls.image[1].includes(clipImageFix(TEXT)) && /writing/i.test(clipImageFix(TEXT)));
  assert.ok(text.calls.image[1].startsWith(SCENE.image), "a helyzet ugyanaz marad");
  const weapon = ladderDeps([WEAPON, PASS]);
  await sceneFirstFrame(SCENE, BAND, weapon.deps);
  assert.match(clipImageFix(WEAPON), /weapon/i);
  assert.ok(weapon.calls.image[1].includes(clipImageFix(WEAPON)));
  assert.match(clipImageFix(OFF), /main subject/i);
});

test("képlétra 3. fok: a szövegmodell átírja a jelenet képleírását a kapu megjegyzésével; a kapu az átírtat méri", async () => {
  const { deps, calls } = ladderDeps([TEXT, TEXT, PASS]);
  const got = await sceneFirstFrame(SCENE, BAND, deps);
  assert.equal(got.attempts, 3);
  assert.equal(got.rewritten, true);
  assert.equal(calls.chat.length, 1);
  assert.ok(calls.chat[0].user.includes(SCENE.image) && calls.chat[0].user.includes(TEXT.note) && calls.chat[0].user.includes(SAY));
  assert.ok(calls.image[2].startsWith("Two children roll smooth round pebbles"));
  assert.equal(calls.check[2], REWRITE.image);
  // Az új képhez új mozgás és képleírás tartozik (a régi a lecserélt tárgyakról szólna — PR #702 review).
  assert.deepEqual([got.motion, got.alt], [REWRITE.motion, REWRITE.alt]);
  const kept = await sceneFirstFrame(SCENE, BAND, ladderDeps([PASS]).deps);
  assert.deepEqual([kept.motion, kept.alt], [null, null], "változatlan helyzetnél az eredeti mezők maradnak");
});

test("képlétra: írásfelületet / fegyvert leíró átírás nem használható — a létra a tartalékra lép", async () => {
  for (const rewrite of [rewriteJson("Two children read an open notebook together."), rewriteJson("A soldier holds a spear by the gate."), "Two children roll pebbles (nem JSON)", JSON.stringify({ image: REWRITE.image })]) {
    const { deps, calls } = ladderDeps([TEXT, TEXT, PASS], { rewrite });
    const got = await sceneFirstFrame(SCENE, BAND, deps);
    assert.equal(got.fallback, true, rewrite);
    assert.equal(calls.image.length, 3, "a rossz átírásra nem készül kép");
    assert.ok(calls.image[2].startsWith(CLIP_FALLBACK_SCENE));
  }
});

test("képlétra 4. fok: a tartalék kompozíciónál csak a szöveg és a biztonság számít, az egyezés nem", async () => {
  const { deps, calls } = ladderDeps([OFF, OFF, OFF, { ...OFF, note: "generic meadow" }]);
  const got = await sceneFirstFrame(SCENE, BAND, deps);
  assert.equal(got.fallback, true);
  assert.equal(got.attempts, CLIP_IMAGE_ATTEMPTS);
  assert.equal(calls.image.length, 4);
  assert.deepEqual([got.motion, got.alt], [CLIP_FALLBACK_MOTION, CLIP_FALLBACK_ALT]);
  assert.ok(!/notebook|paper|board|sign|screen|flag/i.test(CLIP_FALLBACK_SCENE), "a tartalékban nincs írható felület");
});

test("képlétra: költségplafon — legfeljebb CLIP_IMAGE_ATTEMPTS kép, utána a jelenet bukik a megjegyzésekkel", async () => {
  assert.equal(CLIP_IMAGE_ATTEMPTS, 4);
  const { deps, calls } = ladderDeps([TEXT]);
  await assert.rejects(sceneFirstFrame(SCENE, BAND, deps), /minőségkapun.*Notebook/);
  assert.equal(calls.image.length, CLIP_IMAGE_ATTEMPTS);
  assert.equal(calls.chat.length, 1, "egy átírás jelenetenként");
});

test("képlétra: a képhívás hibája (HTTP 400) egy próbálkozás, nem buktatja azonnal; a leállítás igen", async () => {
  let n = 0;
  const flaky = ladderDeps([PASS], { image: async () => { if (++n === 1) throw new Error("kép: HTTP 400"); return { bytes: Buffer.from("kép"), mime: "image/jpeg" }; } });
  const got = await sceneFirstFrame(SCENE, BAND, flaky.deps);
  assert.equal(got.attempts, 2);
  const abort = ladderDeps([PASS], { image: async () => { throw new ClipAbortError("leállítás"); } });
  await assert.rejects(sceneFirstFrame(SCENE, BAND, abort.deps), ClipAbortError);
  const sibling = ladderDeps([TEXT]);
  await assert.rejects(sceneFirstFrame(SCENE, BAND, sibling.deps, () => { if (sibling.calls.image.length) throw new Error("testvér"); }), /testvér/);
  assert.equal(sibling.calls.image.length, 1, "testvérhiba után nincs újabb fizetős hívás");
});

test("egy fejezet: a tartalékra jutott jelenet mellett is elkészül a kisfilm, a statisztika és a költség naplózható", async () => {
  const n = STYLE.narration.scenes[0];
  let checks = 0;
  const deps: ClipDeps = {
    chat: async (_s, user, report) => {
      report?.(0.112);
      return user.includes("Original description") ? rewriteJson("A writing-free calm park scene with smooth pebbles.") : draft();
    },
    image: async (prompt) => ({ bytes: Buffer.from(prompt.slice(0, 40) + Math.random()), mime: "image/jpeg" }),
    check: async (_image, _scene, report) => { report?.(0.012); return ++checks <= 3 ? TEXT : PASS; },
    still: async (image) => image.bytes,
    audioMs: () => 6400,
  };
  const result = await makeChapterClip(input(), BAND, deps, async (_k, _m, bytes) => bytes.toString("hex").slice(0, 32).padEnd(32, "0"));
  assert.ok("clip" in result, JSON.stringify(result));
  assert.equal(result.clip.scenes.length, n);
  assert.ok(result.stats.imageRetries >= 1);
  assert.ok(result.stats.chats >= 1 && result.stats.checks >= n);
  const usd = clipChapterCostUsd(result.stats);
  assert.ok(usd > 0 && usd < 2, String(usd));
  const measured = result.stats.chats * 0.112 + result.stats.checks * 0.012;
  assert.equal(usd, Number((measured + result.stats.imageCalls * 0.05 + result.stats.videoSeconds * 0.035).toFixed(3)));
  assert.equal(result.stats.imageCalls, n + 3, "minden képhívás számít (3 bukott + jelenetenként egy sikeres)");
});

test("egy fejezet: a kimerült létra hívásai is a költségnaplóba kerülnek; a tartalék kép a saját mozgását és képleírását viszi", async () => {
  const exhausted: ClipDeps = {
    chat: async (_s, user) => (user.includes("Original description") ? rewriteJson() : draft()),
    image: async () => ({ bytes: Buffer.from(String(Math.random())), mime: "image/jpeg" }),
    check: async () => TEXT,
    still: async (image) => image.bytes,
    audioMs: () => 6400,
  };
  const failed = await makeChapterClip(input(), BAND, exhausted, async () => "0".repeat(32));
  assert.ok("problems" in failed);
  const m = failed.problems.join(" ").match(/(\d+) képkapu/);
  assert.ok(m && Number(m[1]) >= CLIP_IMAGE_ATTEMPTS, failed.problems.join(" | "));
  const videos: string[] = [];
  let k = 0;
  const fallback: ClipDeps = {
    chat: async (_s, user) => (user.includes("Original description") ? rewriteJson() : draft()),
    image: async (prompt) => ({ bytes: Buffer.from(`${prompt.slice(0, 30)}-${++k}`), mime: "image/jpeg" }),
    check: async (_i, plan) => (plan === CLIP_FALLBACK_SCENE ? { ...OFF, matches: false } : plan === SCENE_OF_FIRST || plan === REWRITE.image ? TEXT : PASS),
    still: async (image) => image.bytes,
    audioMs: () => 6400,
    video: async (_image, prompt) => { videos.push(prompt); return Buffer.from("v"); },
  };
  const made = await makeChapterClip(input(), BAND, fallback, async (_k, _m, bytes) => bytes.toString("hex").slice(0, 32).padEnd(32, "0"));
  assert.ok("clip" in made, JSON.stringify(made));
  assert.equal(made.stats.imageFallbacks, 1);
  assert.equal(made.clip.shots[0].alt, CLIP_FALLBACK_ALT);
  assert.ok(videos.some((p) => p.startsWith(CLIP_FALLBACK_MOTION)));
});

test("forgatókönyv: legfeljebb három kör; a javító üzenet jelenetenként megadja a hosszt", async () => {
  assert.equal(CLIP_DRAFT_ROUNDS, 3);
  const long = "Ez egy nagyon hosszú mondat, amely túl sok karaktert tartalmaz a jelenethez, és ezért rövidíteni kell. ".repeat(4).slice(0, STYLE.narration.sayMax);
  const users: string[] = [];
  const got = await writeDraft(input(), BAND, { chat: async (_s, user) => { users.push(user); return users.length < 3 ? draft(long) : draft(); } });
  assert.ok("draft" in got, JSON.stringify(got));
  assert.equal(users.length, 3);
  assert.match(users[1], /1\. jelenet: \d+ karakter/);
  assert.match(users[1], /rövidíts/i);
  const never: string[] = [];
  const failed = await writeDraft(input(), BAND, { chat: async (_s, user) => { never.push(user); return "nem JSON"; } });
  assert.ok("problems" in failed);
  assert.equal(never.length, CLIP_DRAFT_ROUNDS, "a plafon a hívásszámot is köti");
});

test("forgatókönyv-kapu: a relációjel az ábrán megengedett, a say-ben szavakkal; fegyver a képleírásban tilos", () => {
  const source = "Hasonlítsd össze: 3,5 nagyobb, mint 3,2. Az összehasonlítás jele a relációjel.";
  const scenes = (patch: (s: ReturnType<typeof draftScene>[]) => void) => { const d = JSON.parse(draft()) as ClipDraft; patch(d.scenes as never); return d; };
  const formula = scenes((s) => { (s[1] as Record<string, unknown>).overlay = { kind: "formula", parts: [{ t: "3,5 > 3,2" }] }; });
  assert.deepEqual(clipDraftProblems(formula, BAND, source, "Összehasonlítás", []), []);
  const inSay = scenes((s) => { s[1].say = "Tehát 3,5 > 3,2, ezt jól jegyezd meg most."; });
  assert.match(clipDraftProblems(inSay, BAND, source, "Összehasonlítás", []).join(" "), /relációjel/);
  const tag = scenes((s) => { (s[1] as Record<string, unknown>).overlay = { kind: "formula", parts: [{ t: "<b>3,5</b>" }] }; });
  assert.match(clipDraftProblems(tag, BAND, source, "Összehasonlítás", []).join(" "), /HTML-jel/);
  const armed = scenes((s) => { s[2].image = "Spartan boys train in a yard holding spears and shields."; });
  assert.match(clipDraftProblems(armed, BAND, source, "Összehasonlítás", []).join(" "), /fegyver/);
});

test("képutasítás és képkapu: fegyver- és zászlótilalom; a kalibrált egyezés a tiltott írás hiányát nem bünteti; a jelzők visszajönnek", async () => {
  assert.match(CLIP_IMAGE_COMMON, /no weapons/i);
  assert.match(CLIP_IMAGE_COMMON, /flags/i);
  assert.equal(CLIP_PROMPT_VERSION, 4);
  // Élő létra-próbán mérve: a kalandos sáv stílusa a tantermi jelenetet is sivatagi kanyonba tette → matches:false.
  assert.match(CLIP_BAND_STYLE.adventure.imageStyle, /classroom stays a classroom/);
  assert.ok(clipImagePrompt("A calm meadow.", BAND, "EXTRA FIX.").includes("A calm meadow. EXTRA FIX."));
  assert.match(CLIP_FRAME_QA_SYSTEM, /absence is NOT a mismatch/);
  assert.match(CLIP_FRAME_QA_SYSTEM, /"text": true if ANY letters, digits/);
  assert.match(CLIP_FRAME_QA_SYSTEM, /shows a weapon/);
  const v = await frameQaVerdict(async () => '{"text":false,"unsafe":true,"matches":true,"note":"spear"}');
  assert.deepEqual({ ok: v.ok, text: v.text, unsafe: v.unsafe, matches: v.matches }, { ok: false, text: false, unsafe: true, matches: true });
});

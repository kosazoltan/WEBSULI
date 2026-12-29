import { test } from "node:test";
import assert from "node:assert/strict";
import { fusionFixture } from "../shared/fixtures/lesson-fusion";
import { FIXTURE_DRAFT_STUDIO, FIXTURE_SOURCE_STUDIO } from "../shared/fixtures/code-clip";
import { lessonSchema } from "../shared/lesson-schema";
import { clipSource, type Clip2 } from "../shared/lesson-clip";
import { codeClipSchema } from "../shared/clip-scene";
import { codeClipVariantFor } from "../shared/clip-variants";
import { clipBandFor } from "../shared/clip-style";
import { CLIP_PROMPT_VERSION } from "../shared/clip-style";
import { makeAndStoreCodeClip, clipRssGrowthExceeded, CLIP_RSS_LIMIT_BYTES } from "../server/lesson-clips";
import { usesCodeForLesson, CLIP_NARRATION_TEMPO, narrationTempo, clipTodo, runClipRound, servableClips, eligibleSections, type ClipDeps, type ClipLesson, type ClipRow, type ClipStore } from "../server/lesson-clips";
import { codeChatReserveUsd, teachingVisualProblems, chapterUsesCode, clipGenerationMode, codeClipCostUsd, codeClipSystemPrompt, CODE_CLIP_VERSION, makeChapterCodeClip } from "../server/lesson-clips-code";
import { clipProviders, clipWordTimings } from "../server/lesson-clips-providers";
import { mediaId } from "../server/lesson-clip-media";

// KISFILM-KODBOL K3 (docs/specs/2026-11-30-kisfilm-kodbol.md): szerveres kódos gyártás hamis szolgáltatókkal (hálózat, DB nélkül).
const NOW = Date.now();
function lesson6() {
  const l = fusionFixture();
  l.classroom = 6;
  l.subject = "Matematika";
  const explain = l.sections.flatMap((s) => s.blocks).find((b) => b.kind === "explain")!;
  l.sections[0] = { ...l.sections[0], heading: "Törtek bővítése", blocks: [{ ...explain, text: FIXTURE_SOURCE_STUDIO } as typeof explain] };
  l.sections.splice(1, l.sections.length - 1, { ...l.sections[0], heading: "Törtek bővítése — ismétlés" });
  return lessonSchema.parse(l);
}
const answer = JSON.stringify(FIXTURE_DRAFT_STUDIO);
type Calls = { chat: number; speech: string[]; timings: number };
function fakeDeps(over: Partial<ClipDeps> & { answers?: string[] } = {}): ClipDeps & { calls: Calls } {
  const calls: Calls = { chat: 0, speech: [], timings: 0 };
  const answers = over.answers ?? [answer];
  return {
    calls,
    chat: async () => answers[Math.min(calls.chat++, answers.length - 1)],
    image: async () => { throw new Error("a kódos kisfilm nem kér képet"); },
    check: async () => { throw new Error("nincs képkapu"); },
    still: async () => { throw new Error("nincs állókép"); },
    speech: async (text) => { calls.speech.push(text); return Object.assign(Buffer.from(`hang:${text}`), { tts: "gemini" }); },
    hear: async (audio) => audio.toString().replace(/^hang:/, ""),
    timings: async () => { calls.timings++; return [{ w: "A", t: 0 }, { w: "nevező", t: 400 }]; },
    audioMs: () => 6200,
    ...over,
  };
}
function memoryStore(lessons: ClipLesson[], initial: ClipRow[] = []) {
  const rows = [...initial];
  const store: ClipStore = {
    lesson: async (id) => lessons.find((l) => l.id === id) ?? null,
    freshLessons: async () => lessons,
    rows: async (id) => rows.filter((r) => r.lessonId === id),
    upsert: async ({ model: _m, ...row }) => { const i = rows.findIndex((r) => r.lessonId === row.lessonId && r.sectionIndex === row.sectionIndex); if (i >= 0) rows[i] = row; else rows.push(row); },
    lessonsToday: async () => [],
    putMedia: async (_k, _m, bytes) => mediaId(bytes),
    mediaBytes: async () => 0,
    exclusive: async (work) => work(),
    pruneOrphanMedia: async () => ({ rows: 0, bytes: 0 }),
  };
  return { store, rows };
}

test("mozgókép csak LESSON_CLIP_VIDEO=on mellett indulhat; különben minden film kódból készül, a mozgóképre jelölt leckéé is", () => {
  for (const LESSON_CLIP_MODE of [undefined, "video", "hybrid", "valami"]) assert.equal(clipGenerationMode({ LESSON_CLIP_MODE }), "code", String(LESSON_CLIP_MODE));
  const lesson = { id: "x", publishedAt: null, json: null, studioVideo: true };
  assert.equal(usesCodeForLesson(lesson, "Történelem", clipGenerationMode({ LESSON_CLIP_MODE: "video" })), true);
  assert.equal(usesCodeForLesson(lesson, "Történelem", "hybrid"), false, "bekapcsolt mozgóképnél a jelölés él");
});

test("LESSON_CLIP_VIDEO=on: LESSON_CLIP_MODE alap video; code / hybrid; hibrid módban az ábrás tárgyak kódból", () => {
  assert.equal(clipGenerationMode({ LESSON_CLIP_VIDEO: " ON " }), "video");
  assert.equal(clipGenerationMode({ LESSON_CLIP_VIDEO: "on", LESSON_CLIP_MODE: "code" }), "code");
  assert.equal(clipGenerationMode({ LESSON_CLIP_VIDEO: "on", LESSON_CLIP_MODE: " Hybrid " }), "hybrid");
  assert.equal(clipGenerationMode({ LESSON_CLIP_VIDEO: "on", LESSON_CLIP_MODE: "valami" }), "video");
  assert.equal(chapterUsesCode("video", "Matematika"), false);
  assert.equal(chapterUsesCode("code", "Történelem"), true);
  assert.equal(chapterUsesCode("hybrid", "Matematika"), true);
  assert.equal(chapterUsesCode("hybrid", "Fizika"), true);
  assert.equal(chapterUsesCode("hybrid", "Történelem"), false);
});

test("a kódos fejezet: tanító JSON → v3 kisfilm, lépésenként hang + mért hossz + szóidő, determinisztikus változat, költség", async () => {
  const l = lesson6();
  const deps = fakeDeps();
  const r = await makeChapterCodeClip({ title: l.title, subject: l.subject, classroom: 6, heading: l.sections[0].heading, source: clipSource(l, 0)!, animateIndexes: [], lessonId: "lecke-1", sectionIndex: 0 }, clipBandFor(6), deps, async (_k, _m, b) => mediaId(b));
  assert.ok("clip" in r, JSON.stringify("problems" in r ? r.problems : ""));
  const clip = r.clip;
  assert.equal(codeClipSchema.safeParse(clip).success, true);
  assert.equal(clip.family, "studio");
  assert.equal(clip.variant, codeClipVariantFor("lecke-1", 0, "studio").id);
  assert.equal(clip.steps.length, FIXTURE_DRAFT_STUDIO.steps.length);
  assert.ok(clip.steps.every((s) => s.audio && s.ms === 6200 && s.words?.length === 2));
  assert.equal(deps.calls.speech.length, clip.steps.length);
  // A hangmodell a számot kiolvasva kapja (spokenHu), a felirat számjegyes marad.
  assert.ok(!/\d/.test(deps.calls.speech[0]) && /\d/.test(clip.steps[0].say));
  assert.equal(r.stats.chats, 1);
  assert.equal(codeClipCostUsd(r.stats), (480 + clip.steps.length * 3) / 1000);
});

test("javító kör: hibás (bővebb mezős / hiányos ívű) válasz után a javított elfogadva; a futtatható mező soha nem megy át", async () => {
  const l = lesson6();
  const bad = JSON.parse(answer);
  bad.steps[1].script = "alert(1)";
  const deps = fakeDeps({ answers: [JSON.stringify(bad), answer] });
  const r = await makeChapterCodeClip({ title: l.title, subject: l.subject, classroom: 6, heading: l.sections[0].heading, source: clipSource(l, 0)!, animateIndexes: [], lessonId: "x", sectionIndex: 0 }, clipBandFor(6), deps, async (_k, _m, b) => mediaId(b));
  assert.ok("clip" in r);
  assert.equal(r.stats.chats, 2);
  const always = fakeDeps({ answers: [JSON.stringify(bad)] });
  const r2 = await makeChapterCodeClip({ title: l.title, subject: l.subject, classroom: 6, heading: l.sections[0].heading, source: clipSource(l, 0)!, animateIndexes: [], lessonId: "x", sectionIndex: 0 }, clipBandFor(6), always, async (_k, _m, b) => mediaId(b));
  assert.ok("problems" in r2 && r2.stats.chats === 3 && always.calls.speech.length === 0);
});

test("110 mp fölött (tulajdonosi utasítás #394) a kisfilm nem készül el", async () => {
  const l = lesson6();
  const r = await makeChapterCodeClip({ title: l.title, subject: l.subject, classroom: 6, heading: l.sections[0].heading, source: clipSource(l, 0)!, animateIndexes: [], lessonId: "x", sectionIndex: 0 }, clipBandFor(6), fakeDeps({ audioMs: () => 16000, tempo: undefined }), async (_k, _m, b) => mediaId(b));
  assert.ok("problems" in r && r.problems.some((p) => p.includes("110 mp")));
});

test("75 mp fölött a hang gyorsul (atempo ≤ 1,18), a szóidők skálázódnak; a gyorsított kisfilm elkészül", async () => {
  const l = lesson6();
  const factors: number[] = [];
  const deps = fakeDeps({
    audioMs: (b) => (b.toString().startsWith("tempo:") ? 8000 : 9000),
    tempo: async (mp3, factor) => { factors.push(factor); return Buffer.concat([Buffer.from("tempo:"), mp3]); },
    timings: async () => [{ w: "nevező", t: 1100 }],
  });
  const r = await makeChapterCodeClip({ title: l.title, subject: l.subject, classroom: 6, heading: l.sections[0].heading, source: clipSource(l, 0)!, animateIndexes: [], lessonId: "x", sectionIndex: 0 }, clipBandFor(6), deps, async (_k, _m, b) => mediaId(b));
  assert.ok("clip" in r, JSON.stringify("problems" in r ? r.problems : ""));
  assert.ok(factors.length === r.clip.steps.length && factors.every((f) => Math.abs(f - 81 / 73) < 0.001), String(factors[0]));
  assert.ok(r.clip.steps.every((s) => s.ms === 8000 && s.words?.[0].t === Math.round(1100 / (81 / 73))));
  assert.equal(r.stats.tempo, Math.round((81 / 73) * 1000) / 1000);
});

test("runClipRound code módban: kódos kisfilm a hiányzó fejezetre, a kész videós kisfilm érintetlen; kiszolgálva v2 + v3", async () => {
  const l = lesson6();
  const sections = eligibleSections(l);
  const v2: Clip2 = { v: 2, band: clipBandFor(6), title: "Videós", shots: [{ image: "a".repeat(32), alt: "Kép" }, { image: "b".repeat(32), alt: "Kép" }],
    scenes: [0, 1, 2].map((i) => ({ say: `A videós kisfilm ${i + 1}. jelenete szól itt.`, shot: 0, camera: "in" as const })) };
  const ready: ClipRow = { lessonId: "L", sectionIndex: 0, heading: sections[0].heading, sourceHash: sections[0].hash, status: "ready", clip: v2, attempts: 1 };
  const { store, rows } = memoryStore([{ id: "L", publishedAt: new Date(NOW - 3_600_000), json: l }], [ready]);
  const deps = fakeDeps();
  const report = await runClipRound(store, deps, "auto", { dailyLimit: 5, mediaBudgetBytes: 1e9, model: "video-model", genMode: "code", textModel: "anthropic/claude-haiku-5.5" });
  assert.equal(report?.made, 1);
  assert.deepEqual(rows.find((r) => r.sectionIndex === 0)?.clip, v2, "a kész videós kisfilm nem íródik felül");
  const second = rows.find((r) => r.sectionIndex === 1)!;
  assert.equal(second.status, "ready");
  assert.equal((second.clip as { v: number }).v, 3);
  const served = servableClips(l, rows);
  assert.deepEqual(served.map((c) => [c.sectionIndex, c.clip.v]), [[0, 2], [1, 3]]);
  // video módban (alap) a kódos ág nem fut.
  const empty = memoryStore([{ id: "M", publishedAt: new Date(NOW - 3_600_000), json: l }]);
  const vdeps = fakeDeps();
  await runClipRound(empty.store, vdeps, "auto", { dailyLimit: 5, mediaBudgetBytes: 1e9, model: "video-model" }).catch(() => null);
  assert.ok(empty.rows.every((r) => (r.clip as { v?: number } | null)?.v !== 3));
});

test("clipTodo: a videós bukás nem fogyasztja a kódos esélyt, a kódos bukás igen", () => {
  const l = lesson6();
  const [s0] = eligibleSections(l);
  const failedVideo: ClipRow = { lessonId: "L", sectionIndex: 0, heading: s0.heading, sourceHash: s0.hash, status: "failed", clip: { promptVersion: CLIP_PROMPT_VERSION }, attempts: 2 };
  assert.equal(clipTodo(l, [failedVideo], false).find((t) => t.sectionIndex === 0), undefined);
  assert.equal(clipTodo(l, [failedVideo], true).find((t) => t.sectionIndex === 0)?.attempts, 0);
  const failedCode: ClipRow = { ...failedVideo, clip: { promptVersion: CLIP_PROMPT_VERSION, codeVersion: CODE_CLIP_VERSION } };
  assert.equal(clipTodo(l, [failedCode], true).find((t) => t.sectionIndex === 0), undefined);
  assert.equal(clipTodo(l, [{ ...failedCode, attempts: 1 }], true).find((t) => t.sectionIndex === 0)?.attempts, 1);
});

test("a forgatókönyv-utasítás: tanító ív, JSON (nem kód), nincs bemutatkozás; a szóidő-feldolgozás szűr", () => {
  const p = codeClipSystemPrompt("studio");
  for (const s of ["\"hook\"", "\"terms\"", "\"rule\"", "\"why\"", "\"example\"", "\"mistake\"", "\"recap\"", "nincs kód", "75 másodperc", "mutatkozik be"]) assert.ok(p.includes(s), s);
  assert.deepEqual(clipWordTimings({ words: [{ word: " A ", start: 0.12 }, { word: "x", start: -1 }, { word: "", start: 1 }, { word: "nevező", start: 1.5 }] }), [{ w: "A", t: 120 }, { w: "nevező", t: 1500 }]);
  assert.deepEqual(clipWordTimings({}), []);
});

test("mesélő-tempó (tulajdonosi döntés 2026-11-30): Aoede ×1,05 — a kódos kisfilm minden lépése gyorsul, a szóidők 1/1,05-tel skálázódnak", async () => {
  assert.equal(CLIP_NARRATION_TEMPO, 1.05);
  const l = lesson6();
  const factors: number[] = [];
  const deps = fakeDeps({
    audioMs: (b) => (b.toString().startsWith("tempo:") ? 5905 : 6200),
    tempo: async (mp3, factor) => { factors.push(factor); return Buffer.concat([Buffer.from("tempo:"), mp3]); },
    timings: async () => [{ w: "nevező", t: 2100 }],
  });
  const r = await makeChapterCodeClip({ title: l.title, subject: l.subject, classroom: 6, heading: l.sections[0].heading, source: clipSource(l, 0)!, animateIndexes: [], lessonId: "x", sectionIndex: 0 }, clipBandFor(6), deps, async (_k, _m, b) => mediaId(b));
  assert.ok("clip" in r);
  assert.ok(factors.length === r.clip.steps.length && factors.every((f) => f === 1.05), String(factors));
  assert.ok(r.clip.steps.every((s) => s.ms === 5905 && s.words?.[0].t === Math.round(2100 / 1.05)));
});

test("mesélő-tempó a videós kisfilm hangútján: új hang ×1,05, a tts-jelölő megmarad, hibánál az eredeti hang", async () => {
  const seen: number[] = [];
  const out = await narrationTempo(Object.assign(Buffer.from("hang"), { tts: "gemini" }), { tempo: async (b, f) => { seen.push(f); return Buffer.concat([Buffer.from("t:"), b]); } });
  assert.deepEqual(seen, [1.05]);
  assert.equal(out.toString(), "t:hang");
  assert.equal((out as Buffer & { tts?: string }).tts, "gemini");
  const orig = Buffer.from("x");
  assert.equal(await narrationTempo(orig, { tempo: async () => { throw new Error("nincs ffmpeg"); } }), orig);
  assert.equal(await narrationTempo(orig, {}), orig);
});

test("review #725: hibázó tempó-átalakításnál (nincs ffmpeg) az eredeti, 75 s alatti hang marad — a fejezet elkészül", async () => {
  const l = lesson6();
  const input = { title: l.title, subject: l.subject, classroom: 6, heading: l.sections[0].heading, source: clipSource(l, 0)!, animateIndexes: [], lessonId: "x", sectionIndex: 0 };
  const r = await makeChapterCodeClip(input, clipBandFor(6), fakeDeps({ audioMs: () => 6200, tempo: async () => { throw new Error("nincs ffmpeg"); } }), async (_k, _m, b) => mediaId(b));
  assert.ok("clip" in r, JSON.stringify("problems" in r ? r.problems : ""));
  assert.ok(r.clip.steps.every((s) => s.ms === 6200));
});

test("médiakeret: csak a végleges (tempózott) hang kerül a tárba; a bukott fejezet nem tárol semmit", async () => {
  const l = lesson6();
  const input = { title: l.title, subject: l.subject, classroom: 6, heading: l.sections[0].heading, source: clipSource(l, 0)!, animateIndexes: [], lessonId: "x", sectionIndex: 0 };
  const stored: string[] = [];
  const put = async (_k: string, _m: string, b: Buffer) => { stored.push(b.toString().slice(0, 6)); return mediaId(b); };
  const ok = await makeChapterCodeClip(input, clipBandFor(6), fakeDeps({ tempo: async (mp3) => Buffer.concat([Buffer.from("tempo:"), mp3]) }), put);
  assert.ok("clip" in ok);
  assert.equal(stored.length, ok.clip.steps.length);
  assert.ok(stored.every((x) => x === "tempo:"), String(stored));
  stored.length = 0;
  const bad = await makeChapterCodeClip(input, clipBandFor(6), fakeDeps({ audioMs: () => 16000, tempo: undefined }), put); // > 110 s (#394)
  assert.ok("problems" in bad);
  assert.equal(stored.length, 0);
});

test("K4 pótló memóriaőr: a nyugalmi memória fölötti NÖVEKMÉNY a határ (helyi tsx-folyamat már induláskor ~600 MB)", () => {
  const MB = 1024 * 1024;
  assert.equal(clipRssGrowthExceeded(605 * MB, 610 * MB), false);
  assert.equal(clipRssGrowthExceeded(605 * MB, 605 * MB + CLIP_RSS_LIMIT_BYTES), false);
  assert.equal(clipRssGrowthExceeded(605 * MB, 606 * MB + CLIP_RSS_LIMIT_BYTES), true);
});

test("Az ismételt szövegkártyák javítás után sem mehetnek hanggyártásra", async () => {
  const draft = structuredClone(FIXTURE_DRAFT_STUDIO);
  for (const step of draft.steps) {
    if (!["hook", "mistake", "recap"].includes(step.role)) step.visual = { kind: "statement", text: "Törtek bővítése" };
  }
  const deps = fakeDeps({ answers: [JSON.stringify(draft)] });
  const l = lesson6();
  const r = await makeChapterCodeClip({ title: l.title, subject: l.subject, classroom: 6, heading: l.sections[0].heading, source: clipSource(l, 0)!, animateIndexes: [], lessonId: "x", sectionIndex: 0 }, clipBandFor(6), deps, async (_k, _m, b) => mediaId(b));
  assert.ok("problems" in r);
  assert.match(r.problems.join(" "), /ábratípus/);
  assert.equal(deps.calls.chat, 3);
  assert.equal(deps.calls.speech.length, 0);
});

test("A számítást látni kell, puszta közlés nem kidolgozott példa", () => {
  const draft = structuredClone(FIXTURE_DRAFT_STUDIO);
  assert.deepEqual(teachingVisualProblems(draft, "35 : 5 = 7"), []);
  const example = draft.steps.find(s => s.role === "example")!;
  example.visual = { kind: "statement", text: "Tizennégy harmincötöd" };
  assert.match(teachingVisualProblems(draft, "Szöveges feladat").join(" "), /example/);
  for (const step of draft.steps) {
    if (step.visual.kind === "equation" || step.visual.kind === "formula") {
      step.visual = { kind: "formula", parts: [{ t: "összeg" }] };
    }
  }
  const errors = teachingVisualProblems(draft, "3 × 4 = 12");
  assert.match(errors.join(" "), /számítás/);
  assert.ok(!teachingVisualProblems(draft, "1848–1849").some(e => e.includes("számítás")));
});

test("A felcserélt szerepek rendezése után csak a narráció hosszát kell javítani", async () => {
  const draft = structuredClone(FIXTURE_DRAFT_STUDIO);
  draft.steps[1].say += " " + draft.steps[1].say;
  [draft.steps[1], draft.steps[2]] = [draft.steps[2], draft.steps[1]];
  const raw = JSON.stringify(draft);
  const shortened = JSON.stringify({ say: FIXTURE_DRAFT_STUDIO.steps.map(s => s.say) });
  const deps = fakeDeps({ answers: [raw, raw, raw, shortened] });
  const l = lesson6();
  const r = await makeChapterCodeClip({ title: l.title, subject: l.subject, classroom: 6, heading: l.sections[0].heading, source: clipSource(l, 0)!, animateIndexes: [], lessonId: "x", sectionIndex: 0 }, clipBandFor(6), deps, async (_k, _m, b) => mediaId(b));
  assert.equal(deps.calls.chat, 4);
  assert.ok("clip" in r);
  assert.deepEqual(r.clip.steps.map(s => s.say), FIXTURE_DRAFT_STUDIO.steps.map(s => s.say));
});

test("A hibás, üres és javított válaszok díja hívásonként egyszer kerül a fejezethez", async (t) => {
  const calls = [
    { choices: [], usage: { cost: 0.112 } },
    { choices: [{ message: { content: "nem JSON" } }], usage: { cost: -1 } },
    { choices: [{ message: { content: answer } }], usage: { cost: 0 } },
  ];
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    assert.deepEqual(JSON.parse(String(init.body)).usage, { include: true });
    return Response.json(calls.shift());
  });
  const deps = fakeDeps({ chat: clipProviders({ openRouter: "teszt" }).chat });
  const l = lesson6();
  const r = await makeChapterCodeClip({ title: l.title, subject: l.subject, classroom: 6, heading: l.sections[0].heading, source: clipSource(l, 0)!, animateIndexes: [], lessonId: "lecke-1", sectionIndex: 0 }, clipBandFor(6), deps, async (_k, _m, b) => mediaId(b));
  assert.ok("clip" in r);
  assert.equal(r.stats.chats, 3);
  assert.equal(r.stats.chatUsd, 0.592);
  assert.equal(codeClipCostUsd(r.stats), Math.round((0.592 + r.clip.steps.length * 0.003) * 10000) / 10000);
});

test("A pótlás a javító kérés előtt leáll, ha már nincs rá fedezet, megtartva a kifizetett díjat", async (t) => {
  let n = 0;
  t.mock.method(globalThis, "fetch", async () => {
    n++;
    return Response.json({ choices: [], usage: { cost: 0.112 } });
  });
  const deps = { ...fakeDeps({ chat: clipProviders({ openRouter: "teszt" }).chat }), chatBudgetUsd: 0.5 };
  const lesson = lesson6();
  const result = await makeAndStoreCodeClip(memoryStore([]).store, deps, { lessonId: "lecke-1", lesson, section: eligibleSections(lesson)[0], attempts: 1, band: clipBandFor(6), producer: "backfill" });
  assert.equal(n, 1);
  assert.equal(result.status, "abort");
  assert.equal(result.usd, 0.112);
});

test("A végleg hibás fejezet minden válasza elszámolt, csak a hiányzó díj becslés", async (t) => {
  const replies = [{ usage: { cost: 0.03 } }, {}, { usage: { cost: 0.04 } }];
  t.mock.method(globalThis, "fetch", async () => Response.json(replies.shift()));
  const lesson = lesson6();
  const result = await makeAndStoreCodeClip(memoryStore([]).store, fakeDeps({ chat: clipProviders({ openRouter: "teszt" }).chat }), {
    lessonId: "lecke-1", lesson, section: eligibleSections(lesson)[0], attempts: 1, band: clipBandFor(6), producer: "backfill",
  });
  assert.equal(result.status, "failed");
  assert.equal(result.usd, 0.55);
  assert.equal(replies.length, 0);
});

test("A hosszú javításra a díjtartalék a tényleges UTF-8 méret szerint nő", () => {
  assert.equal(codeChatReserveUsd(), 0.48);
  assert.equal(codeChatReserveUsd("a".repeat(280_000 - 256)), 6.08);
  assert.equal(codeChatReserveUsd("a".repeat(1000), "á".repeat(10_000)), 0.53256);
});

test("Új adminindításnál a videós alapmód mellett is csak kód és hang készül", async () => {
  const l = lesson6();
  const { store, rows } = memoryStore([{ id: "studio", publishedAt: new Date(NOW - 3_600_000), json: l, studioCode: true }]);
  const external: string[] = [];
  const deps = fakeDeps({
    image: async () => { external.push("image"); throw new Error("váratlan kép"); },
    video: async () => { external.push("video"); throw new Error("váratlan videó"); },
  });
  const opts = { dailyLimit: 5, mediaBudgetBytes: 1e9, model: "video-model", textModel: "anthropic/claude-haiku-5.5" };
  const report = await runClipRound(store, deps, "auto", opts);
  assert.equal(report?.made, 2);
  assert.equal(report?.videos, 0);
  assert.ok(deps.calls.speech.length > 0);
  assert.deepEqual(servableClips(l, rows).map(c => c.clip.v), [3, 3]);
  assert.equal((await runClipRound(store, deps, "auto", opts))?.made, 0);
  assert.deepEqual(external, []);
});

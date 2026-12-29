import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { clipBandFor } from "../shared/clip-style";
import { servedClipSchema } from "../shared/clip-scene";
import { FIXTURE_DRAFT_STUDIO, FIXTURE_SOURCE_STUDIO } from "../shared/fixtures/code-clip";
import { fusionFixture } from "../shared/fixtures/lesson-fusion";
import { keyIndexes, movieDraftSchema, movieProblems, movieRate, silentMovieMs } from "../shared/lesson-movie";
import { lessonSchema } from "../shared/lesson-schema";
import { eligibleSections, lessonGetsFilms, makeAndStoreCodeClip, type ClipDeps } from "../server/lesson-clips";
import { clipProviders, MOVIE_IMAGE } from "../server/lesson-clips-providers";
import { mediaId } from "../server/lesson-clip-media";
import { makeChapterMovie, moviesEnabled, parseFaults } from "../server/lesson-movies";

// docs/specs/2026-12-29-f24-videofilm.md — a gyártás menete csonk szolgáltatókkal; valódi modellhívás nincs.
const SAYS = ["Két fiú két pizzát rendel, de mást kapnak.", "Az egyik pizzát hat egyforma szeletre vágják.", "A másikat kétszer annyi, kisebb darabra.", "Az első fiú elvesz három nagy szeletet.", "A társa hat kicsit tesz a tányérjára.", "Egymás mellé rakják, és ugyanannyi!", "A bővítésnél a tört értéke nem változik."];
const DRAFT = { title: "Két pizza, egy igazság", cast: "Two ten-year-old boys, one with curly red hair.", scenes: SAYS.map((say, i) => ({ say, label: i === 3 ? "3/6" : i === 4 ? "6/12" : null, alt: `Kép ${i}`, image: `Two boys at a wooden kitchen table with pizza, view number ${"abcdefg"[i]}`, motion: "The boy slowly lifts one slice from the plate.", hero: i < 3, key: i === 1 || i === 4 || i === 5 })) };
const SOURCE = `${FIXTURE_SOURCE_STUDIO} 3/6 6/12`;
const input = { title: "Törtek", subject: "Matematika", classroom: 6, heading: "Törtek bővítése", source: SOURCE, animateIndexes: [] };
const OK = '{"bad":[]}', bad = (scene: number) => JSON.stringify({ bad: [{ scene, why: "rossz", fix: `FIX${scene}` }] });
type Log = { asks: Array<{ user: string; images: number }>; images: Array<{ prompt: string; reference: boolean }>; videos: Array<{ prompt: string; key: boolean }>; stored: string[] };
const log = (): Log => ({ asks: [], images: [], videos: [], stored: [] });
function deps(answers: string[], l: Log, over: { video?: (n: number) => Buffer | null | undefined | Error; frames?: number } = {}): ClipDeps {
  const none = async (): Promise<never> => { throw new Error("nem hívható"); };
  return {
    direct: async (_s, user, o) => { l.asks.push({ user, images: o.images?.length ?? 0 }); o.reportCost?.(0.05); const a = answers[l.asks.length - 1]; if (a === undefined) throw new Error("nincs több válasz"); return a; },
    chat: async () => JSON.stringify(FIXTURE_DRAFT_STUDIO), image: none, check: none, still: async (i) => Buffer.from(`webp:${i.bytes}`),
    speech: async (text) => Object.assign(Buffer.from(`hang:${text}`), { tts: "openrouter-mai", ttsVoice: "Bence", usd: 0.001 }),
    hear: async (audio) => audio.toString().slice(5), audioMs: () => 5000,
    movie: {
      image: async (prompt, reference) => { l.images.push({ prompt, reference: !!reference }); return { bytes: Buffer.from(`kep${l.images.length}`), usd: 0.01 }; },
      video: async (_i, prompt, key) => { l.videos.push({ prompt, key }); const v = over.video?.(l.videos.length); if (v instanceof Error) throw v; return { bytes: v === undefined ? Buffer.from(`film${l.videos.length}`) : v, usd: key ? 0.1 : 0.025 }; },
      frames: async () => Array.from({ length: over.frames ?? 2 }, () => Buffer.from("kocka")), small: async (b) => b,
    },
  };
}
const store = (l: Log) => async (kind: string, _m: string, b: Buffer) => { l.stored.push(kind); return mediaId(b); };
const run = (d: ClipDeps, l: Log) => makeChapterMovie(input, clipBandFor(6), d, store(l));

test("teljes menet: pontosan három kulcsjelenet a drágább modellel, a szereplő mintaképpel, a díjak összeadódnak", async () => {
  const l = log(), r = await run(deps([JSON.stringify(DRAFT), OK, OK, OK], l), l);
  assert.ok("clip" in r, JSON.stringify("problems" in r ? r.problems : null));
  if (!("clip" in r)) return;
  assert.deepEqual([l.asks.map((a) => a.images), l.images.length, l.videos.length, l.videos.filter((v) => v.key).length], [[0, 0, 7, 14], 7, 7, 3]);
  assert.deepEqual(l.images.map((i) => i.reference), [false, true, true, false, false, false, false]);
  assert.ok(r.clip.steps.every((s) => s.audio && s.video && s.image && s.ms === 5000));
  assert.deepEqual(r.clip.steps.flatMap((s, i) => (s.key ? [i] : [])), [1, 4, 5]);
  assert.ok(Math.abs(r.stats.mediaUsd! - (7 * 0.01 + 3 * 0.1 + 4 * 0.025)) < 1e-9);
  assert.equal(r.voice, "openrouter-mai/Bence");
  assert.ok(servedClipSchema.safeParse(JSON.parse(JSON.stringify(r.clip))).success, "a kliens szűrője is elfogadja");
  assert.equal(l.stored.length, 21);
});

test("hibás kezdőkép: a javító utasítással újra készül, és csak azt nézi újra; ha hibás marad, mozgóképre nem költünk", async () => {
  const l = log(), r = await run(deps([JSON.stringify(DRAFT), OK, bad(4), OK, OK], l), l);
  assert.ok("clip" in r);
  assert.match(l.images[7].prompt, /FIX4/);
  assert.equal(l.asks[3].images, 1);
  const m = log(), lost = await run(deps([JSON.stringify(DRAFT), OK, bad(4), bad(4), bad(4)], m), m);
  assert.ok("problems" in lost && m.videos.length === 0 && m.stored.length === 0);
  assert.ok(m.images[7].prompt.includes("view number d") && !m.images[8].prompt.includes("view number d"), "a második javításnál egészen új kép készül");
});

test("szaktanári kifogás: a forgatókönyv a hang előtt javul; gépi kaput bukó javítással a film nem készül el", async () => {
  const fixed = structuredClone(DRAFT); fixed.scenes[2].say = "A másikat kétszer annyi, feleakkora darabra.";
  const l = log(), r = await run(deps([JSON.stringify(DRAFT), bad(3), JSON.stringify(fixed), OK, OK], l), l);
  assert.ok("clip" in r && r.clip.steps[2].say === fixed.scenes[2].say && /3\. jelenet: rossz Javaslat: FIX3/.test(l.asks[2].user));
  const m = log(), lost = await run(deps([JSON.stringify(DRAFT), bad(3), "nem JSON"], m), m);
  assert.ok("problems" in lost && lost.stats.speeches === 0);
});

test("hibás mozgás: egy újrafelvétel; ha úgy is hibás, a jóváhagyott kezdőkép megy", async () => {
  const l = log(), r = await run(deps([JSON.stringify(DRAFT), OK, OK, bad(3), OK], l), l);
  assert.ok("clip" in r && r.clip.steps[2].video && l.videos.length === 8 && /FIX3/.test(l.videos[7].prompt));
  const m = log(), still = await run(deps([JSON.stringify(DRAFT), OK, OK, bad(3), bad(3)], m), m);
  assert.ok("clip" in still && !still.clip.steps[2].video && still.clip.steps[3].video && m.videos.length === 8);
});

test("egy sikertelen mozgókép nem buktat; ellenőrizhetetlen mozgókép viszont nem megy ki", async () => {
  const l = log(), r = await run(deps([JSON.stringify(DRAFT), OK, OK, OK], l, { video: (n) => (n === 1 ? new Error("HTTP 500") : n === 2 ? null : undefined) }), l);
  assert.ok("clip" in r && r.clip.steps.filter((s) => s.video).length === 5);
  const m = log(), blind = await run(deps([JSON.stringify(DRAFT), OK, OK], m, { frames: 0 }), m);
  assert.ok("problems" in blind && m.stored.length === 0);
});

test("kapuk: idegen szám és számjegy a mondatban → egy javító kör; kétszer hibás forgatókönyvnél hang és kép nem készül", async () => {
  const wrong = structuredClone(DRAFT); wrong.scenes[0].label = "1999"; wrong.scenes[1].say = "A pizzát 6 egyforma szeletre vágják fel.";
  const l = log(), r = await run(deps([JSON.stringify(wrong), JSON.stringify(DRAFT), OK, OK, OK], l), l);
  assert.ok("clip" in r);
  assert.match(l.asks[1].user, /1999/); assert.match(l.asks[1].user, /betűvel/);
  const m = log(), lost = await run(deps([JSON.stringify(wrong), JSON.stringify(wrong)], m), m);
  assert.ok("problems" in lost && lost.stats.speeches === 0 && m.images.length === 0);
});

test("segédek: kulcsjelenetek száma kötött, ezres tagolás, lejátszási tempó, ellenőri válasz", () => {
  assert.deepEqual(keyIndexes([{ key: true }, {}, { key: true }, { key: true }, { key: true }]), [0, 2, 3]);
  assert.deepEqual(keyIndexes([{}, {}, {}, { key: true }]), [0, 1, 3]);
  const d = movieDraftSchema.parse({ ...DRAFT, scenes: DRAFT.scenes.map((s, i) => ({ ...s, label: i ? null : "25 000 fő" })) });
  assert.deepEqual(movieProblems(d, "mintegy 25 ezer katona", "x"), []);
  assert.equal(movieProblems(d, "mintegy 24 ezer katona", "x").length, 1);
  assert.deepEqual([movieRate(5, 4000), movieRate(5, 20_000), silentMovieMs("rövid")], [1, 0.72, 3000]);
  assert.equal(parseFaults("nem JSON", [1]), null);
  assert.deepEqual(parseFaults('{"bad":[{"scene":2,"fix":"x"},{"scene":9},null,{"scene":2}]}', [1, 2])?.map((f) => f.scene), [2]);
});

test("csak új tananyag kap videófilmet; bukásnál az ábrás kisfilm készül, a díj együtt számít", async () => {
  assert.deepEqual([moviesEnabled({}), moviesEnabled({ LESSON_FILM: " OFF " })], [true, false]);
  assert.equal(lessonGetsFilms([]), true);
  assert.equal(lessonGetsFilms([{ status: "ready", clip: { v: 3 } }]), false, "a régi kisfilmes lecke a régi formában marad");
  assert.equal(lessonGetsFilms([{ status: "ready", clip: { v: 3 } }, { status: "ready", clip: { v: 5 } }]), true);
  const lesson = fusionFixture();
  lesson.classroom = 6; lesson.subject = "Matematika";
  const explain = lesson.sections.flatMap((s) => s.blocks).find((b) => b.kind === "explain")!;
  lesson.sections[0] = { ...lesson.sections[0], heading: "Törtek bővítése", blocks: [{ ...explain, text: FIXTURE_SOURCE_STUDIO } as typeof explain] };
  lesson.sections.splice(1);
  const parsed = lessonSchema.parse(lesson), rows: Array<{ status: string; clip: { v?: number } }> = [];
  const db = { upsert: async (row: unknown) => { rows.push(row as (typeof rows)[number]); }, putMedia: async (_k: string, _m: string, b: Buffer) => mediaId(b) } as never;
  const job = { lessonId: "l", lesson: parsed, section: eligibleSections(parsed)[0], attempts: 1, band: clipBandFor(6), producer: "server" as const, film: true };
  const l = log(), out = await makeAndStoreCodeClip(db, deps(["nem JSON", "nem JSON"], l), job);
  assert.deepEqual([out.status, rows.at(-1)!.clip.v, l.asks.length], ["ready", 3, 2], JSON.stringify(out.problems));
  assert.ok(out.usd >= 0.1, "a sikertelen rendezés díja is benne van");
  const m = log();
  await makeAndStoreCodeClip(db, deps([], m), { ...job, attempts: 2 });
  assert.equal(m.asks.length, 0, "második próbálkozásnál nem fizetünk újra a rendezésért");
});

test("szolgáltatói kérések: két árszint, mintakép csak ha van, a közölt díj számít", async () => {
  const real = globalThis.fetch, sent: Array<{ url: string; body: Record<string, unknown> }> = [];
  const png = await sharp({ create: { width: 64, height: 36, channels: 3, background: "#386" } }).png().toBuffer();
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input), body = init?.body ? JSON.parse(String(init.body)) : {};
    sent.push({ url, body });
    if (url.endsWith("/images")) return new Response(JSON.stringify({ data: [{ b64_json: png.toString("base64") }], usage: { cost: 0.009 } }));
    return new Response(JSON.stringify({ status: "failed", polling_url: "/api/v1/videos/1" }));
  }) as typeof fetch;
  try {
    const { movie } = clipProviders({ openRouter: "titok" }), first = await movie!.image("p");
    assert.equal(first.usd, 0.009);
    assert.deepEqual([(await sharp(first.bytes).metadata()).width, sent[0].body.model, "input_references" in sent[0].body], [1280, MOVIE_IMAGE.model, false]);
    await movie!.image("p", first.bytes);
    assert.equal((sent[1].body.input_references as unknown[]).length, 1);
    for (const key of [true, false]) await assert.rejects(movie!.video(first.bytes, "p", key), /mozgókép: failed/);
    assert.deepEqual(sent.slice(2).map((s) => [s.body.model, s.body.resolution, s.body.duration, s.body.generate_audio]), [["tbc/mischief-2", "768p", 5, false], ["tbc/mischief-1", "480p", 5, false]]);
  } finally { globalThis.fetch = real; }
});

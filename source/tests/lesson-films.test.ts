import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { clipBandFor } from "../shared/clip-style";
import { FIXTURE_DRAFT_STUDIO, FIXTURE_SOURCE_STUDIO } from "../shared/fixtures/code-clip";
import { fusionFixture } from "../shared/fixtures/lesson-fusion";
import { eligibleSections, lessonGetsFilms, makeAndStoreCodeClip, type ClipDeps } from "../server/lesson-clips";
import { applyFilmPatch, filmContactSheet, filmsEnabled, makeChapterFilm } from "../server/lesson-films";
import { mediaId } from "../server/lesson-clip-media";
import { filmDraftSchema } from "../shared/film-scene";
import { lessonSchema } from "../shared/lesson-schema";

// docs/specs/2026-12-29-f21-jelenet-film.md — a gyártás menete csonk szolgáltatókkal: rendezés két lépésben → kapu → hang → képi átnézés.
const FILM = JSON.parse(readFileSync(new URL("./fixtures/film-pite.json", import.meta.url), "utf8")) as { title: string; cast: unknown[]; lines: Array<{ say: string; acts: Array<Record<string, unknown>> }> };
const SOURCE = `${FIXTURE_SOURCE_STUDIO} 3/4 9/12 18/24 6 3`;
const input = { title: "Törtek", subject: "Matematika", classroom: 6, heading: "Törtek bővítése", source: SOURCE, animateIndexes: [] };
type Call = { user: string; images: number };
function deps(answers: string[], calls: Call[] = []): ClipDeps {
  const none = async (): Promise<never> => { throw new Error("nem hívható"); };
  return {
    direct: async (_s, user, o) => { calls.push({ user, images: o.images?.length ?? 0 }); o.reportCost?.(0.1); const a = answers[calls.length - 1]; if (a === undefined) throw new Error("nincs több válasz"); return a; },
    chat: async () => JSON.stringify(FIXTURE_DRAFT_STUDIO), image: none, check: none, still: none,
    speech: async (text) => Object.assign(Buffer.from(`hang:${text}`), { tts: "openrouter-mai", ttsVoice: "Bence", usd: 0.001 }),
    hear: async (audio) => audio.toString().slice(5), audioMs: () => 6200,
    timings: async (audio) => audio.toString().slice(5).split(" ").map((w, i) => ({ w, t: i * 350 })),
  };
}
const step1 = JSON.stringify({ title: FILM.title, story: FILM.lines.map((l) => ({ say: l.say, shows: "…" })), cast: FILM.cast }), step2 = JSON.stringify({ lines: FILM.lines }), NOTHING = '{"lines":[],"cast":[]}';
const media = async (_k: string, _m: string, b: Buffer) => mediaId(b);

test("teljes menet: két rendezői lépés, hang, szóidők, képi átnézés a kész film képeivel; a díj összeadódik", async () => {
  const calls: Call[] = [], r = await makeChapterFilm(input, clipBandFor(6), deps([step1, step2, NOTHING], calls), media);
  assert.ok("clip" in r, JSON.stringify("problems" in r ? r.problems : null));
  if (!("clip" in r)) return;
  assert.deepEqual(calls.map((c) => c.images), [0, 0, 1]);
  assert.equal(r.voice, "openrouter-mai/Bence");
  assert.ok(r.clip.steps.every((s) => s.audio && s.ms === 6200 && s.words!.length === s.say.split(/\s+/).length));
  assert.ok(Math.abs(r.stats.chatUsd! - 0.3) < 1e-9);
});

test("a képi átnézés javítása beépül, de a kész hang szövegét nem írhatja át; kaput bukó javítás elvész", async () => {
  const acts = [{ at: 0, cam: { x: 800, y: 450, zoom: 1 } }, { on: "9", ids: ["b1", "b2"], pulse: true }];
  const good = JSON.stringify({ lines: [{ n: 1, say: "Más szöveg, amit nem mondtunk fel.", acts }], cast: [] });
  const r = await makeChapterFilm(input, clipBandFor(6), deps([step1, step2, good]), media);
  assert.ok("clip" in r && r.clip.steps[0].acts.length === 2 && r.clip.steps[0].say === FILM.lines[0].say);
  const bad = JSON.stringify({ lines: [{ n: 1, acts: [{ on: "9", id: "nincs-ilyen", pulse: true }, { at: 0.2, id: "b1", pulse: true }] }], cast: [] });
  const kept = await makeChapterFilm(input, clipBandFor(6), deps([step1, step2, bad]), media);
  assert.ok("clip" in kept && kept.clip.steps[0].acts.length === FILM.lines[0].acts.length);
});

test("kapuhiba → célzott javító kör a hibák felsorolásával; két sikertelen kör után hang nem készül", async () => {
  const broken = { lines: FILM.lines.map((l, i) => (i === 1 ? { ...l, acts: [...l.acts, { on: "elefánt", id: "a1", pulse: true }] } : l)) }, calls: Call[] = [];
  const fix = JSON.stringify({ lines: [{ n: 2, acts: FILM.lines[1].acts }], cast: [] });
  const r = await makeChapterFilm(input, clipBandFor(6), deps([step1, JSON.stringify(broken), fix, NOTHING], calls), media);
  assert.ok("clip" in r);
  assert.match(calls[2].user, /elefánt/);
  const lost = await makeChapterFilm(input, clipBandFor(6), deps([step1, JSON.stringify(broken), NOTHING, NOTHING]), media);
  assert.ok("problems" in lost && lost.stats.speeches === 0);
});

test("a javítás beillesztése: csak létező mondat és teljes mozdulatlista; új szereplő a végére", () => {
  const film = { title: "x", cast: [{ id: "a", x: 1 }], lines: [{ say: "egy", acts: [1] }, { say: "kettő", acts: [2] }] };
  const out = applyFilmPatch(film, { lines: [{ n: 2, acts: [9] }, { n: 7, acts: [9] }, { n: 1 }, null], cast: [{ id: "a", x: 5 }, { id: "b" }, { x: 1 }] });
  assert.deepEqual(out, { title: "x", cast: [{ id: "a", x: 5 }, { id: "b" }], lines: [{ say: "egy", acts: [1] }, { say: "kettő", acts: [9] }] });
});

test("a szerver a saját betűjével rajzol képlapot: mondatonként két kép, valódi felirattal", async () => {
  const d = filmDraftSchema.parse(FILM), sheet = await filmContactSheet({ cast: d.cast, steps: d.lines });
  assert.ok(sheet && sheet.image.length > 40_000);
  assert.equal(sheet!.labels.length, FILM.lines.length * 2);
});

test("csak új tananyag kap jelenet-filmet; sikertelen rendezésnél az ábrás kisfilm készül, a díj együtt számít", async () => {
  assert.equal(filmsEnabled({}), true);
  assert.equal(filmsEnabled({ LESSON_FILM: " OFF " }), false);
  assert.equal(lessonGetsFilms([]), true);
  assert.equal(lessonGetsFilms([{ status: "failed", clip: { claimed: true } }]), true);
  assert.equal(lessonGetsFilms([{ status: "ready", clip: { v: 3 } }]), false, "a régi kisfilmes lecke a régi formában marad");
  assert.equal(lessonGetsFilms([{ status: "ready", clip: { v: 3 } }, { status: "ready", clip: { v: 4 } }]), true);

  const lesson = fusionFixture();
  lesson.classroom = 6; lesson.subject = "Matematika";
  const explain = lesson.sections.flatMap((s) => s.blocks).find((b) => b.kind === "explain")!;
  lesson.sections[0] = { ...lesson.sections[0], heading: "Törtek bővítése", blocks: [{ ...explain, text: FIXTURE_SOURCE_STUDIO } as typeof explain] };
  lesson.sections.splice(1);
  const parsed = lessonSchema.parse(lesson), section = eligibleSections(parsed)[0], rows: Array<{ status: string; clip: { v?: number }; model: string }> = [];
  const store = { upsert: async (row: unknown) => { rows.push(row as (typeof rows)[number]); }, putMedia: media } as never;
  const job = { lessonId: "l", lesson: parsed, section, attempts: 1, band: clipBandFor(6), producer: "server" as const, film: true };
  const calls: Call[] = [], out = await makeAndStoreCodeClip(store, deps(["nem JSON"], calls), job);
  assert.equal(out.status, "ready", JSON.stringify(out.problems));
  assert.deepEqual([rows.at(-1)!.status, rows.at(-1)!.clip.v, calls.length], ["ready", 3, 1]);
  assert.ok(out.usd > 0.1, "a sikertelen rendezés díja is benne van");
  const again: Call[] = [];
  await makeAndStoreCodeClip(store, deps([], again), { ...job, attempts: 2 });
  assert.equal(again.length, 0, "második próbálkozásnál nem fizetünk újra a rendezésért");
});

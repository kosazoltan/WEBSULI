import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { alignWords, compileFilm, expandCast, filmClipSchema, filmDraftSchema, filmProblems, wordIndex, type FilmDraft } from "../shared/film-scene";
import { filmFrameSvg } from "../shared/film-draw";
import { servedClipSchema } from "../shared/clip-scene";
import { spokenHu } from "../shared/hu-numbers";

// docs/specs/2026-12-29-f21-jelenet-film.md — a tulajdonos által elfogadott mintafilm („Ki kapott több pitét?”) a mérce.
const raw = () => JSON.parse(readFileSync(new URL("./fixtures/film-pite.json", import.meta.url), "utf8")) as { title: string; cast: Array<Record<string, unknown>>; lines: Array<{ say: string; acts: Array<Record<string, unknown>> }> };
const SOURCE = "Törtek bővítése: 3/4 = 9/12. Egyszerűsítés: 18/24 osztva 6-tal 3/4.";
const draft = (change?: (f: ReturnType<typeof raw>) => void): FilmDraft => { const f = raw(); change?.(f); return filmDraftSchema.parse(f); };
const film = (d: FilmDraft) => ({ cast: d.cast, steps: d.lines });

test("a mintafilm átmegy minden kapun, és kiszolgálható kisfilm", () => {
  assert.deepEqual(filmProblems(draft(), SOURCE, "Törtek"), []);
  const d = draft(), clip = { v: 4, kind: "film", band: "studio", family: "studio", title: d.title, cast: d.cast, steps: d.lines };
  assert.ok(filmClipSchema.safeParse(clip).success);
  assert.equal((servedClipSchema.parse(clip) as { v: number }).v, 4);
});

test("a film adat: kód, cím, hivatkozás, idegen szín nem fér bele", () => {
  for (const bad of [{ kind: "path", d: "M0 0 url(javascript:alert(1))" }, { kind: "rect", w: 10, h: 10, fill: "url(#x)" }, { kind: "image", href: "https://x" }, { kind: "circle", r: Infinity }]) {
    const f = raw();
    f.cast.push({ id: "rossz", x: 0, y: 0, ...bad });
    assert.equal(filmDraftSchema.safeParse(f).success, false, JSON.stringify(bad));
  }
  const d = draft((f) => { f.cast.push({ id: "szoveg", kind: "text", x: 800, y: 300, t: "<b onload=x>&" }); });
  const svg = filmFrameSvg(compileFilm(film(d)), 10);
  assert.ok(svg.includes("&lt;b onload=x&gt;&amp;") && !svg.includes("<b "), "a felirat szövegként kerül a képre");
});

test("a kapuk megfogják a tipikus hibát, a mondat sorszámával", () => {
  const says = (change: (f: ReturnType<typeof raw>) => void) => filmProblems(draft(change), SOURCE, "Törtek").join("\n");
  assert.match(says((f) => { f.lines[1].acts.push({ on: "elefánt", id: "a1", pulse: true }); }), /2\. mondat mozdulatainak szava nem hangzik el: "elefánt"/);
  assert.match(says((f) => { f.lines[2].acts.push({ at: 0.5, id: "nincs", pulse: true }); }), /3\. mondat mozdulata ismeretlen szereplőre/);
  assert.match(says((f) => { f.lines[4].say = f.lines[4].say.replace("3 darabra", "57 darabra"); }), /nem szerepelnek a fejezet szövegében: 57/);
  assert.match(says((f) => { f.lines[1].acts[0] = { at: 0, cam: { x: 1300, y: 200, zoom: 2.5 } }; }), /2\. mondatban a "(?:n1|d1)" felirat a mozdulatakor (?:nincs a képen|kilóg a képből)/);
  assert.match(says((f) => { f.lines[2].acts.push({ on: "Ez", id: "n1", x: 875, y: 290, dur: 100 }); }), /egymáson van/);
  assert.match(says((f) => { for (const l of f.lines) l.acts = l.acts.filter((a) => !a.cam); }), /Legalább 3 kameramozgás/);
});

test("a mozdulat a kimondott szóra esik; ugyanaz az idő mindig ugyanazt a képet adja", () => {
  const d = draft(), words = d.lines[1].say.split(/\s+/).map((w, i) => ({ w, t: 400 * i }));
  const c = compileFilm({ cast: d.cast, steps: d.lines.map((l, i) => ({ ...l, ms: 7000, ...(i === 1 ? { words } : {}) })) });
  const at = 7000 + 400 * wordIndex(words.map((w) => w.w), "4");
  assert.equal(c.at(at - 1, true).poses.get("d1")!.opacity, 0);
  assert.equal(c.at(at + 400, true).poses.get("d1")!.opacity, 1);
  const there = filmFrameSvg(c, 30_000);
  filmFrameSvg(c, 1000);
  assert.equal(filmFrameSvg(c, 30_000), there);
});

test("ismétlődő szereplők: a körcikkek szöge lépked, az azonosítók számozottak", () => {
  const cast = expandCast(draft((f) => { f.cast.push({ id: "z", kind: "sector", x: 10, y: 20, r: 50, from: 0, to: 30, repeat: { n: 12, turn: 30 } }); }).cast).filter((a) => a.id.startsWith("z") && /\d$/.test(a.id));
  assert.equal(cast.length, 12);
  assert.deepEqual(cast.map((a) => (a.kind === "sector" ? [a.id, a.from, a.to] : null)).at(-1), ["z12", 330, 360]);
});

test("szóidők illesztése: a felismerő számjegye, összevont törtje és kihagyott szava mellett is minden szó időt kap", () => {
  const say = "A 18 huszonnegyedet 6-tal osztjuk, és megint 3 negyed.";
  const heard = [["A", 100], ["18/24-et", 300], ["hattal", 1500], ["osztjuk,", 1900], ["megint", 2700], ["háromnegyed.", 3100]].map(([w, t]) => ({ w: String(w), t: Number(t) }));
  const out = alignWords(say, heard, 4000, spokenHu);
  assert.deepEqual(out.map((w) => w.w), say.split(" "));
  assert.equal(out.find((w) => w.w === "6-tal")!.t, 1500);
  assert.equal(out.find((w) => w.w === "megint")!.t, 2700);
  assert.deepEqual(out.map((w) => w.t), [...out.map((w) => w.t)].sort((a, b) => a - b), "az idő nem ugrik vissza");
});

import { z } from "zod";
import { CLIP_FORBIDDEN_TEXT, CLIP_SELF_INTRO, numbersOf } from "./lesson-clip";
import { DESIGN_THEME_IDS } from "./lesson-design";
import { CLIP_FAMILIES } from "./clip-variants";

/**
 * F21 (docs/specs/2026-12-29-f21-jelenet-film.md): a rajzfilm-kisfilm adatnyelve. A rendező (modell) szereplőket és mozdulatokat ad
 * meg ADATKÉNT — futtatható kódot soha —, a lejátszó minden képkockát az időből számol. Itt áll a séma, a szereplők kibontása, a
 * számegyenesként kezelt időzítés és a gépi kapuk; a rajzolás (`film-draw.ts`) a böngészőben és a szerveren ugyanaz.
 */
export const FILM_W = 1600, FILM_H = 900, FILM_CAPTION_Y = 790;
export const FILM_LIMITS = { lines: [7, 12] as const, sayMin: 12, say: 150, total: 900, cast: [8, 90] as const, acts: 40, cams: 3, totalMs: 110_000 } as const;

const hasControl = (s: string): boolean => [...s].some((c) => { const n = c.charCodeAt(0); return (n < 32 && n !== 9 && n !== 10 && n !== 13) || n === 127; });
const plainText = (max: number) => z.string().trim().min(1).max(max).refine((s) => !hasControl(s), "vezérlőkarakter");
const n = (min: number, max: number) => z.number().finite().min(min).max(max);
const pos = n(-4000, 6000), len = n(0, 6000), deg = n(-3600, 3600), scale = n(0, 12), unit = n(0, 1);
const color = z.string().regex(/^(#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|none)$/i, "csak #hex szín");
/** SVG-útvonal: csak parancsbetű, szám és elválasztó — cím, hivatkozás, kód nem fér bele. */
const pathData = z.string().min(2).max(1600).regex(/^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s+-]+$/, "érvénytelen útvonal");
const id = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,31}$/);

const paint = { x: pos.default(0), y: pos.default(0), scale: scale.optional(), rot: deg.optional(), opacity: unit.optional(), fill: color.optional(), stroke: color.optional(), sw: n(0, 80).optional(), dash: n(0, 200).optional(), grad: z.array(color).min(2).max(4).optional(), gradX: z.boolean().optional() };
const SHAPES = [
  z.object({ kind: z.literal("rect"), w: len, h: len, r: len.optional(), ...paint }),
  z.object({ kind: z.literal("circle"), r: len, ...paint }),
  z.object({ kind: z.literal("ellipse"), rx: len, ry: len, ...paint }),
  z.object({ kind: z.literal("line"), x2: pos, y2: pos, ...paint }),
  z.object({ kind: z.literal("sector"), r: len, from: deg, to: deg, ri: len.optional(), ...paint }),
  z.object({ kind: z.literal("path"), d: pathData, ...paint }),
  z.object({ kind: z.literal("text"), t: plainText(40), size: n(8, 400).default(60), weight: n(100, 900).optional(), align: z.enum(["left", "center", "right"]).optional(), ...paint }),
] as const;
const kidSchema = z.discriminatedUnion("kind", [...SHAPES]);
export type FilmShape = z.infer<typeof kidSchema>;
const own = {
  id, hidden: z.boolean().optional(), shadow: z.boolean().optional(), idle: z.enum(["float", "spin"]).optional(), parallax: n(0, 0.8).optional(), fixed: z.boolean().optional(),
  /** Azonos alakok sora: `id`1 … `id`n, elemenként eltolva; körcikknél a `turn` a szöget lépteti. */
  repeat: z.object({ n: z.number().int().min(2).max(24), dx: pos.optional(), dy: pos.optional(), turn: deg.optional() }).optional(),
};
const actorSchema = z.discriminatedUnion("kind", [
  ...(SHAPES.map((s) => s.extend(own)) as unknown as [z.ZodObject<{ kind: z.ZodLiteral<"rect"> }>]),
  z.object({ kind: z.literal("group"), kids: z.array(kidSchema).min(1).max(48), ...paint, ...own }),
]) as unknown as z.ZodType<FilmActor>;
export type FilmActor = (FilmShape | { kind: "group"; kids: FilmShape[]; x: number; y: number; scale?: number; rot?: number; opacity?: number }) & {
  id: string; hidden?: boolean; shadow?: boolean; idle?: "float" | "spin"; parallax?: number; fixed?: boolean; repeat?: { n: number; dx?: number; dy?: number; turn?: number };
};

const EASES = ["linear", "in", "out", "inOut", "back", "bounce"] as const;
const each = (v: z.ZodNumber) => z.union([v, z.array(v).min(1).max(60)]).optional();
const actSchema = z.object({
  on: plainText(40).optional(), at: unit.optional(), delay: n(0, 8000).optional(),
  id: id.optional(), ids: z.array(id).min(1).max(60).optional(),
  dur: n(1, 12_000).optional(), ease: z.enum(EASES).optional().catch(undefined), stagger: n(0, 2000).optional(),
  x: each(pos), y: each(pos), scale: each(scale), rot: each(deg), opacity: each(unit), dx: each(pos), dy: each(pos), drot: each(deg), dscale: each(n(-12, 12)),
  t: z.union([z.string().trim().max(40), z.number()]).transform(String).refine((s) => !hasControl(s), "vezérlőkarakter").optional(),
  pulse: z.boolean().optional(), shake: z.boolean().optional(),
  cam: z.object({ x: pos, y: pos, zoom: n(0.5, 4) }).optional(),
  burst: z.object({ x: pos, y: pos, color: color.optional() }).optional(),
  snd: z.enum(["horn", "bell", "splash", "click"]).optional().catch(undefined),
});
export type FilmAct = z.infer<typeof actSchema>;

const span = z.object({ from: z.number().int().min(0), to: z.number().int().min(1), lang: z.string().regex(/^[a-z]{2}$/) }).strict();
const lineSchema = z.object({
  say: z.string().trim().min(FILM_LIMITS.sayMin).max(260).refine((s) => !hasControl(s), "vezérlőkarakter"),
  acts: z.array(actSchema).min(1).max(FILM_LIMITS.acts), langSpans: z.array(span).min(1).max(16).optional(),
});
export const filmDraftSchema = z.object({ title: plainText(120), cast: z.array(actorSchema).min(FILM_LIMITS.cast[0]).max(FILM_LIMITS.cast[1]), lines: z.array(lineSchema).min(FILM_LIMITS.lines[0]).max(FILM_LIMITS.lines[1]) });
export type FilmDraft = z.infer<typeof filmDraftSchema>;

const mediaId = z.string().regex(/^[a-f0-9]{32}$/);
export const filmStepSchema = lineSchema.extend({
  audio: mediaId.optional(), ms: z.number().int().min(500).max(60_000).optional(),
  /** A `say` szavai a hang idejében (a felismerő szóidőiből illesztve) — a mozdulatok ehhez igazodnak. */
  words: z.array(z.object({ w: plainText(60), t: z.number().int().min(0).max(60_000) }).strict()).max(120).optional(),
});
export type FilmStep = z.infer<typeof filmStepSchema>;
export const filmClipSchema = z.object({
  v: z.literal(4), kind: z.literal("film"), band: z.enum(DESIGN_THEME_IDS), family: z.enum(CLIP_FAMILIES), title: plainText(120),
  cast: z.array(actorSchema).min(FILM_LIMITS.cast[0]).max(FILM_LIMITS.cast[1]), steps: z.array(filmStepSchema).min(FILM_LIMITS.lines[0]).max(FILM_LIMITS.lines[1]),
}).superRefine((clip, ctx) => {
  const ms = clip.steps.reduce((sum, s) => sum + (s.ms ?? 0), 0);
  if (ms > FILM_LIMITS.totalMs) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["steps"], message: `A kisfilm legfeljebb ${FILM_LIMITS.totalMs / 1000} mp lehet (most ${Math.round(ms / 1000)} mp).` });
  for (const problem of filmReferenceProblems(clip.cast, clip.steps)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["steps"], message: problem });
});
export type FilmClip = z.infer<typeof filmClipSchema>;
export const isFilmClip = (clip: { v: number }): clip is FilmClip => clip.v === 4;

/** Az ismétlődő szereplők kibontva; a rajzolási sorrend a megadott sorrend. */
export function expandCast(cast: readonly FilmActor[]): FilmActor[] {
  return cast.flatMap((actor) => {
    const r = actor.repeat;
    if (!r) return [actor];
    return Array.from({ length: r.n }, (_, i): FilmActor => {
      const turn = (r.turn ?? 0) * i, moved = { ...actor, repeat: undefined, id: `${actor.id}${i + 1}`, x: actor.x + (r.dx ?? 0) * i, y: actor.y + (r.dy ?? 0) * i };
      if (moved.kind === "sector") return { ...moved, from: moved.from + turn, to: moved.to + turn };
      return turn ? { ...moved, rot: (actor.rot ?? 0) + turn } : moved;
    });
  });
}
const targets = (act: FilmAct) => act.ids ?? (act.id ? [act.id] : []);

function filmReferenceProblems(cast: readonly FilmActor[], lines: ReadonlyArray<{ acts: FilmAct[] }>): string[] {
  const ids = expandCast(cast).map((a) => a.id), known = new Set(ids), problems: string[] = [];
  const twice = ids.find((x, i) => ids.indexOf(x) !== i);
  if (twice) problems.push(`Két szereplő azonosítója is "${twice}".`);
  if (ids.length > 160) problems.push(`Túl sok szereplő (${ids.length}, legfeljebb 160).`);
  lines.forEach((line, i) => {
    const missing = [...new Set(line.acts.flatMap(targets))].filter((x) => !known.has(x));
    if (missing.length) problems.push(`A(z) ${i + 1}. mondat mozdulata ismeretlen szereplőre hivatkozik: ${missing.slice(0, 6).join(", ")}.`);
  });
  return problems;
}

/* ---- idő ---- */
const EASE: Record<(typeof EASES)[number], (t: number) => number> = {
  linear: (t) => t, in: (t) => t ** 3, out: (t) => 1 - (1 - t) ** 3, inOut: (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2),
  back: (t) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2,
  bounce: (t) => { const k = 7.5625, d = 2.75; if (t < 1 / d) return k * t * t; if (t < 2 / d) return k * (t -= 1.5 / d) * t + 0.75; if (t < 2.5 / d) return k * (t -= 2.25 / d) * t + 0.9375; return k * (t -= 2.625 / d) * t + 0.984375; },
};
const norm = (w: string) => w.toLocaleLowerCase("hu").normalize("NFC").replace(/[^\p{L}\p{N}]/gu, "");
const sayWords = (say: string) => say.split(/\s+/).filter((w) => norm(w));
export const silentFilmMs = (say: string) => Math.max(2500, Math.round(say.length * 78 + 700));

/** A mozdulat szavának helye a mondatban (`from` után); −1, ha nem hangzik el. */
export function wordIndex(words: readonly string[], on: string, from = 0): number {
  const want = norm(on.split(/\s+/)[0]);
  if (!want) return -1;
  for (const same of [(w: string) => w === want, (w: string) => w.startsWith(want) || (w.length > 3 && want.startsWith(w))])
    for (let i = from; i < words.length; i++) if (same(norm(words[i]))) return i;
  return -1;
}

type Prop = "x" | "y" | "scale" | "rot" | "opacity";
const PROPS: readonly Prop[] = ["x", "y", "scale", "rot", "opacity"];
type Tween = { p: Prop | "pulse" | "shake"; T: number; dur: number; ease: (t: number) => number; to: number; by: boolean; b: number };
export type FilmPose = { x: number; y: number; scale: number; rot: number; opacity: number; text?: string };
export type FilmEvent = { T: number; type: "pop" | "tick" | "shake" | "burst" | "whoosh" | "horn" | "bell" | "splash" | "click"; dur: number };
export type FilmFrame = { cam: { x: number; y: number; zoom: number }; poses: Map<string, FilmPose>; sparks: Array<{ x: number; y: number; color: string; r: number; seed: number }> };
export type CompiledFilm = { actors: FilmActor[]; starts: number[]; lengths: number[]; total: number; events: FilmEvent[]; acted: Array<Array<{ T: number; end: number; ids: string[]; moves: boolean }>>; at: (t: number, still?: boolean) => FilmFrame };
const pick = (v: number | number[] | undefined, i: number) => (Array.isArray(v) ? v[Math.min(i, v.length - 1)] : v);

/** A film bármely pillanatának állása az időből. Tiszta függvény: visszatekerés, szünet és szerveroldali kép ugyanazt adja. */
export function compileFilm(film: { cast: readonly FilmActor[]; steps: ReadonlyArray<Pick<FilmStep, "say" | "acts" | "ms" | "words">> }): CompiledFilm {
  const actors = expandCast(film.cast);
  const base = new Map(actors.map((a) => [a.id, { x: a.x, y: a.y, scale: a.scale ?? 1, rot: a.rot ?? 0, opacity: a.hidden ? 0 : a.opacity ?? 1 }]));
  const tweens = new Map<string, Tween[]>(actors.map((a) => [a.id, []])), texts = new Map<string, Array<{ T: number; dur: number; t: string }>>();
  const cams: Array<{ T: number; dur: number; ease: (t: number) => number; to: { x: number; y: number; zoom: number } }> = [], bursts: Array<{ T: number; x: number; y: number; color: string }> = [];
  const events: FilmEvent[] = [], starts: number[] = [], lengths: number[] = [], acted: CompiledFilm["acted"] = [];
  let t0 = 0;
  for (const step of film.steps) {
    const ms = step.ms ?? silentFilmMs(step.say), spoken = sayWords(step.say);
    const chars = spoken.reduce<number[]>((all, w) => [...all, (all[all.length - 1] ?? 0) + w.length + 1], [0]);
    const timed = step.words?.length === spoken.length ? step.words.map((w) => w.t) : spoken.map((_, i) => Math.round((chars[i] / Math.max(1, chars[spoken.length])) * ms * 0.96));
    let from = 0, last = 0;
    const line: CompiledFilm["acted"][number] = [];
    step.acts.forEach((act, j) => {
      const found = act.on ? wordIndex(spoken, act.on, from) : -1;
      if (found >= 0) from = found;
      const local = found >= 0 ? timed[found] : act.at !== undefined ? act.at * ms : Math.max(last, (ms * (j + 0.5)) / step.acts.length);
      last = local;
      const T = t0 + local + (act.delay ?? 0), dur = act.dur ?? 600, ease = EASE[act.ease ?? "inOut"];
      if (act.cam) cams.push({ T, dur: Math.max(500, dur), ease, to: act.cam });
      if (act.burst) { bursts.push({ T, x: act.burst.x, y: act.burst.y, color: act.burst.color ?? "#ffd54a" }); events.push({ T, type: "burst", dur }); }
      if (act.snd) events.push({ T, type: act.snd, dur });
      const ids = targets(act), moves = act.x !== undefined || act.y !== undefined || act.dx !== undefined || act.dy !== undefined;
      if (ids.length) line.push({ T, end: T + dur + (act.stagger ?? 0) * (ids.length - 1), ids, moves });
      if (moves) events.push({ T, type: "whoosh", dur });
      if (act.shake) events.push({ T, type: "shake", dur });
      if (act.pulse || ids.length > 2) ids.slice(0, 12).forEach((_, q) => { if (!q || act.stagger) events.push({ T: T + q * (act.stagger ?? 0), type: "pop", dur }); });
      ids.forEach((key, q) => {
        const list = tweens.get(key);
        if (!list) return;
        const S = T + q * (act.stagger ?? 0);
        if (act.t !== undefined) { texts.set(key, [...(texts.get(key) ?? []), { T: S, dur, t: act.t }]); events.push({ T: S, type: "tick", dur }); }
        for (const p of PROPS) {
          const abs = pick(act[p], q), rel = p === "opacity" ? undefined : pick(act[`d${p}` as "dx" | "dy" | "drot" | "dscale"], q);
          if (abs !== undefined) list.push({ p, T: S, dur, ease, to: abs, by: false, b: 0 });
          else if (rel !== undefined) list.push({ p, T: S, dur, ease, to: rel, by: true, b: 0 });
        }
        if (act.pulse) list.push({ p: "pulse", T: S, dur: Math.max(400, dur), ease, to: 0, by: false, b: 0 });
        if (act.shake) list.push({ p: "shake", T: S, dur: Math.max(400, dur), ease, to: 0, by: false, b: 0 });
      });
    });
    acted.push(line); starts.push(t0); lengths.push(ms); t0 += ms;
  }
  cams.sort((a, b) => a.T - b.T);
  for (const [key, list] of tweens) {
    list.sort((a, b) => a.T - b.T);
    const now = { ...base.get(key)! };
    for (const tw of list) { if (tw.p === "pulse" || tw.p === "shake") continue; tw.b = tw.by ? now[tw.p] + tw.to : tw.to; now[tw.p] = tw.b; }
  }
  events.sort((a, b) => a.T - b.T);
  const at = (t: number, still = false): FilmFrame => {
    let cam = { x: FILM_W / 2, y: FILM_H / 2, zoom: 1 };
    for (const c of cams) { if (t < c.T) break; const u = c.ease(Math.min(1, (t - c.T) / c.dur)); cam = { x: cam.x + (c.to.x - cam.x) * u, y: cam.y + (c.to.y - cam.y) * u, zoom: cam.zoom + (c.to.zoom - cam.zoom) * u }; }
    const poses = new Map<string, FilmPose>();
    for (const a of actors) {
      const s: FilmPose = { ...base.get(a.id)! };
      let pulse = 1, shake = 0;
      for (const tw of tweens.get(a.id)!) {
        if (t < tw.T) break;
        const r = Math.min(1, (t - tw.T) / tw.dur);
        if (tw.p === "pulse") { if (r < 1) pulse = 1 + 0.18 * Math.sin(r * Math.PI); }
        else if (tw.p === "shake") { if (r < 1) shake = Math.sin(r * 40) * 8 * (1 - r); }
        else s[tw.p] += (tw.b - s[tw.p]) * tw.ease(r);
      }
      if (!still) { if (a.idle === "float") s.y += Math.sin(t / 700 + a.x) * 6; if (a.idle === "spin") s.rot += t / 40; }
      if (a.parallax && !a.fixed) { s.x += (cam.x - FILM_W / 2) * a.parallax; s.y += (cam.y - FILM_H / 2) * a.parallax; }
      s.scale *= pulse; s.x += shake; s.opacity = Math.max(0, Math.min(1, s.opacity));
      if (a.kind === "text") {
        let value = a.t;
        for (const x of texts.get(a.id) ?? []) {
          if (t < x.T) break;
          // Egész számok között pörög a számláló; minden más szöveg azonnal vált.
          value = /^\d{1,6}$/.test(value) && /^\d{1,6}$/.test(x.t) && t < x.T + x.dur ? String(Math.round(Number(value) + ((Number(x.t) - Number(value)) * (t - x.T)) / x.dur)) : x.t;
        }
        s.text = value;
      }
      poses.set(a.id, s);
    }
    const sparks = bursts.flatMap((b, i) => { const r = (t - b.T) / 900; return r >= 0 && r <= 1 ? [{ x: b.x, y: b.y, color: b.color, r, seed: i }] : []; });
    return { cam, poses, sparks };
  };
  return { actors, starts, lengths, total: t0, events, acted, at };
}

/* ---- kapuk ---- */
type Box = { x0: number; y0: number; x1: number; y1: number };
/** A felirat helyigénye a képernyőn (a kamera után), becsült betűszélességgel. */
function textBox(actor: FilmActor & { kind: "text" }, pose: FilmPose, cam: FilmFrame["cam"]): Box {
  const zoom = actor.fixed ? 1 : cam.zoom, size = actor.size * pose.scale * zoom, w = Math.max(1, [...(pose.text ?? "")].length) * size * 0.56, h = size * 0.8;
  const cx = actor.fixed ? pose.x : FILM_W / 2 + (pose.x - cam.x) * zoom, cy = actor.fixed ? pose.y : FILM_H / 2 + (pose.y - cam.y) * zoom;
  const x0 = actor.align === "left" ? cx : actor.align === "right" ? cx - w : cx - w / 2;
  return { x0, y0: cy - h / 2, x1: x0 + w, y1: cy + h / 2 };
}
const area = (b: Box) => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0);
const overlap = (a: Box, b: Box): Box => ({ x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) });

/** Képkapu: a megmozduló felirat teljesen látsszon, ne lógjon a mesélő szövegének sávjába, és két felirat ne álljon egymáson. */
export function filmLayoutProblems(film: Parameters<typeof compileFilm>[0]): string[] {
  const c = compileFilm(film), problems: string[] = [];
  const texts = c.actors.filter((a): a is FilmActor & { kind: "text" } => a.kind === "text");
  const visible = (t: number) => { const frame = c.at(t, true); return { frame, shown: texts.flatMap((a) => { const pose = frame.poses.get(a.id)!; return pose.opacity > 0.5 && pose.text?.trim() ? [{ a, box: textBox(a, pose, frame.cam) }] : []; }) }; };
  c.starts.forEach((start, i) => {
    const end = start + c.lengths[i] - 1, told = new Set<string>();
    // A mozdulat végén nézzük (a vele induló kamera is megérkezett); ami szándékosan kiúszik a képből, az nem hiba.
    for (const act of c.acted[i]) {
      if (act.moves) continue;
      const { frame, shown } = visible(Math.min(end, Math.max(act.end, act.T + 900)));
      const cam = `kamera: x ${Math.round(frame.cam.x)}, y ${Math.round(frame.cam.y)}, zoom ${frame.cam.zoom.toFixed(2)}`;
      for (const { a, box } of shown) {
        if (told.has(a.id) || !act.ids.includes(a.id)) continue;
        const seen = area(overlap(box, { x0: 0, y0: 0, x1: FILM_W, y1: FILM_H })) / Math.max(1, area(box));
        if (seen < 0.9) { told.add(a.id); problems.push(`A(z) ${i + 1}. mondatban a "${a.id}" felirat a mozdulatakor ${seen < 0.1 ? "nincs a képen" : "kilóg a képből"} (${cam}).`); }
        else if (box.y1 > FILM_CAPTION_Y + 25) { told.add(a.id); problems.push(`A(z) ${i + 1}. mondatban a "${a.id}" felirat a képernyő aljára, a mesélő szövegének sávjába ér (${cam}).`); }
      }
    }
    const { shown } = visible(end);
    for (let p = 0; p < shown.length; p++) for (let q = p + 1; q < shown.length; q++) {
      const cut = area(overlap(shown[p].box, shown[q].box)), small = Math.min(area(shown[p].box), area(shown[q].box));
      if (cut > small * 0.4) problems.push(`A(z) ${i + 1}. mondat végén a "${shown[p].a.id}" és a "${shown[q].a.id}" felirat egymáson van.`);
    }
  });
  return problems;
}

const allTexts = (cast: readonly FilmActor[]) => cast.flatMap((a) => (a.kind === "group" ? a.kids : [a])).flatMap((a) => (a.kind === "text" ? [a.t] : []));
/** A rendezés összes gépi kapuja. Üres lista: rendben. */
export function filmProblems(draft: FilmDraft, source: string, heading: string): string[] {
  const problems = filmReferenceProblems(draft.cast, draft.lines);
  if (problems.length) return problems;
  const known = new Set(numbersOf(`${heading}\n${source}`)), says = draft.lines.map((l) => l.say), shown = [...allTexts(draft.cast), ...draft.lines.flatMap((l) => l.acts.flatMap((a) => (a.t ? [a.t] : [])))];
  const unknown = [...new Set([...says, ...shown].flatMap(numbersOf))].filter((x) => !known.has(x) && !(Number.isInteger(Number(x)) && Number(x) >= 0 && Number(x) <= 12) && !/^10+$/.test(x) && !digitsOf(known, x));
  if (unknown.length) problems.push(`Ezek a számok nem szerepelnek a fejezet szövegében: ${unknown.slice(0, 8).join(", ")}. Csak a fejezet számadatait használd.`);
  for (const [pattern, name] of CLIP_FORBIDDEN_TEXT) if ([draft.title, ...says, ...shown].some((t) => pattern.test(t))) problems.push(`A szövegekben nem lehet ${name}.`);
  const total = says.reduce((sum, s) => sum + s.length, 0);
  if (total > FILM_LIMITS.total) problems.push(`Az elmondott szöveg összesen legfeljebb ${FILM_LIMITS.total} karakter lehet (most ${total}).`);
  draft.lines.forEach((line, i) => {
    const at = `A(z) ${i + 1}. mondat`;
    if (line.say.length > FILM_LIMITS.say) problems.push(`${at} legfeljebb ${FILM_LIMITS.say} karakter lehet (most ${line.say.length}).`);
    if (/[<>=+]/.test(line.say)) problems.push(`${at} szövegében a jelet szavakkal mondd.`);
    if (/\d\.\s*\p{Ll}/u.test(line.say)) problems.push(`${at} szövegében a sorszámot szavakkal írd.`);
    if (CLIP_SELF_INTRO.test(line.say)) problems.push(`${at}: senki ne mutatkozzon be.`);
    if (line.acts.length < 2) problems.push(`${at} alatt legalább 2 mozdulat kell.`);
    const words = sayWords(line.say), lost = line.acts.flatMap((a) => (a.on && wordIndex(words, a.on) < 0 ? [a.on] : []));
    if (lost.length) problems.push(`${at} mozdulatainak szava nem hangzik el: ${[...new Set(lost)].slice(0, 5).map((w) => `"${w}"`).join(", ")}.`);
  });
  const cams = draft.lines.flatMap((l) => l.acts).filter((a) => a.cam).length;
  if (cams < FILM_LIMITS.cams) problems.push(`Legalább ${FILM_LIMITS.cams} kameramozgás kell (most ${cams}).`);
  const reach = Math.max(...expandCast(draft.cast).map((a) => a.y));
  if (reach > 40_000) problems.push("Hibás koordináta.");
  return [...problems, ...filmLayoutProblems({ cast: draft.cast, steps: draft.lines })];
}
/** Írásbeli műveletnél a szám jegyenként is a képen áll („3845” → 3, 8, 4, 5; részösszeg: „16”). */
const digitsOf = (known: ReadonlySet<string>, x: string) => /^\d{1,2}$/.test(x) && [...known].some((k) => k.length > 2 && /^\d+$/.test(k));

/** A felismerő szóidői a `say` szavaira illesztve („három” ~ „3”, „18/24-et” ~ „18 huszonnegyedet”); a kimaradó szó ideje a szomszédokból. */
export function alignWords(say: string, heard: ReadonlyArray<{ w: string; t: number }>, ms: number, spoken: (s: string) => string): Array<{ w: string; t: number }> {
  const words = sayWords(say), tokens = heard.flatMap((h) => { const w = norm(spoken(h.w)); return w ? [{ w, t: h.t }] : []; });
  const forms = words.map((w) => norm(spoken(w)));
  const like = (a: string, b: string) => { if (a === b) return 1; let k = 0; while (k < Math.min(a.length, b.length) && a[k] === b[k]) k++; const share = k / Math.max(a.length, b.length); return k >= 2 && share >= 0.5 ? share : k === Math.min(a.length, b.length) && k >= 3 ? 0.5 : -1; };
  const N = forms.length, M = tokens.length, D = Array.from({ length: N + 1 }, () => new Array<number>(M + 1).fill(0));
  for (let i = N - 1; i >= 0; i--) for (let j = M - 1; j >= 0; j--) D[i][j] = Math.max(D[i + 1][j], D[i][j + 1], D[i + 1][j + 1] + like(forms[i], tokens[j].w));
  const T: Array<number | null> = new Array(N).fill(null);
  for (let i = 0, j = 0; i < N && j < M;) {
    const s = like(forms[i], tokens[j].w);
    if (s > 0 && Math.abs(D[i][j] - D[i + 1][j + 1] - s) < 1e-9) { T[i] = tokens[j].t; i++; j++; } else if (D[i][j] === D[i + 1][j]) i++; else j++;
  }
  const at: number[] = [];
  let p = 0;
  for (const w of words) { at.push(p); p += w.length + 1; }
  const known = [{ p: -1, t: Math.min(150, ms) }, ...T.flatMap((t, i) => (t === null ? [] : [{ p: at[i], t }])), { p, t: ms }];
  return words.map((w, i) => {
    const t = T[i] ?? (() => { const a = [...known].reverse().find((k) => k.p < at[i])!, b = known.find((k) => k.p > at[i])!; return a.t + ((b.t - a.t) * (at[i] - a.p)) / Math.max(1, b.p - a.p); })();
    return { w: w.slice(0, 60), t: Math.max(0, Math.min(60_000, Math.round(t))) };
  });
}

import { useEffect, useMemo, type ReactNode } from "react";
import { logger } from "@/lib/logger";

import {
  moonLitPath,
  parseVisualParams,
  type CycleParams,
  type LabeledShapeParams,
  type NumberLineParams,
  readBarChartParams,
  readVennParams,
} from "@shared/lesson-visual-params";
import { sanitizeIllustration } from "@shared/illustration-svg";
import { needsExtraZero, numberLineLabelFlags } from "@shared/number-line-labels";
import { formatBarValue, layoutBarChart } from "./bar-layout";
import { layoutVenn, type VennRegionKey } from "./venn-layout";

/**
 * Spec 2026-09-24 (docs/specs/2026-09-24-magyarazo-abrak.md, 1. szelet): magyarázó ábrák.
 *
 * Mért hiány: a holdciklushoz egyetlen címke nélküli kör készült (a régi `geometry` rajzoló).
 * Ezek a rajzolók a fogalmat mutatják — fázisokat körben, címkézett méreteket, arányokat,
 * halmazokat —, csak érvényes paraméterből rajzolnak, és kitalált alapértéket soha nem mutatnak:
 * hibás adatnál nincs ábra (a szerver kapuja ezt jelzi a készítőnek).
 *
 * Olvashatóság: minden ábra `viewBox`-szal skálázódik; a hosszabb szöveg az SVG ALATT, HTML-listában
 * van, így 375 px szélességen sem fedi egymást.
 */

type AnimProps = { params: Record<string, unknown>; caption: string };

const FRAME = "motion-safe:animate-draw border rounded-lg bg-card p-4 motion-reduce:animate-none";
const ACCENT = "#10b981";
const PALETTE = ["#0ea5e9", "#f59e0b", "#10b981", "#8b5cf6", "#ef4444", "#14b8a6", "#ec4899", "#84cc16", "#6366f1", "#f97316", "#06b6d4", "#a855f7"];
const MOON_LIT = "#facc15";
const MOON_DARK = "#475569";

/** Split a label into at most two lines near the middle, for SVG text that cannot wrap. */
function twoLines(text: string, max = 14): string[] {
  if (text.length <= max) return [text];
  const words = text.split(/\s+/);
  let best: [string, string] = [text, ""];
  let bestScore = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(" "), b = words.slice(i).join(" ");
    const score = Math.max(a.length, b.length);
    if (score < bestScore) { bestScore = score; best = [a, b]; }
  }
  return best[1] ? best : [text];
}

function Caption({ caption }: { caption: string }) {
  return caption ? <figcaption className="text-sm text-muted-foreground mt-2">{caption}</figcaption> : null;
}

/* ------------------------------------------------------------------ cycle */

function Moon({ cx, cy, r, lit, waxing }: { cx: number; cy: number; r: number; lit: number; waxing: boolean }) {
  const d = moonLitPath(cx, cy, r, lit, waxing);
  return (
    <g>
      <circle cx={cx} cy={cy} r={r} fill={MOON_DARK} stroke="currentColor" strokeOpacity="0.35" strokeWidth="1" />
      {d && <path d={d} fill={MOON_LIT} />}
    </g>
  );
}

/*
 * Spec 2026-09-30 (docs/specs/2026-09-30-korforgas-felirat-utkozes.md): a fázisfelirat elrendezése.
 * Mért hiba (Mezopotámia, 1280 px): a rögzített helyű, szélen befelé tolt kétsoros felirat a számozott
 * körre csúszott. Most a felirat a kör külső oldalára kerül (kör sugara + margó, a sugár irányában), és
 * ütközésnél (szél, kör, jelvény, középfelirat, másik felirat, nyilas gyűrű) elfordul / kijjebb megy;
 * ha így sem fér el, a gyűrű sugara csökken.
 */
const CYCLE_W = 400, CYCLE_H = 400, CYCLE_R_MAX = 104, CYCLE_R_MIN = 60;
const LINE_H = 24, ASCENT = 17, DESCENT = 5, CHAR_EM = 0.62, EDGE = 2, GAP = 2;
const BADGE_R = 13;

type Box = { l: number; t: number; r: number; b: number };
type Circle = { x: number; y: number; r: number };
export type CycleLabelLayout = { lines: string[]; x: number; top: number };
/**
 * Az elrendezés minősége (review #199): `exact` — minden kemény feltétel teljesül (E3 is); `drift` — nincs
 * átfedés/levágás, de egy feliratsor közelebb esik egy szomszéd körhöz (a legkisebb elcsúszással); `overlap`
 * — a 6. döntés harmadik lépcsője, a legkisebb átfedés-mértékű jelöltekkel.
 */
export type CycleFit = "exact" | "drift" | "overlap";
export type CycleLayout = { R: number; node: number; fit: CycleFit; labels: CycleLabelLayout[] };

/** Két doboz behatolási mélysége (GAP-pel bővítve); 0, ha nem érnek össze. */
const boxDepth = (a: Box, b: Box) => Math.max(0, Math.min(a.r + GAP - b.l, b.r + GAP - a.l, a.b + GAP - b.t, b.b + GAP - a.t));
const boxCircleHit = (b: Box, c: Circle) =>
  Math.hypot(Math.max(b.l, Math.min(c.x, b.r)) - c.x, Math.max(b.t, Math.min(c.y, b.b)) - c.y) < c.r + GAP;
/** A doboz legközelebbi pontjának távolsága a középponttól. */
const boxDist = (b: Box, x: number, y: number) => Math.hypot(Math.max(b.l, Math.min(x, b.r)) - x, Math.max(b.t, Math.min(y, b.b)) - y);

/** A középső felirat (és holdábránál a Föld-kör) — a rajzolással azonos geometria. */
function cycleCenter(center: string | undefined, hasMoon: boolean): { boxes: Box[]; circles: Circle[] } {
  const cx = CYCLE_W / 2, c = CYCLE_H / 2;
  if (!center) return { boxes: [], circles: [] };
  const lines = twoLines(center, 16);
  const size = hasMoon ? 16 : 17;
  const w = Math.max(...lines.map((l) => l.length)) * size * CHAR_EM;
  const first = hasMoon ? c + 52 - (lines.length - 1) * 10 : c + 6 - (lines.length - 1) * 11;
  const last = first + (lines.length - 1) * (hasMoon ? 21 : 22);
  return {
    boxes: [{ l: cx - w / 2, r: cx + w / 2, t: first - size - 1, b: last + DESCENT + 1 }],
    circles: hasMoon ? [{ x: cx, y: c, r: 30 }] : [],
  };
}

const PHASE_ANGLE = (i: number, n: number) => (i / n) * 2 * Math.PI - Math.PI / 2;

/** Tiszta elrendező: gyűrűsugár és feliratdobozok. Sosem dob, sosem hagy ki feliratot. */
export function layoutCycle(labels: string[], center: string | undefined, hasMoon: boolean): CycleLayout {
  const n = labels.length, node = n > 8 ? 18 : 22, cx = CYCLE_W / 2, c = CYCLE_H / 2;
  const mid = cycleCenter(center, hasMoon);
  const texts = labels.map((label, i) => {
    const a = PHASE_ANGLE(i, n);
    const lines = twoLines(label, Math.abs(Math.cos(a)) < 0.3 ? 9 : 6);
    return { a, lines, w: Math.max(...lines.map((l) => l.length)) * 16 * CHAR_EM, h: (lines.length - 1) * LINE_H + ASCENT + DESCENT };
  });
  const offsets = [0, 15, -15, 30, -30, 45, -45, 60, -60, 75, -75, 90, -90];
  const tries = offsets.flatMap((off) => [0, 6, 12].map((extra) => ({ off, extra, cost: Math.abs(off) / 15 + extra / 6 })))
    .sort((p, q) => p.cost - q.cost);

  const circlesAt = (R: number): Circle[] => labels.flatMap((_, i) => {
    const a = PHASE_ANGLE(i, n), x = cx + R * Math.cos(a), y = c + R * Math.sin(a);
    return [{ x, y, r: node }, { x: x + node * 0.72, y: y - node * 0.72, r: BADGE_R }];
  });
  // A gyűrű használható, ha a körök nem érnek egymáshoz és a középfelirathoz.
  const ringOk = (R: number) => {
    const cs = circlesAt(R);
    const nodes = cs.filter((_, k) => k % 2 === 0);
    if (nodes.length > 1 && Math.hypot(nodes[0].x - nodes[1].x, nodes[0].y - nodes[1].y) < 2 * node + 6) return false;
    return cs.every((ci) => mid.boxes.every((b) => !boxCircleHit(b, ci)) && mid.circles.every((m) => Math.hypot(m.x - ci.x, m.y - ci.y) >= m.r + ci.r + GAP));
  };

  // Review #199: mennyiségi mérték (egységben, behatolási mélységek összege) két részre bontva:
  // `hit` = kilógás a rajzterületből + kör/jelvény/középfelirat/másik felirat/nyilas gyűrű átfedése;
  // `stray` = mennyivel van egy feliratsor közepe közelebb egy MÁSIK fázis-körhöz, mint a sajátjához (E3).
  // `exact`: az első jelölt, ahol mindkettő 0. `drift`: a hit = 0 jelöltek közül a legkisebb stray (és a
  // gyűrűsugarak közül a legkisebb összes stray-t adó).
  // `overlap` (végső tartalék): lexikografikusan a legkisebb (hit, stray) — nem az első, legkevesebb
  // feltételt sértő jelölt. A sorrend oka: takarás/levágás rosszabb, mint az elcsúszás.
  const place = (R: number, ring: boolean, fit: CycleFit): { labels: CycleLabelLayout[]; stray: number } | null => {
    const circles = [...circlesAt(R), ...mid.circles];
    const nodes = texts.map((t) => ({ x: cx + R * Math.cos(t.a), y: c + R * Math.sin(t.a) }));
    const placed: Box[] = [...mid.boxes];
    const out: CycleLabelLayout[] = [];
    let strayTotal = 0;
    const measure = (box: Box, i: number, lineCount: number) => {
      let hit = Math.max(0, EDGE - box.l) + Math.max(0, EDGE - box.t)
        + Math.max(0, box.r - (CYCLE_W - EDGE)) + Math.max(0, box.b - (CYCLE_H - EDGE));
      for (const ci of circles) hit += Math.max(0, ci.r + GAP - boxDist(box, ci.x, ci.y));
      for (const pb of placed) hit += boxDepth(box, pb);
      if (ring) hit += Math.max(0, R + 4 - boxDist(box, cx, c));
      let stray = 0;
      const mx = (box.l + box.r) / 2;
      for (let k = 0; k < lineCount; k++) {
        const my = box.t + k * LINE_H + (ASCENT + DESCENT) / 2;
        const own = Math.hypot(nodes[i].x - mx, nodes[i].y - my);
        for (const [j, o] of nodes.entries()) if (j !== i) stray += Math.max(0, own + GAP - Math.hypot(o.x - mx, o.y - my));
      }
      return { hit, stray };
    };
    for (const [i, t] of texts.entries()) {
      const { x: nx, y: ny } = nodes[i];
      let chosen: { box: Box; hit: number; stray: number } | null = null;
      for (const tr of tries) {
        const th = t.a + (tr.off * Math.PI) / 180, ux = Math.cos(th), uy = Math.sin(th);
        const s = Math.abs(ux) * t.w / 2 + Math.abs(uy) * t.h / 2, d = node + 8 + tr.extra + s;
        const bx = nx + ux * d, by = ny + uy * d;
        const box = { l: bx - t.w / 2, r: bx + t.w / 2, t: by - t.h / 2, b: by + t.h / 2 };
        const m = measure(box, i, t.lines.length);
        if (m.hit === 0 && m.stray === 0) { chosen = { box, ...m }; break; }
        if (fit === "exact" || (fit === "drift" && m.hit > 0)) continue;
        if (!chosen || m.hit < chosen.hit || (m.hit === chosen.hit && m.stray < chosen.stray)) chosen = { box, ...m };
      }
      if (!chosen) return null;
      strayTotal += chosen.stray;
      placed.push(chosen.box);
      out[i] = { lines: t.lines, x: (chosen.box.l + chosen.box.r) / 2, top: chosen.box.t };
    }
    return { labels: out, stray: strayTotal };
  };

  // Review #199: a nyíl mindkét végén (node + 8)/R szöghézag van; ha a kettő eléri a fázisok közti
  // 2π/n szöget, a nyíl visszafelé fordul. Ezért R > n·(node + 8)/π (12 fázisnál ≈ 99,3; R_MAX ennél nagyobb).
  const arrowMinR = (n * (node + 8)) / Math.PI;
  const radii: number[] = [];
  for (let R = CYCLE_R_MAX; R >= CYCLE_R_MIN; R -= 4) if (R === CYCLE_R_MAX || (R > arrowMinR && ringOk(R))) radii.push(R);
  for (const ring of [true, false]) for (const R of radii) {
    const got = place(R, ring, "exact");
    if (got) return { R, node, fit: "exact", labels: got.labels };
  }
  let drift: { R: number; labels: CycleLabelLayout[]; stray: number } | null = null;
  for (const ring of [true, false]) for (const R of radii) {
    const got = place(R, ring, "drift");
    if (got && (!drift || got.stray < drift.stray)) drift = { R, ...got };
  }
  if (drift) return { R: drift.R, node, fit: "drift", labels: drift.labels };
  return { R: CYCLE_R_MAX, node, fit: "overlap", labels: place(CYCLE_R_MAX, false, "overlap")!.labels };
}

export function CycleAnim({ params, caption }: AnimProps) {
  const p = useMemo(() => parseVisualParams("cycle", params) as CycleParams | null, [params]);
  const hasMoon = !!p?.phases.some((ph) => ph.moon !== undefined);
  const layout = useMemo(() => (p ? layoutCycle(p.phases.map((ph) => ph.label), p.center, hasMoon) : null), [p, hasMoon]);
  if (!p || !layout) return null;
  const n = p.phases.length;
  // 400×400 rajzterület: 375 px-es telefonon (≈ 0,77-es skála) a 16-os betű ≈ 12 px marad (böngészőben mérve).
  const W = CYCLE_W, H = CYCLE_H, cx = W / 2, c = H / 2, { R, node } = layout;
  const at = (i: number) => {
    const a = PHASE_ANGLE(i, n);
    return { x: cx + R * Math.cos(a), y: c + R * Math.sin(a), a };
  };
  return (
    <figure className={FRAME} data-anim="cycle">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto max-w-lg mx-auto block" role="img" aria-label={caption}>
        <defs>
          <marker id="cycle-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M0 0 L10 5 L0 10 z" fill="currentColor" fillOpacity="0.55" />
          </marker>
        </defs>
        {p.phases.map((_, i) => {
          // Arrow along the ring from phase i to i+1, clear of both nodes.
          const gap = (node + 8) / R;
          const a0 = at(i).a + gap, a1 = at(i + 1).a - gap;
          const x0 = cx + R * Math.cos(a0), y0 = c + R * Math.sin(a0), x1 = cx + R * Math.cos(a1), y1 = c + R * Math.sin(a1);
          return <path key={`arc-${i}`} d={`M${x0} ${y0} A${R} ${R} 0 0 1 ${x1} ${y1}`} fill="none" stroke="currentColor" strokeOpacity="0.45" strokeWidth="2" markerEnd="url(#cycle-arrow)" />;
        })}
        {p.center && (
          hasMoon ? (
            <g>
              <circle cx={cx} cy={c} r={30} fill="#0ea5e9" />
              <path d={`M${cx - 18} ${c - 8} q10 -10 22 -2 q8 6 -4 14 q-12 6 -18 -12`} fill="#22c55e" opacity="0.85" />
              {twoLines(p.center, 16).map((line, k, all) => (
                <text key={k} x={cx} y={c + 52 + k * 21 - (all.length - 1) * 10} textAnchor="middle" fontSize="16" fontWeight="600" fill="currentColor">{line}</text>
              ))}
            </g>
          ) : (
            twoLines(p.center, 16).map((line, k, all) => (
              <text key={k} x={cx} y={c + 6 + k * 22 - (all.length - 1) * 11} textAnchor="middle" fontSize="17" fontWeight="700" fill="currentColor">{line}</text>
            ))
          )
        )}
        {p.phases.map((phase, i) => {
          const { x, y } = at(i);
          const label = layout.labels[i];
          const color = PALETTE[i % PALETTE.length];
          return (
            <g key={i} data-phase={i}>
              {phase.moon !== undefined
                ? <Moon cx={x} cy={y} r={node} lit={phase.moon} waxing={phase.waxing ?? true} />
                : <circle cx={x} cy={y} r={node} fill={color} fillOpacity="0.9" />}
              {/* Témától független jelvény (mérve: a --card a lecke témájától eltérhet, 1,2:1 kontraszt). */}
              <circle cx={x + node * 0.72} cy={y - node * 0.72} r={13} fill="#ffffff" stroke={color} strokeWidth="2.5" />
              <text x={x + node * 0.72} y={y - node * 0.72 + 5.5} textAnchor="middle" fontSize="16" fontWeight="700" fill="#1e293b">{i + 1}</text>
              {label.lines.map((line, k) => (
                <text key={k} x={label.x} y={label.top + ASCENT + k * LINE_H} textAnchor="middle" fontSize="16" fontWeight="600" fill="currentColor">{line}</text>
              ))}
            </g>
          );
        })}
      </svg>
      {p.phases.some((ph) => ph.note) && (
        <ol className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
          {p.phases.map((ph, i) => (
            <li key={i}><span className="font-semibold">{i + 1}. {ph.label}</span>{ph.note ? ` – ${ph.note}` : ""}</li>
          ))}
        </ol>
      )}
      <Caption caption={caption} />
    </figure>
  );
}

/* ------------------------------------------------------------ labeledShape */

const labelOf = (v: number | string | undefined, unit?: string) =>
  v === undefined ? "" : typeof v === "number" ? `${v}${unit ? ` ${unit}` : ""}` : v;
const numOf = (v: number | string | undefined) => {
  if (typeof v === "number") return v;
  const m = typeof v === "string" ? /-?\d+(?:[.,]\d+)?/.exec(v) : null;
  return m ? Number(m[0].replace(",", ".")) : undefined;
};

/** Proportional sizes that always fit: the larger side gets `max`, the smaller never below 35 %. */
function fitSizes(values: Array<number | undefined>, max: number): number[] {
  const known = values.filter((v): v is number => typeof v === "number" && v > 0);
  const top = known.length ? Math.max(...known) : 1;
  return values.map((v) => (typeof v === "number" && v > 0 ? Math.max(0.35, v / top) : 0.7) * max);
}

export function LabeledShapeAnim({ params, caption }: AnimProps) {
  const p = parseVisualParams("labeledShape", params) as LabeledShapeParams | null;
  if (!p) return null;
  const stroke = "currentColor";
  const tag = (x: number, y: number, text: string, anchor: "start" | "middle" | "end" = "middle") =>
    // A bővített nézetdobozban 16 egység: kis kijelzőn (360 px) is ≥ 12 px marad.
    text ? <text x={x} y={y} textAnchor={anchor} fontSize="16" fontWeight="700" fill="currentColor">{text}</text> : null;
  let body: ReactNode;
  // Websuli Design: az alakzat melletti feliratoknak (pl. a téglatest „6 egység” magassága) mindkét oldalon 36 egység hely jut —
  // a feliratok az évfolyam fontjával (Inter / Atkinson Hyperlegible Next) is a nézetdobozon belül maradnak (mérve: Interrel a bal szélen kilógott).
  let view = "-36 0 392 240";
  if (p.shape === "circle") {
    const r = 80;
    body = (
      <g>
        <circle cx={160} cy={120} r={r} fill={ACCENT} fillOpacity="0.12" stroke={stroke} strokeWidth="2.5" />
        <circle cx={160} cy={120} r={3.5} fill={stroke} />
        <line x1={160} y1={120} x2={160 + r} y2={120} stroke={ACCENT} strokeWidth="2.5" />
        {tag(160 + r / 2, 112, labelOf(p.radius, p.unit))}
      </g>
    );
  } else if (p.shape === "triangle") {
    const [w, h] = fitSizes([numOf(p.width), numOf(p.height)], 200);
    const x0 = 160 - w / 2, y0 = 200, apex = { x: 160 - w * 0.15, y: y0 - Math.min(h, 170) };
    const v = p.vertices ?? [];
    body = (
      <g>
        <polygon points={`${x0},${y0} ${x0 + w},${y0} ${apex.x},${apex.y}`} fill={ACCENT} fillOpacity="0.12" stroke={stroke} strokeWidth="2.5" />
        <line x1={apex.x} y1={apex.y} x2={apex.x} y2={y0} stroke={ACCENT} strokeWidth="2" strokeDasharray="5 4" />
        <rect x={apex.x} y={y0 - 10} width={10} height={10} fill="none" stroke={ACCENT} strokeWidth="1.5" />
        {tag(160, y0 + 22, labelOf(p.width, p.unit))}
        {tag(apex.x + 8, (apex.y + y0) / 2, labelOf(p.height, p.unit), "start")}
        {v[0] && tag(x0 - 6, y0 + 4, v[0], "end")}
        {v[1] && tag(x0 + w + 6, y0 + 4, v[1], "start")}
        {v[2] && tag(apex.x, apex.y - 8, v[2])}
      </g>
    );
  } else if (p.shape === "cuboid") {
    const [w, h, d] = fitSizes([numOf(p.width), numOf(p.height), numOf(p.depth)], 150);
    const dx = d * 0.5, dy = d * 0.35;
    const x0 = 160 - (w + dx) / 2, y0 = 40 + dy + (170 - h - dy) / 2 + h;
    const front = `${x0},${y0} ${x0 + w},${y0} ${x0 + w},${y0 - h} ${x0},${y0 - h}`;
    const top = `${x0},${y0 - h} ${x0 + w},${y0 - h} ${x0 + w + dx},${y0 - h - dy} ${x0 + dx},${y0 - h - dy}`;
    const side = `${x0 + w},${y0} ${x0 + w + dx},${y0 - dy} ${x0 + w + dx},${y0 - h - dy} ${x0 + w},${y0 - h}`;
    const layers = p.layers ?? 0;
    view = "-36 0 392 250";
    body = (
      <g strokeLinejoin="round">
        <polygon points={front} fill={ACCENT} fillOpacity="0.16" stroke={stroke} strokeWidth="2.5" />
        <polygon points={top} fill={ACCENT} fillOpacity="0.28" stroke={stroke} strokeWidth="2.5" />
        <polygon points={side} fill={ACCENT} fillOpacity="0.08" stroke={stroke} strokeWidth="2.5" />
        {Array.from({ length: Math.max(0, layers - 1) }, (_, k) => {
          const y = y0 - (h * (k + 1)) / layers;
          return <polyline key={k} points={`${x0},${y} ${x0 + w},${y} ${x0 + w + dx},${y - dy}`} fill="none" stroke={stroke} strokeOpacity="0.4" strokeWidth="1.2" />;
        })}
        {tag(x0 + w / 2, y0 + 22, labelOf(p.width, p.unit))}
        {tag(x0 - 8, y0 - h / 2 + 5, labelOf(p.height, p.unit), "end")}
        {tag(x0 + w + dx / 2 + 8, y0 - dy / 2 + 12, labelOf(p.depth, p.unit), "start")}
      </g>
    );
  } else {
    const square = p.shape === "square";
    const [w, h] = square ? [180, 180] : fitSizes([numOf(p.width), numOf(p.height)], 210);
    const x0 = 160 - w / 2, y0 = 120 - Math.min(h, 180) / 2, hh = Math.min(h, 180);
    const v = p.vertices ?? [];
    body = (
      <g>
        <rect x={x0} y={y0} width={w} height={hh} fill={ACCENT} fillOpacity="0.12" stroke={stroke} strokeWidth="2.5" />
        {tag(160, y0 + hh + 22, labelOf(p.width, p.unit))}
        {tag(x0 - 8, y0 + hh / 2 + 5, labelOf(square ? p.width : p.height, p.unit), "end")}
        {v.slice(0, 4).map((name, k) => {
          const pts = [[x0, y0 + hh], [x0 + w, y0 + hh], [x0 + w, y0], [x0, y0]][k];
          return <text key={k} x={pts[0] + (k === 0 || k === 3 ? -6 : 6)} y={pts[1] + (k < 2 ? 16 : -6)} textAnchor={k === 0 || k === 3 ? "end" : "start"} fontSize="14" fontWeight="700" fill="currentColor">{name}</text>;
        })}
      </g>
    );
  }
  return (
    <figure className={FRAME} data-anim="labeledShape">
      <svg viewBox={view} className="w-full h-auto max-w-md mx-auto block" role="img" aria-label={caption}>{body}</svg>
      {p.note && <p className="text-sm mt-1">{p.note}</p>}
      <Caption caption={caption} />
    </figure>
  );
}

/* ---------------------------------------------------------------- barChart */

export function BarChartAnim({ params, caption }: AnimProps) {
  const p = readBarChartParams(params);
  if (!p) return null;
  // HALMAZ-ABRA-FELIRAT-ATFEDES: the category labels are wrapped to their own slot (bar-layout.ts); if one cannot fit, the bars are
  // numbered and the names (and, if needed, the values) are listed under the chart.
  const L = layoutBarChart(p.bars);
  const max = Math.max(...p.bars.map((b) => b.value), 1);
  const avg = p.average === true ? p.bars.reduce((s, b) => s + b.value, 0) / p.bars.length : typeof p.average === "number" ? p.average : undefined;
  const y = (v: number) => L.top + (L.axisY - L.top) * (1 - v / max);
  const unit = p.unit ? ` ${p.unit}` : "";
  return (
    <figure className={FRAME} data-anim="barChart">
      <svg viewBox={`0 0 ${L.width} ${L.height}`} className="w-full h-auto max-w-md mx-auto block" role="img" aria-label={caption}>
        <line x1={L.left} y1={L.axisY} x2={L.width - L.left} y2={L.axisY} stroke="currentColor" strokeOpacity="0.5" />
        {p.bars.map((b, i) => {
          const x = L.left + L.slot * i + (L.slot - L.barWidth) / 2;
          const lab = L.labels[i];
          return (
            <g key={i}>
              <rect x={x} y={y(b.value)} width={L.barWidth} height={L.axisY - y(b.value)} rx="4" fill={PALETTE[i % PALETTE.length]} />
              {!L.valuesInLegend && <text x={x + L.barWidth / 2} y={y(b.value) - 6} textAnchor="middle" fontSize={L.valueSize} fontWeight="700" fill="currentColor">{formatBarValue(b.value)}</text>}
              <text x={x + L.barWidth / 2} y={lab.y} textAnchor="middle" fontSize={lab.size} fontWeight={L.numbered ? 700 : 400} fill="currentColor">
                {lab.lines.map((line, k) => <tspan key={k} x={x + L.barWidth / 2} y={Math.round((lab.y + k * lab.lineHeight) * 10) / 10}>{line}</tspan>)}
              </text>
            </g>
          );
        })}
        {avg !== undefined && avg <= max && (
          <line x1={L.left} y1={y(avg)} x2={L.width - L.left} y2={y(avg)} stroke="#ef4444" strokeWidth="2.5" strokeDasharray="7 5" />
        )}
      </svg>
      {L.numbered && (
        <ol className="mt-2 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2 [overflow-wrap:anywhere]" data-bar-legend>
          {p.bars.map((b, i) => (
            <li key={i}>
              <span className="font-bold mr-1">{i + 1}.</span>
              <span>{b.label}{L.valuesInLegend ? `: ${formatBarValue(b.value)}${unit}` : ""}</span>
            </li>
          ))}
        </ol>
      )}
      {/* Az átlag felirata a rajz alatt: az oszlopok értékcímkéivel így sosem fedik egymást (mérve: „480” × „átlag”). */}
      {avg !== undefined && avg <= max && (
        <p className="mt-1 text-sm font-semibold text-red-600 dark:text-red-400"><span aria-hidden="true">– – </span>átlag: {formatBarValue(avg)}{unit}</p>
      )}
      <Caption caption={caption} />
    </figure>
  );
}

/* -------------------------------------------------------------------- venn */

export function VennAnim({ params, caption }: AnimProps) {
  const p = readVennParams(params);
  if (!p) return null;
  const L = layoutVenn(p);
  // HALMAZ-ABRA-FELIRAT-ATFEDES: every text comes from the deterministic layout (venn-layout.ts); one <tspan> per wrapped line.
  return (
    <figure className={FRAME} data-anim="venn">
      <svg viewBox={`0 0 ${L.width} ${L.height}`} className="w-full h-auto max-w-md mx-auto block" role="img" aria-label={caption}>
        <rect x="4" y="4" width={L.width - 8} height={L.height - 8} rx="10" fill="none" stroke="currentColor" strokeOpacity="0.35" />
        {L.circles.map((ci, i) => (
          <circle key={i} cx={ci.x} cy={ci.y} r={ci.r} fill={PALETTE[i]} fillOpacity="0.22" stroke={PALETTE[i]} strokeWidth="2.5" />
        ))}
        {L.texts.map((t) => (
          <text key={t.key} x={t.x} y={t.y} textAnchor={t.anchor} fontSize={t.size} fontWeight={t.bold ? 700 : 400} fill="currentColor"
            fillOpacity={t.role === "universe" ? 0.85 : undefined} data-venn-role={t.role} data-venn-region={t.role === "region" || t.role === "none" ? t.key : undefined}>
            {t.lines.map((line, i) => <tspan key={i} x={t.x} y={round(t.y + i * t.lineHeight)}>{line}</tspan>)}
          </text>
        ))}
      </svg>
      {L.legend.length > 0 && (
        <ul className="mt-2 space-y-1 text-base [overflow-wrap:anywhere]">
          {L.legend.map((e) => (
            <li key={e.key} data-venn-legend={e.key}>
              <span className="font-bold mr-1">{e.marker}</span>
              <span>{regionName(e.key, p.sets)}: {e.value}</span>
            </li>
          ))}
        </ul>
      )}
      <Caption caption={caption} />
    </figure>
  );
}

const round = (n: number) => Math.round(n * 10) / 10;
/** Plain-language name of a Venn region for the legend under the figure. */
function regionName(key: VennRegionKey, sets: string[]): string {
  if (key === "none") return "egyik sem";
  const names = [...key].map((c) => sets["ABC".indexOf(c)]);
  if (names.length === 1) return `csak ${names[0]}`;
  const included = names.join(" és ");
  if (sets.length === 3 && names.length === 2) {
    const excluded = [..."ABC"].findIndex((c) => !key.includes(c));
    return `${included}, de nem ${sets[excluded]}`;
  }
  return included;
}

/* -------------------------------------------------------------- numberLine */

export function RichNumberLineAnim({ params, caption }: AnimProps) {
  const p = parseVisualParams("numberLine", params) as NumberLineParams | null;
  if (!p) return null;
  const W = 340, pad = 26, base = 66;
  const x = (v: number) => pad + ((v - p.from) / (p.to - p.from)) * (W - 2 * pad);
  const step = p.step ?? (p.to - p.from) / 10;
  const ticks = Array.from({ length: Math.floor((p.to - p.from) / step + 1e-9) + 1 }, (_, i) => p.from + i * step);
  // Spec 2026-11-10 (J3): a feliratok a szép lépés (1/2/5 × 10^k) többszörösei, 0-ra horgonyozva; az osztásvonalak a szerzői lépést követik.
  const labelled = numberLineLabelFlags(ticks, step);
  const fmt = (v: number) => `${Math.round(v * 100) / 100}`.replace(".", ",");
  // Élő mérés (Opus 5.5-ábra, 2026-09-24): a jobb szélső jelölés felirata („1 évszázad”) levágódott.
  // A felirat középpontját a becsült szélesség felével a rajzterületen belül tartjuk.
  const inside = (cx: number, text: string, size: number) => {
    const half = (text.length * size * 0.56) / 2;
    return Math.min(W - 4 - half, Math.max(4 + half, cx));
  };
  // Élő mérés (Opus 5.5, 2026-09-24): tíz szomszédos „1 évszázad” ugrás felirata egymásra csúszott. A felirat
  // előbb a saját helyére, ütközéskor egy sorral feljebb kerül; ha ott is ütközne, csak az ív marad.
  const placed: Array<{ x0: number; x1: number; y: number }> = [];
  // Ugyanaz a felirat ≥ 3 ugráson (pl. tízszer „1 évszázad”): elég egyszer kiírni, az ívek mutatják az ismétlést.
  const labelCount = new Map<string, number>();
  for (const j of p.jumps ?? []) if (j.label) labelCount.set(j.label, (labelCount.get(j.label) ?? 0) + 1);
  const shown = new Set<string>();
  const jumpLabels = (p.jumps ?? []).map((j, i) => {
    const x0 = x(j.from), x1 = x(j.to), h = Math.min(40, Math.abs(x1 - x0) / 2 + 10);
    if (!j.label || ((labelCount.get(j.label) ?? 0) >= 3 && shown.has(j.label))) return { j, i, x0, x1, h, label: null };
    const cx = inside((x0 + x1) / 2, j.label, 14), half = (j.label.length * 14 * 0.56) / 2;
    for (const y of [base - 8 - h * 0.8, base - 8 - h * 0.8 - 20]) {
      if (y < 14) continue;
      if (!placed.some((b) => Math.abs(b.y - y) < 20 && Math.min(b.x1, cx + half) - Math.max(b.x0, cx - half) > 0)) {
        placed.push({ x0: cx - half, x1: cx + half, y });
        shown.add(j.label);
        return { j, i, x0, x1, h, label: { x: cx, y } };
      }
    }
    return { j, i, x0, x1, h, label: null };
  });
  // Élő mérés (375 px): a 10-es és 30-as jelölés felirata („1 évtized”, „1 emberöltő”) összeért. Ütközéskor
  // a jelölés felirata egy sorral lejjebb kerül, a rajz magassága ehhez igazodik.
  const markRows: Array<{ x0: number; x1: number; row: number }> = [];
  const markLabels = (p.marks ?? []).map((m) => {
    if (!m.label) return { m, label: null };
    const cx = inside(x(m.value), m.label, 14), half = (m.label.length * 14 * 0.6) / 2;
    const row = [0, 1, 2].find((r) => !markRows.some((b) => b.row === r && Math.min(b.x1, cx + half) - Math.max(b.x0, cx - half) > -4)) ?? 2;
    markRows.push({ x0: cx - half, x1: cx + half, row });
    return { m, label: { x: cx, y: base + 46 + row * 21 } };
  });
  const height = 124 + Math.max(0, ...markRows.map((b) => b.row)) * 21;
  return (
    <figure className={FRAME} data-anim="numberLine">
      <svg viewBox={`0 0 ${W} ${height}`} className="w-full h-auto max-w-lg mx-auto block" role="img" aria-label={caption}>
        <line x1={pad - 8} y1={base} x2={W - pad + 10} y2={base} stroke="currentColor" strokeWidth="2" />
        <path d={`M${W - pad + 10} ${base} l-8 -5 v10 z`} fill="currentColor" />
        {p.highlightTo !== undefined && (
          <line x1={x(p.from)} y1={base} x2={x(Math.min(p.to, p.highlightTo))} y2={base} stroke={ACCENT} strokeWidth="6" strokeLinecap="round" />
        )}
        {ticks.map((v, i) => (
          <g key={i}>
            <line x1={x(v)} y1={base - 6} x2={x(v)} y2={base + 6} stroke="currentColor" strokeWidth="1.6" />
            {labelled[i] && <text x={inside(x(v), fmt(v), 14)} y={base + 24} textAnchor="middle" fontSize="14" fill="currentColor">{fmt(v)}</text>}
          </g>
        ))}
        {needsExtraZero(ticks, step) && (
          <g data-zero-extra>
            <line x1={x(0)} y1={base - 6} x2={x(0)} y2={base + 6} stroke="currentColor" strokeWidth="1.6" />
            <text x={inside(x(0), "0", 14)} y={base + 24} textAnchor="middle" fontSize="14" fill="currentColor">0</text>
          </g>
        )}
        {jumpLabels.map(({ j, i, x0, x1, h, label }) => (
          <g key={`j${i}`}>
            <path d={`M${x0} ${base - 4} Q${(x0 + x1) / 2} ${base - 4 - h * 1.6} ${x1} ${base - 4}`} fill="none" stroke={PALETTE[i % PALETTE.length]} strokeWidth="2" />
            {label && <text x={label.x} y={label.y} textAnchor="middle" fontSize="14" fontWeight="700" fill="currentColor">{j.label}</text>}
          </g>
        ))}
        {markLabels.map(({ m, label }, i) => (
          <g key={`m${i}`}>
            <circle cx={x(m.value)} cy={base} r={5.5} fill={ACCENT} stroke="#ffffff" strokeWidth="1.5" />
            {label && <text x={label.x} y={label.y} textAnchor="middle" fontSize="14" fontWeight="700" fill="currentColor">{m.label}</text>}
          </g>
        ))}
      </svg>
      <Caption caption={caption} />
    </figure>
  );
}

/* ------------------------------------------------------------ illustration */

/**
 * Spec 2026-09-24 (2. szelet): a modell SVG-rajza. A szerver beillesztéskor már megtisztította; a kliens
 * a megjelenítés előtt UGYANAZZAL a tisztítóval újra lefuttatja (mélységi védelem) — ami nem megy át,
 * az nem jelenik meg.
 * ILLUSZTRACIO-KONTRASZT-REJTES (docs/specs/2026-12-07-illusztracio-kontraszt.md): megjelenítési módban — a 4,5:1 alatti felirat
 * színe igazodik (a színezet marad) az elrejtés helyett; ami így sem jeleníthető meg, rejtett marad, de naplózva.
 */
export function IllustrationAnim({ params, caption }: AnimProps) {
  // A tisztítás + kontraszt-őr nagy rajznál ~100 ms is lehet: csak az SVG változásakor fut újra.
  const check = useMemo(() => sanitizeIllustration(params.svg, { display: true }), [params.svg]);
  useEffect(() => { if (!check.ok) logger.warn("[illustration] hidden:", check.problems.join("; ")); }, [check]);
  if (!check.ok) return null;
  return (
    <figure className={FRAME} data-anim="illustration">
      {/* Spec 2026-09-29: a rajz saját, témától független papírján jelenik meg (a kontraszt-őr ehhez mér). */}
      <div
        className="lesson-figure-paper mx-auto max-w-lg [&>svg]:block [&>svg]:h-auto [&>svg]:w-full"
        aria-label={caption}
        // A tartalom a shared/illustration-svg.ts allowlistjén átment SVG (nincs script, esemény, link, stílus).
        dangerouslySetInnerHTML={{ __html: check.svg }}
      />
      <Caption caption={caption} />
    </figure>
  );
}

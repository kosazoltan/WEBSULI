import * as THREE from "three";
import type { CodeVisual } from "@shared/clip-scene";
import { visualItems } from "@shared/clip-scene";
import type { CardTone, ClipLook } from "./look";
import { canvasPlane, textCanvas, type TextOpts } from "./text";

/**
 * KISFILM-KODBOL K2: a jelenet-DSL ábrafajtái → Three.js csoport. Egy ábra `items` listája PONTOSAN a `visualItems` sorrendjét
 * követi (egy elem = egy felfedési pillanat, a narráció szavához időzítve); a `base` a lépés elejétől látszik (tengely, vonal).
 * A tábla mérete ~10 × 5,6 egység, középen.
 */
export type BuiltVisual = { group: THREE.Group; base: THREE.Group; items: THREE.Object3D[]; update?: (t: number) => void };
export const BOARD = { w: 10, h: 5.6 } as const;

const PX = 88;
type Ctx = { look: ClipLook; disposables: Array<{ dispose(): void }> };

function track<T extends { dispose(): void }>(ctx: Ctx, x: T): T { ctx.disposables.push(x); return x; }

/** Kártya (szöveg + háttér) adott magassággal; ha túl széles, a szélesség korlátra kicsinyít. 3D-s skinnél vastag lap kerül mögé. */
function card(ctx: Ctx, text: string, tone: CardTone, h: number, opts: Partial<TextOpts> & { maxW?: number; display?: boolean } = {}): THREE.Group {
  const { look } = ctx;
  const style = look.card(tone);
  const font = opts.display ? look.display : { family: look.body.family, weight: look.body.weight, tracking: 0, upper: false };
  const c = textCanvas({
    text: opts.display && look.display.upper ? text.toLocaleUpperCase("hu") : text,
    // Kis display-szöveg vékony betűvel sötét háttéren olvashatatlan (vision-ellenőrzés) → kicsiben félkövér; háttér nélküli
    // skinnél sötét körvonal + árnyék választja el a szöveget a világtól.
    px: PX, family: font.family, weight: opts.display && h < 0.9 ? Math.max(font.weight, 700) : font.weight, tracking: font.tracking, color: style.color, bg: style.bg, border: style.border, borderW: style.borderW,
    gloss: style.gloss, radius: style.radius * PX, maxWidth: opts.maxWidth ?? PX * 14,
    ...(style.bg ? {} : { shadow: "rgba(0,0,0,0.75)", stroke: "rgba(0,0,0,0.6)", strokeW: PX * 0.1 }), ...opts,
  });
  const lines = Math.max(1, Math.round((c.height - PX * 0.56) / (PX * 1.18)));
  const plane = canvasPlane(c, h * lines);
  track(ctx, plane.geometry); track(ctx, plane.material); track(ctx, plane.material.map!);
  const g = new THREE.Group();
  g.add(plane);
  let w = plane.userData.w as number;
  const maxW = opts.maxW ?? BOARD.w * 0.92;
  if (w > maxW) { const s = maxW / w; plane.scale.setScalar(s); w = maxW; }
  if (look.depth > 0 && style.bg) {
    const hh = h * lines * plane.scale.y;
    const slab = new THREE.Mesh(track(ctx, new THREE.BoxGeometry(w * 0.97, hh * 0.9, look.depth)), track(ctx, new THREE.MeshStandardMaterial({ color: new THREE.Color(Array.isArray(style.bg) ? style.bg[style.bg.length - 1] : (style.bg as string).startsWith("#") ? style.bg as string : "#203040"), roughness: 0.55, metalness: 0.05 })));
    slab.position.z = -look.depth / 2 - 0.01;
    slab.castShadow = true;
    g.add(slab);
  }
  g.userData.w = w;
  g.userData.h = h * lines * plane.scale.y;
  return g;
}

function label(ctx: Ctx, text: string, h: number, color: string, opts: Partial<TextOpts> & { display?: boolean } = {}): THREE.Group {
  const { look } = ctx;
  const font = opts.display ? look.display : { family: look.body.family, weight: look.body.weight, tracking: 0, upper: false };
  const c = textCanvas({ text: opts.display && look.display.upper ? text.toLocaleUpperCase("hu") : text, px: PX, family: font.family, weight: font.weight, tracking: font.tracking, color, maxWidth: PX * 12, shadow: look.dark ? "rgba(0,0,0,0.55)" : "rgba(0,0,0,0.18)", ...opts });
  const lines = Math.max(1, Math.round((c.height - PX * 0.56) / (PX * 1.18)));
  const plane = canvasPlane(c, h * lines);
  track(ctx, plane.geometry); track(ctx, plane.material); track(ctx, plane.material.map!);
  const g = new THREE.Group();
  g.add(plane);
  g.userData.w = plane.userData.w;
  return g;
}

function row(items: THREE.Object3D[], gap: number, y = 0): void {
  const widths = items.map((o) => (o.userData.w as number) ?? 1);
  const total = widths.reduce((a, b) => a + b, 0) + gap * (items.length - 1);
  let x = -total / 2;
  items.forEach((o, i) => { o.position.set(x + widths[i] / 2, y, 0); x += widths[i] + gap; });
}

function column(items: THREE.Object3D[], step: number, top: number): void {
  items.forEach((o, i) => { o.position.y = top - i * step; });
}

const color = (hex: string) => new THREE.Color(hex);
function solid(ctx: Ctx, hex: string, emissive = 0): THREE.MeshStandardMaterial {
  return track(ctx, new THREE.MeshStandardMaterial({ color: color(hex), roughness: 0.42, metalness: 0.08, emissive: color(hex), emissiveIntensity: emissive }));
}

/** Számolható tárgy a családnak megfelelően: érme (play), csempe (studio), izzó gömb (cinema). */
function token(ctx: Ctx, hex: string): THREE.Mesh {
  const fam = ctx.look.family;
  const geo = fam === "play" ? new THREE.CylinderGeometry(0.28, 0.28, 0.1, 28) : fam === "studio" ? new THREE.BoxGeometry(0.46, 0.46, 0.22) : new THREE.SphereGeometry(0.22, 20, 14);
  const m = new THREE.Mesh(track(ctx, geo), solid(ctx, hex, fam === "cinema" ? 0.6 : 0.08));
  if (fam === "play") m.rotation.x = Math.PI / 2;
  m.castShadow = true;
  return m;
}

/**
 * Oszlopdiagram elrendezése (tiszta, tesztelt): a 3,1 egység magas sávban az alapvonal (0) a negatív és a pozitív rész arányában
 * áll; minden oszlop a 0-tól az értékéig tart (negatív lefelé). `bottom`: a sáv alja (a címkék alatta).
 */
export function barLayout(values: readonly number[], top = 1.35): { zeroY: number; bottom: number; labelY: number; bars: Array<{ y0: number; y1: number }> } {
  const pos = Math.max(0, ...values), neg = Math.max(0, ...values.map((v) => -v));
  // Review #724 (2.): negatív oszlopnál az értékcímke a sáv ALÁ kerül — a kategóriacímke ezért egy sorral lejjebb, a sáv rövidebb.
  const height = neg > 0 ? 2.65 : 3.1;
  const span = Math.max(1e-9, pos + neg), unit = height / span;
  const bottom = top - height, zeroY = bottom + neg * unit;
  const minH = 0.08;
  return { zeroY, bottom, labelY: bottom - (neg > 0 ? 0.85 : 0.4), bars: values.map((v) => (v >= 0 ? { y0: zeroY, y1: zeroY + Math.max(minH, v * unit) } : { y0: zeroY - Math.max(minH, -v * unit), y1: zeroY })) };
}

export function buildVisual(visual: CodeVisual, look: ClipLook, disposables: Array<{ dispose(): void }>): BuiltVisual {
  const ctx: Ctx = { look, disposables };
  const group = new THREE.Group(), base = new THREE.Group();
  group.add(base);
  const pal = look.variant.palette;
  const items: THREE.Object3D[] = [];
  const add = (o: THREE.Object3D) => { group.add(o); items.push(o); return o; };
  let update: ((t: number) => void) | undefined;
  switch (visual.kind) {
    case "title": {
      const title = add(card(ctx, visual.text, "main", 1.05, { display: true, bg: undefined, border: undefined, color: look.dark ? pal.ink : pal.ink, shadow: look.dark ? "rgba(0,0,0,0.6)" : "rgba(0,0,0,0.2)", maxWidth: PX * 11 }));
      title.position.y = 0.55;
      if (look.family === "cinema") {
        // Mélységi tipográfia: a cím két halványuló visszhangja a mélyben.
        for (const [z, op, c] of [[-1.2, 0.35, pal.accent], [-2.6, 0.16, pal.accent2]] as const) {
          const echo = label(ctx, visual.text, 1.05, c, { display: true, maxWidth: PX * 11 });
          echo.position.set(0, 0.55, z);
          echo.traverse((n) => { const m = (n as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined; if (m) m.opacity = op; });
          title.add(echo);
        }
      }
      if (visual.kicker) { const k = add(card(ctx, visual.kicker, "accent", 0.5, { display: false })); k.position.y = -0.85; }
      break;
    }
    case "statement": {
      const c = add(card(ctx, visual.text, "main", 0.58, { align: "left", maxWidth: PX * 13, highlight: visual.highlight, highlightColor: pal.accent }));
      c.position.y = 0.1;
      break;
    }
    case "formula": {
      const chips = visual.parts.map((p) => card(ctx, p.t, "chip", 0.8, { display: true, minWidth: PX * 2.2 }));
      const notes = visual.parts.map((p) => (p.note ? label(ctx, p.note, 0.32, pal.ink, { maxWidth: PX * 5 }) : null));
      const cols = chips.map((chip, i) => { const g = new THREE.Group(); g.add(chip); const n = notes[i]; if (n) { n.position.y = -0.95; g.add(n); } g.userData.w = Math.max(chip.userData.w as number, (n?.userData.w as number) ?? 0); return g; });
      row(cols, 0.9, 0.4);
      cols.forEach((g, i) => {
        add(g);
        if (i > 0) { const arrow = label(ctx, "→", 0.6, pal.accent2); arrow.position.set((cols[i - 1].position.x + g.position.x) / 2, 0.42, 0); g.add(arrow); arrow.position.sub(g.position); }
      });
      break;
    }
    case "equation": {
      const lines = visual.lines.map((l) => card(ctx, l, "main", 0.62, { display: true, minWidth: PX * 6 }));
      const all = visual.result ? [...lines, card(ctx, visual.result, "accent", 0.72, { display: true, minWidth: PX * 3 })] : lines;
      const step = Math.min(1.1, 5 / all.length);
      column(all, step, ((all.length - 1) * step) / 2);
      all.forEach((o) => add(o));
      break;
    }
    case "steps": {
      const n = visual.items.length, step = Math.min(1.25, 5 / n);
      visual.items.forEach((text, i) => {
        const g = new THREE.Group();
        const num = card(ctx, String(i + 1), "accent", 0.62, { display: true, minWidth: PX * 1.2 });
        const body = card(ctx, text, "main", 0.5, { align: "left", maxWidth: PX * 11, minWidth: PX * 8 });
        num.position.x = -3.6;
        body.position.x = -3.0 + (body.userData.w as number) / 2;
        g.add(num, body);
        g.position.y = ((n - 1) * step) / 2 - i * step;
        add(g);
      });
      break;
    }
    case "compare": {
      const l = card(ctx, visual.left, "chip", 0.66, { display: true, maxW: 4.2 }), r = card(ctx, visual.right, "chip", 0.66, { display: true, maxW: 4.2 });
      l.position.set(-2.5, 0.6, 0); r.position.set(2.5, 0.6, 0);
      const mid = label(ctx, "↔", 0.7, pal.accent2); mid.position.set(0, 0.6, 0); base.add(mid);
      add(l); add(r);
      if (visual.verdict) { const v = add(card(ctx, visual.verdict, "accent", 0.5, { maxW: 8 })); v.position.y = -1.2; }
      break;
    }
    case "mistake": {
      const w = card(ctx, visual.wrong, "bad", 0.66, { display: true, strike: pal.bad, maxW: 4.3 }), r = card(ctx, visual.right, "good", 0.66, { display: true, maxW: 4.3 });
      w.position.set(-2.5, 0.75, 0); r.position.set(2.5, 0.75, 0);
      const x = label(ctx, "✗", 0.75, pal.bad); x.position.set(0, 1.25, 0.05); w.add(x); x.position.x = -(w.userData.w as number) / 2 - 0.1; x.position.y = 0.55;
      const ok = label(ctx, "✓", 0.75, pal.good); r.add(ok); ok.position.set(-(r.userData.w as number) / 2 - 0.1, 0.55, 0.05);
      add(w); add(r);
      if (visual.why) { const y = add(card(ctx, visual.why, "main", 0.46, { maxW: 8.6 })); y.position.y = -1.1; }
      break;
    }
    case "bars": {
      const n = visual.items.length, gap = Math.min(1.6, 8.4 / n);
      const layout = barLayout(visual.items.map((b) => b.value));
      const floor = new THREE.Mesh(track(ctx, new THREE.BoxGeometry(gap * n + 0.4, 0.05, 1)), solid(ctx, pal.ink, 0.1)); floor.position.set(0, layout.zeroY, 0); base.add(floor);
      visual.items.forEach((b, i) => {
        const g = new THREE.Group();
        const { y0, y1 } = layout.bars[i];
        const colors = [pal.accent, pal.accent2, pal.good, pal.glow];
        const bar = new THREE.Mesh(track(ctx, new THREE.BoxGeometry(gap * 0.6, y1 - y0, 0.6)), solid(ctx, b.value < 0 ? pal.bad : colors[i % colors.length], look.family === "cinema" ? 0.45 : 0.08));
        bar.position.y = (y0 + y1) / 2; bar.castShadow = true;
        // Review #724: a negatív érték az alapvonal ALATT áll, az értékcímke az oszlop végén (fölötte / alatta).
        const val = label(ctx, `${b.value}${visual.unit ? ` ${visual.unit}` : ""}`, 0.4, pal.ink, { display: true }); val.position.y = b.value < 0 ? y0 - 0.32 : y1 + 0.35;
        const lab = label(ctx, b.label, 0.34, pal.ink); lab.position.y = layout.labelY;
        g.add(bar, val, lab);
        g.position.x = (i - (n - 1) / 2) * gap;
        g.userData.grow = bar;
        add(g);
      });
      break;
    }
    case "fraction": {
      const g = new THREE.Group();
      const { num, den } = visual;
      if (look.family === "studio") {
        // A v3 terület-modellje: kiemelkedő 3D csempék, a kiválasztott részek kiemelkednek (borostyán).
        const cols = den <= 8 ? den : Math.ceil(den / 2), rows = den <= 8 ? 1 : 2, tw = Math.min(0.9, 5.4 / cols);
        for (let k = 0; k < den; k++) {
          const tile = new THREE.Mesh(track(ctx, new THREE.BoxGeometry(tw * 0.9, tw * (rows === 1 ? 1.6 : 0.9), 0.25)), solid(ctx, k < num ? pal.accent : "#2c4260", k < num ? 0.25 : 0));
          tile.position.set(-2.6 + ((k % cols) - (cols - 1) / 2) * tw, rows === 1 ? 0.2 : 0.65 - Math.floor(k / cols) * tw, k < num ? 0.22 : 0);
          tile.castShadow = true;
          g.add(tile);
        }
      } else {
        for (let k = 0; k < den; k++) {
          const wedge = new THREE.Mesh(track(ctx, new THREE.CylinderGeometry(1.7, 1.7, 0.45, 48, 1, false, (k / den) * Math.PI * 2, (Math.PI * 2) / den - 0.03)), solid(ctx, k < num ? pal.accent : look.dark ? "#2a3550" : "#e9e3d5", k < num && look.family === "cinema" ? 0.4 : 0.05));
          wedge.rotation.x = Math.PI / 2;
          const mid = ((k + 0.5) / den) * Math.PI * 2;
          wedge.position.set(-2.6 + (k < num ? Math.sin(mid) * 0.12 : 0), 0.2 + (k < num ? Math.cos(mid) * 0.12 : 0), 0);
          wedge.castShadow = true;
          g.add(wedge);
        }
      }
      const big = card(ctx, `${num}/${den}`, "chip", 1.1, { display: true, minWidth: PX * 2.4 });
      big.position.set(2.4, 0.4, 0);
      g.add(big);
      if (visual.label) { const l = label(ctx, visual.label, 0.38, pal.ink); l.position.set(2.4, -0.8, 0); g.add(l); }
      add(g);
      break;
    }
    case "numberLine": {
      const { from, to } = visual;
      const L = 8.6, x = (v: number) => -L / 2 + ((v - from) / (to - from)) * L;
      const line = new THREE.Mesh(track(ctx, new THREE.BoxGeometry(L, 0.06, 0.06)), solid(ctx, pal.ink, 0.3)); line.position.y = -0.6; base.add(line);
      for (const v of [from, to]) { const t = label(ctx, String(v), 0.42, pal.ink, { display: true }); t.position.set(x(v), -1.15, 0); base.add(t); const tick = new THREE.Mesh(track(ctx, new THREE.BoxGeometry(0.05, 0.4, 0.05)), solid(ctx, pal.ink)); tick.position.set(x(v), -0.6, 0); base.add(tick); }
      visual.marks.forEach((m) => {
        const g = new THREE.Group();
        const dot = new THREE.Mesh(track(ctx, new THREE.SphereGeometry(0.16, 20, 14)), solid(ctx, pal.accent, 0.5)); dot.position.y = -0.6;
        const stem = new THREE.Mesh(track(ctx, new THREE.BoxGeometry(0.03, 1.2, 0.03)), solid(ctx, pal.accent, 0.3)); stem.position.y = 0.0;
        const t = card(ctx, m.label ?? String(m.value), "chip", 0.5, { display: true, maxW: 4 }); t.position.y = 0.95;
        g.add(dot, stem, t);
        g.position.x = x(m.value);
        add(g);
      });
      break;
    }
    case "groups": {
      const n = visual.groups.length, span = 9 / n;
      visual.groups.forEach((gr, i) => {
        const g = new THREE.Group();
        const per = Math.ceil(Math.sqrt(gr.count)), s = Math.min(0.62, (span * 0.8) / per);
        for (let k = 0; k < gr.count; k++) {
          const t = token(ctx, i % 2 ? pal.accent2 : pal.accent);
          t.position.set(((k % per) - (per - 1) / 2) * s, 1.1 - Math.floor(k / per) * s, 0);
          g.add(t);
        }
        const l = card(ctx, `${gr.count} ${gr.label}`, "chip", 0.46, { maxW: span * 0.95 }); l.position.y = -1.6;
        g.add(l);
        g.position.x = (i - (n - 1) / 2) * span;
        add(g);
      });
      update = (t) => { items.forEach((g, i) => g.children.forEach((c, k) => { if (c instanceof THREE.Mesh && look.family === "play") c.rotation.z = Math.sin(t / 600 + k + i) * 0.4; })); };
      break;
    }
    case "timeline": {
      const n = visual.events.length, L = 8.8;
      const line = new THREE.Mesh(track(ctx, new THREE.BoxGeometry(L, 0.06, 0.06)), solid(ctx, pal.accent2, 0.4)); line.position.y = -0.2; base.add(line);
      visual.events.forEach((e, i) => {
        const g = new THREE.Group();
        const node = new THREE.Mesh(track(ctx, new THREE.SphereGeometry(0.2, 20, 14)), solid(ctx, pal.accent, 0.5)); node.position.y = -0.2;
        const w = card(ctx, e.when, "accent", 0.48, { display: true, maxW: L / n }); w.position.y = 0.6;
        const l = label(ctx, e.label, 0.36, pal.ink, { maxWidth: PX * 5 }); l.position.y = -1.0;
        g.add(node, w, l);
        g.position.x = n === 1 ? 0 : -L / 2 + 0.6 + (i * (L - 1.2)) / (n - 1);
        add(g);
      });
      break;
    }
    case "cycle": {
      const n = visual.items.length, R = 1.95;
      const ring = new THREE.Mesh(track(ctx, new THREE.TorusGeometry(R, 0.035, 8, 96)), solid(ctx, pal.accent2, 0.4)); base.add(ring);
      visual.items.forEach((text, i) => {
        const a = Math.PI / 2 - (i / n) * Math.PI * 2;
        const c = card(ctx, text, i === n - 1 ? "accent" : "chip", 0.46, { display: true, maxW: 3.2 });
        c.position.set(Math.cos(a) * R * 1.45, Math.sin(a) * R * 1.05, 0.1);
        add(c);
        const head = new THREE.Mesh(track(ctx, new THREE.ConeGeometry(0.13, 0.32, 12)), solid(ctx, pal.accent2, 0.4));
        const b = a - Math.PI / n;
        head.position.set(Math.cos(b) * R, Math.sin(b) * R, 0);
        head.rotation.z = b + Math.PI;
        base.add(head);
      });
      update = (t) => { ring.rotation.z = t / 4000; };
      break;
    }
    case "recap": {
      const n = visual.bullets.length, step = Math.min(1.2, 4.8 / n);
      visual.bullets.forEach((text, i) => {
        const g = new THREE.Group();
        const tick = label(ctx, "✓", 0.6, pal.good); tick.position.x = -4.2;
        const body = card(ctx, text, "main", 0.5, { align: "left", maxWidth: PX * 12, minWidth: PX * 9, maxW: 7.8 });
        body.position.x = -3.7 + (body.userData.w as number) / 2;
        g.add(tick, body);
        g.position.y = ((n - 1) * step) / 2 - i * step;
        add(g);
      });
      break;
    }
  }
  if (items.length !== visualItems(visual).length) throw new Error(`kódos kisfilm: ${visual.kind} elemszám-eltérés`);
  return { group, base, items, update };
}

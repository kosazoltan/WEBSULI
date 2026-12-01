import * as THREE from "three";

/**
 * KISFILM-KODBOL K2: vászonra rajzolt szöveg- és kártyasíkok (a jóváhagyott demók `textCanvas` / `canvasPlane` mintája). A szöveg
 * SOHA nem HTML: a JSON-ból jövő sima szöveget a 2D vászon `fillText`-tel rajzolja, így beinjektált jelölés nem futhat.
 */
export function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  g.beginPath();
  g.moveTo(x + rr, y);
  g.arcTo(x + w, y, x + w, y + h, rr);
  g.arcTo(x + w, y + h, x, y + h, rr);
  g.arcTo(x, y + h, x, y, rr);
  g.arcTo(x, y, x + w, y, rr);
  g.closePath();
}

export type TextOpts = {
  text: string;
  px: number;
  family: string;
  weight?: number;
  color?: string | readonly string[];
  /** Tördelés: legfeljebb ennyi pixel széles sor (a betűmérethez képest). */
  maxWidth?: number;
  align?: "center" | "left";
  tracking?: number;
  lineHeight?: number;
  bg?: string | readonly string[];
  border?: string;
  borderW?: number;
  radius?: number;
  gloss?: boolean;
  shadow?: string;
  stroke?: string;
  strokeW?: number;
  padX?: number;
  padY?: number;
  /** Kiemelendő részszöveg (más színnel). */
  highlight?: string;
  highlightColor?: string;
  minWidth?: number;
  strike?: string;
};

const FALLBACK = `"Inter", "Nunito", system-ui, sans-serif`;
export const fontOf = (family: string, weight: number, px: number) => `${weight} ${px}px "${family}", ${FALLBACK}`;

function wrap(g: CanvasRenderingContext2D, text: string, maxWidth: number | undefined): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    if (!maxWidth) { out.push(para); continue; }
    let line = "";
    for (const word of para.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (line && g.measureText(next).width > maxWidth) { out.push(line); line = word; } else line = next;
    }
    out.push(line);
  }
  return out.slice(0, 6);
}

function fillFor(g: CanvasRenderingContext2D, c: string | readonly string[], y0: number, y1: number): string | CanvasGradient {
  if (typeof c === "string") return c;
  const gr = g.createLinearGradient(0, y0, 0, y1);
  c.forEach((col, i) => gr.addColorStop(i / Math.max(1, c.length - 1), col));
  return gr;
}

/** Szöveg (opcionálisan kártyán) vászonra; a vászon mérete a tartalomhoz igazodik. */
export function textCanvas(o: TextOpts): HTMLCanvasElement {
  const weight = o.weight ?? 800;
  const font = fontOf(o.family, weight, o.px);
  const m = document.createElement("canvas").getContext("2d")!;
  m.font = font;
  const spacing = (o.tracking ?? 0) * o.px;
  if (spacing) (m as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${spacing}px`;
  const lines = wrap(m, o.text, o.maxWidth);
  const lh = o.px * (o.lineHeight ?? 1.18);
  const padX = o.padX ?? o.px * 0.45, padY = o.padY ?? o.px * 0.28;
  const tw = Math.max(1, ...lines.map((l) => m.measureText(l).width));
  const w = Math.ceil(Math.max(o.minWidth ?? 0, tw + padX * 2)), h = Math.ceil(lines.length * lh + padY * 2);
  const c = document.createElement("canvas");
  c.width = Math.min(2048, w); c.height = Math.min(1024, h);
  const g = c.getContext("2d")!;
  g.font = font;
  if (spacing) (g as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${spacing}px`;
  if (o.bg) {
    const r = o.radius ?? o.px * 0.4;
    g.fillStyle = fillFor(g, o.bg, 0, h);
    roundRect(g, 3, 3, c.width - 6, c.height - 6, r);
    g.fill();
    if (o.gloss) { g.save(); roundRect(g, 3, 3, c.width - 6, c.height - 6, r); g.clip(); g.fillStyle = "rgba(255,255,255,0.18)"; g.fillRect(0, 0, c.width, c.height * 0.42); g.restore(); }
    if (o.border) { g.lineWidth = o.borderW ?? Math.max(3, o.px * 0.06); g.strokeStyle = o.border; roundRect(g, 3, 3, c.width - 6, c.height - 6, r); g.stroke(); }
  }
  g.textBaseline = "middle";
  g.textAlign = o.align === "left" ? "left" : "center";
  const x = o.align === "left" ? padX : c.width / 2;
  lines.forEach((line, i) => {
    const y = padY + lh * (i + 0.5) + o.px * 0.04;
    if (o.shadow) { g.fillStyle = o.shadow; g.fillText(line, x + o.px * 0.03, y + o.px * 0.07); }
    if (o.strokeW) { g.lineJoin = "round"; g.lineWidth = o.strokeW; g.strokeStyle = o.stroke ?? "#000"; g.strokeText(line, x, y); }
    g.fillStyle = fillFor(g, o.color ?? "#fff", y - o.px / 2, y + o.px / 2);
    if (o.highlight && o.highlightColor && o.align === "left") {
      // Kiemelés balra igazított sorban: a részszöveget átszínezzük (kis- és nagybetű nem számít).
      const k = line.toLocaleLowerCase("hu").indexOf(o.highlight.toLocaleLowerCase("hu"));
      g.fillText(line, x, y);
      if (k >= 0) {
        const before = g.measureText(line.slice(0, k)).width;
        g.fillStyle = o.highlightColor;
        g.fillText(line.slice(k, k + o.highlight.length), x + before, y);
      }
    } else g.fillText(line, x, y);
    if (o.strike) {
      const lw = g.measureText(line).width;
      const x0 = o.align === "left" ? x : x - lw / 2;
      g.strokeStyle = o.strike; g.lineWidth = Math.max(4, o.px * 0.09);
      g.beginPath(); g.moveTo(x0 - 6, y + o.px * 0.05); g.lineTo(x0 + lw + 6, y - o.px * 0.05); g.stroke();
    }
  });
  return c;
}

export function canvasTexture(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

/** Vászonból sík: magasság világegységben, a szélesség arányos. A kétoldalas átlátszó anyag `forceSinglePass` (demó-mérés: 60 fps). */
export function canvasPlane(c: HTMLCanvasElement, height: number, order = 10): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> {
  const geo = new THREE.PlaneGeometry((height * c.width) / c.height, height);
  const mat = new THREE.MeshBasicMaterial({ map: canvasTexture(c), transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, forceSinglePass: true, fog: false });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = order;
  mesh.userData.w = (height * c.width) / c.height;
  return mesh;
}

export const textPlane = (o: TextOpts, height: number, order = 10) => canvasPlane(textCanvas(o), height, order);

/** Az objektum (és gyerekei) átlátszósága; az eredeti opacitást az első hívás megjegyzi. */
export function setOpacity(obj: THREE.Object3D, a: number): void {
  obj.visible = a > 0.003;
  obj.traverse((n) => {
    const mat = (n as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (!mat) return;
    for (const m of Array.isArray(mat) ? mat : [mat]) {
      if (m.userData.o0 === undefined) m.userData.o0 = m.opacity;
      m.transparent = true;
      m.opacity = (m.userData.o0 as number) * a;
    }
  });
}

export function glowCanvas(rgb: string, soft = 0.55): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, `rgba(${rgb},1)`); gr.addColorStop(soft * 0.5, `rgba(${rgb},0.35)`); gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return c;
}

export const hexToRgb = (hex: string): string => {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
};

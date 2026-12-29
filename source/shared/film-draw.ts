import { FILM_H, FILM_W, type CompiledFilm, type FilmActor, type FilmFrame, type FilmPose, type FilmShape } from "./film-scene";

/** F21: egy alak semleges leírása. A böngésző elemet épít belőle, a szerver szöveget — a rajz mindkét helyen azonos. */
export type DrawNode = { tag: string; attrs: Record<string, string | number>; kids?: DrawNode[]; text?: string; grad?: { id: string; colors: string[]; across: boolean } };
export const FILM_FONT = "Inter, 'Segoe UI', 'DejaVu Sans', system-ui, sans-serif";

export function sectorPath(r: number, from: number, to: number, ri = 0): string {
  const p = (R: number, g: number) => { const q = ((g - 90) * Math.PI) / 180; return `${(R * Math.cos(q)).toFixed(2)},${(R * Math.sin(q)).toFixed(2)}`; };
  if (to - from >= 359.99) return `M0,${-r}A${r},${r} 0 1 1 -0.01,${-r}Z`;
  const big = to - from > 180 ? 1 : 0, arc = `${p(r, from)}A${r},${r} 0 ${big} 1 ${p(r, to)}`;
  return ri > 0 ? `M${arc}L${p(ri, to)}A${ri},${ri} 0 ${big} 0 ${p(ri, from)}Z` : `M0,0L${arc}Z`;
}
export const poseTransform = (s: Pick<FilmPose, "x" | "y" | "rot" | "scale">) => `translate(${s.x.toFixed(2)},${s.y.toFixed(2)}) rotate(${s.rot.toFixed(2)}) scale(${s.scale.toFixed(4)})`;

function shapeNode(a: FilmShape, key: string): DrawNode {
  const attrs: DrawNode["attrs"] = { fill: a.fill ?? (a.kind === "line" ? "none" : "#ffffff") };
  let grad: DrawNode["grad"];
  if (a.grad) { grad = { id: `fg-${key}`, colors: a.grad, across: !!a.gradX }; attrs.fill = `url(#${grad.id})`; }
  if (a.stroke) Object.assign(attrs, { stroke: a.stroke, "stroke-width": a.sw ?? 4, "stroke-linejoin": "round", "stroke-linecap": "round" });
  if (a.dash) attrs["stroke-dasharray"] = a.dash;
  const node = (tag: string, more: DrawNode["attrs"]): DrawNode => ({ tag, attrs: { ...attrs, ...more }, ...(grad ? { grad } : {}) });
  switch (a.kind) {
    case "rect": return node("rect", { x: -a.w / 2, y: -a.h / 2, width: a.w, height: a.h, rx: a.r ?? 0 });
    case "circle": return node("circle", { r: a.r });
    case "ellipse": return node("ellipse", { rx: a.rx, ry: a.ry });
    case "sector": return node("path", { d: sectorPath(a.r, Math.min(a.from, a.to), Math.max(a.from, a.to), a.ri) });
    case "path": return node("path", { d: a.d });
    case "line": return node("line", { x1: 0, y1: 0, x2: a.x2, y2: a.y2, stroke: a.stroke ?? "#ffffff", "stroke-width": a.sw ?? 6, "stroke-linecap": "round" });
    case "text": return { ...node("text", { "text-anchor": a.align === "left" ? "start" : a.align === "right" ? "end" : "middle", dy: "0.35em", "font-size": a.size, "font-weight": a.weight ?? 800, "font-family": FILM_FONT, ...(a.stroke ? { "paint-order": "stroke" } : {}) }), text: a.t };
  }
}
export function actorNode(a: FilmActor, key: string): DrawNode {
  if (a.kind !== "group") return shapeNode(a, key);
  return { tag: "g", attrs: {}, kids: a.kids.map((k, i) => {
    const node = shapeNode(k, `${key}-${i}`);
    return { ...node, attrs: { ...node.attrs, transform: poseTransform({ x: k.x, y: k.y, rot: k.rot ?? 0, scale: k.scale ?? 1 }), ...(k.opacity !== undefined ? { opacity: k.opacity } : {}) } };
  }) };
}
export const worldTransform = (cam: FilmFrame["cam"], t: number, still: boolean) =>
  `translate(${(FILM_W / 2 + (still ? 0 : Math.sin(t / 3100) * 5)).toFixed(2)},${(FILM_H / 2 + (still ? 0 : Math.cos(t / 3900) * 4)).toFixed(2)}) scale(${cam.zoom.toFixed(4)}) translate(${(-cam.x).toFixed(2)},${(-cam.y).toFixed(2)})`;
/** Szikraeső: 18 pont, az időből számolva (véletlen nélkül, hogy a visszatekerés ugyanazt adja). */
export function sparkDots(s: FilmFrame["sparks"][number]): Array<{ cx: number; cy: number; r: number; fill: string; opacity: number }> {
  return Array.from({ length: 18 }, (_, i) => {
    const g = (i / 18) * Math.PI * 2 + s.seed, R = 40 + 190 * (1 - (1 - s.r) ** 3) * (0.6 + 0.4 * (((i * 7) % 5) / 4));
    return { cx: s.x + Math.cos(g) * R, cy: s.y + Math.sin(g) * R + 90 * s.r * s.r, r: 9 * (1 - s.r) + 1, fill: i % 3 ? s.color : "#ffffff", opacity: 1 - s.r };
  });
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
function nodeText(node: DrawNode, defs: string[]): string {
  if (node.grad) defs.push(`<linearGradient id="${node.grad.id}" x1="0" y1="0" x2="${node.grad.across ? 1 : 0}" y2="${node.grad.across ? 0 : 1}">${node.grad.colors.map((c, i, all) => `<stop offset="${i / (all.length - 1)}" stop-color="${c}"/>`).join("")}</linearGradient>`);
  const attrs = Object.entries(node.attrs).map(([k, v]) => ` ${k}="${esc(String(v))}"`).join("");
  return `<${node.tag}${attrs}>${node.text !== undefined ? esc(node.text) : (node.kids ?? []).map((k) => nodeText(k, defs)).join("")}</${node.tag}>`;
}
/** Egy pillanat képe SVG-szövegként (a szerveroldali képellenőrzéshez). */
export function filmFrameSvg(film: CompiledFilm, t: number): string {
  const frame = film.at(t, true), defs: string[] = [], world: string[] = [], front: string[] = [];
  film.actors.forEach((a, i) => {
    const pose = frame.poses.get(a.id)!;
    if (pose.opacity <= 0.01) return;
    const node = actorNode(a, String(i));
    (a.fixed ? front : world).push(`<g transform="${poseTransform(pose)}" opacity="${pose.opacity.toFixed(3)}">${nodeText(pose.text !== undefined ? { ...node, text: pose.text } : node, defs)}</g>`);
  });
  const sparks = frame.sparks.flatMap(sparkDots).map((d) => `<circle cx="${d.cx.toFixed(1)}" cy="${d.cy.toFixed(1)}" r="${d.r.toFixed(1)}" fill="${d.fill}" opacity="${d.opacity.toFixed(2)}"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${FILM_W} ${FILM_H}" width="${FILM_W}" height="${FILM_H}"><defs>${defs.join("")}</defs><g transform="${worldTransform(frame.cam, t, true)}">${world.join("")}${sparks}</g>${front.join("")}</svg>`;
}

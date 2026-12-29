import { actorNode, poseTransform, sparkDots, worldTransform, type DrawNode } from "@shared/film-draw";
import { compileFilm, FILM_H, FILM_W, type CompiledFilm, type FilmClip } from "@shared/film-scene";

const NS = "http://www.w3.org/2000/svg";
const el = (tag: string, attrs: Record<string, string | number> = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); return e; };
let serial = 0;

/**
 * F21: a jelenet-film színpada. A szereplők SVG-elemek (`createElementNS`, `textContent` — a modell szövege soha nem HTML), képkockánként
 * csak a helyzetük, átlátszóságuk és feliratuk változik.
 */
export type FilmStage = { film: CompiledFilm; render(step: number, ms: number): void; dispose(): void };
export function createFilmStage(svg: SVGSVGElement, clip: FilmClip, calm: boolean): FilmStage {
  const film = compileFilm(clip), prefix = `f${++serial}`, defs = el("defs"), world = el("g"), sparks = el("g"), front = el("g");
  svg.setAttribute("viewBox", `0 0 ${FILM_W} ${FILM_H}`);
  svg.replaceChildren(defs, world, front);
  const build = (node: DrawNode): SVGElement => {
    const e = el(node.tag, node.attrs);
    if (node.grad) {
      const g = el("linearGradient", { id: node.grad.id, x1: 0, y1: 0, x2: node.grad.across ? 1 : 0, y2: node.grad.across ? 0 : 1 });
      node.grad.colors.forEach((c, i, all) => g.append(el("stop", { offset: i / (all.length - 1), "stop-color": c })));
      defs.append(g);
    }
    if (node.text !== undefined) e.textContent = node.text; else node.kids?.forEach((k) => e.append(build(k)));
    return e;
  };
  const parts = film.actors.map((a, i) => {
    const holder = el("g"), shape = build(actorNode(a, `${prefix}-${i}`));
    if (a.shadow) holder.style.filter = "drop-shadow(0 14px 16px rgba(0,0,0,.28))";
    holder.append(shape);
    (a.fixed ? front : world).append(holder);
    return { id: a.id, holder, shape, shown: true, text: a.kind === "text" ? a.t : undefined, place: "" };
  });
  world.append(sparks);
  return {
    film,
    render(step, ms) {
      const t = film.starts[step] + Math.min(ms, film.lengths[step]), frame = film.at(t, calm);
      world.setAttribute("transform", worldTransform(frame.cam, t, calm));
      for (const p of parts) {
        const pose = frame.poses.get(p.id)!, shown = pose.opacity > 0.005;
        if (shown !== p.shown) { p.holder.style.display = shown ? "" : "none"; p.shown = shown; }
        if (!shown) continue;
        const place = `${poseTransform(pose)}|${pose.opacity.toFixed(3)}`;
        if (place !== p.place) { p.holder.setAttribute("transform", poseTransform(pose)); p.holder.setAttribute("opacity", pose.opacity.toFixed(3)); p.place = place; }
        if (pose.text !== undefined && pose.text !== p.text) { p.shape.textContent = pose.text; p.text = pose.text; }
      }
      if (frame.sparks.length || sparks.firstChild) sparks.replaceChildren(...frame.sparks.flatMap(sparkDots).map((d) => el("circle", d)));
    },
    dispose() { svg.replaceChildren(); },
  };
}

import type { CodeClipRole } from "@shared/clip-scene";
import type { ClipTransition } from "@shared/clip-variants";

/** KISFILM-KODBOL K2: a lépés-szerepek magyar címkéje és az áttűnés-receptek (tiszta adat, a színpad és a tesztek közös forrása). */
export const ROLE_LABEL: Record<CodeClipRole, string> = {
  hook: "Kérdés", terms: "Fogalmak", rule: "Szabály", why: "Miért?", proof: "Bizonyítás", example: "Példa", simplify: "Egyszerűsítés", mistake: "Gyakori hiba", recap: "Összefoglalás",
};

export type Path = "same" | "x" | "y" | "z" | "diag";
export type ItemFrom = { dx?: number; dy?: number; dz?: number; rx?: number; ry?: number; rz?: number; s?: number };
export type Fx = { path: Path; from: ItemFrom; overshoot?: boolean; burst?: boolean; sweep?: boolean; punch?: boolean; ms?: number };
/** Áttűnés-receptek: a tábla útja (kamera-utazás) és az elemek beúszása. */
export const TRANSITION_FX: Record<ClipTransition, Fx> = {
  pop: { path: "same", from: { s: 0.15 }, overshoot: true, burst: true },
  bounce: { path: "same", from: { dy: -2.2, s: 0.7 }, overshoot: true },
  "zoom-burst": { path: "same", from: { dz: -6, s: 0.5 }, burst: true, punch: true },
  "card-flip": { path: "same", from: { ry: Math.PI / 2 }, overshoot: true },
  slide: { path: "x", from: { dx: 3 }, overshoot: true },
  spin: { path: "same", from: { rz: -Math.PI, s: 0.3 }, overshoot: true },
  "iso-pan": { path: "diag", from: { dy: -0.6 } },
  wipe: { path: "same", from: { dx: -1.2 }, sweep: true },
  "fade-rise": { path: "same", from: { dy: -0.7 } },
  shutter: { path: "same", from: { rx: Math.PI / 2 } },
  "page-turn": { path: "x", from: { ry: -Math.PI / 2 } },
  tilt: { path: "diag", from: { rx: -0.6, dz: -1 } },
  "board-pan": { path: "x", from: { dz: 0.6, s: 0.92 } },
  "slide-up": { path: "y", from: { dy: -0.8 } },
  dolly: { path: "z", from: { dz: -3 } },
  "depth-fade": { path: "same", from: { dz: -9 }, ms: 800 },
  whip: { path: "x", from: { dx: 2.5 }, ms: 380 },
  "light-sweep": { path: "same", from: { dy: -0.4 }, sweep: true },
  parallax: { path: "x", from: { dz: -2 } },
  "focus-pull": { path: "same", from: { dz: 3, s: 1.2 }, ms: 700 },
};

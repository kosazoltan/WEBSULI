import { CLIP_TYPOGRAPHY, type ClipDiagramSkin, type ClipFamily, type ClipVariant } from "@shared/clip-variants";
import type { TextOpts } from "./text";

/**
 * KISFILM-KODBOL K2: a változat (paletta, ábra-skin, tipográfia) → a rajzolás konkrét stílusa. Tiszta függvény; a Three.js-t nem
 * importálja, így a lejátszó csomagrészén kívül is tesztelhető.
 */
export type CardTone = "main" | "chip" | "good" | "bad" | "accent";
export type ClipLook = {
  family: ClipFamily;
  variant: ClipVariant;
  display: { family: string; weight: number; tracking: number; upper: boolean };
  body: { family: string; weight: number };
  /** Kártya-stílus a tónus szerint (a szövegsík háttere, kerete, színe). */
  card(tone: CardTone): Pick<TextOpts, "bg" | "border" | "borderW" | "gloss" | "color"> & { radius: number };
  /** Kártyavastagság (3D csempe / fényes kocka); 0: lapos sík. */
  depth: number;
  dark: boolean;
};

type Skin = { bg: string | readonly string[] | null; border: string | null; gloss?: boolean; radius: number; ink?: string; depth: number };
const SKINS: Record<ClipDiagramSkin, (v: ClipVariant) => Skin> = {
  glossy: (v) => ({ bg: [v.palette.panel, v.palette.glow], border: v.palette.accent, gloss: true, radius: 0.5, depth: 0.22 }),
  candy: (v) => ({ bg: [v.palette.panel, v.palette.glow], border: v.palette.accent2, gloss: true, radius: 0.8, depth: 0.2 }),
  sticker: (v) => ({ bg: v.palette.panel, border: "#ffffff", radius: 0.45, depth: 0.12 }),
  bubble: () => ({ bg: ["rgba(255,255,255,0.95)", "rgba(220,240,255,0.92)"], border: "rgba(255,255,255,1)", gloss: true, radius: 1, depth: 0.14 }),
  frost: (v) => ({ bg: ["#ffffff", v.palette.glow], border: v.palette.accent, radius: 0.3, depth: 0.18 }),
  wood: () => ({ bg: ["#c08552", "#8c5a3c"], border: "#5e3b23", radius: 0.25, ink: "#fff8e7", depth: 0.24 }),
  paper: () => ({ bg: "#fbfaf6", border: "#d6ccc2", radius: 0.1, ink: "#22223b", depth: 0.04 }),
  "gold-frame": (v) => ({ bg: v.palette.panel, border: "#d4a017", radius: 0.2, depth: 0.1 }),
  glass: () => ({ bg: ["rgba(255,255,255,0.16)", "rgba(255,255,255,0.05)"], border: "rgba(255,255,255,0.38)", radius: 0.25, depth: 0 }),
  chalk: () => ({ bg: "rgba(20,35,58,0.88)", border: "rgba(240,244,248,0.45)", radius: 0.12, depth: 0.06 }),
  clay: (v) => ({ bg: [v.palette.glow, v.palette.panel], border: null, radius: 0.5, depth: 0.2 }),
  ink: (v) => ({ bg: "rgba(0,29,35,0.72)", border: v.palette.accent2, radius: 0.06, depth: 0 }),
  blueprint: () => ({ bg: "rgba(1,42,74,0.78)", border: "#89c2d9", radius: 0.04, depth: 0 }),
  neon: (v) => ({ bg: "rgba(20,20,31,0.82)", border: v.palette.accent, radius: 0.3, depth: 0 }),
  editorial: () => ({ bg: null, border: null, radius: 0, depth: 0 }),
  hologram: (v) => ({ bg: [`${v.palette.accent}33`, `${v.palette.accent}0a`], border: v.palette.accent, radius: 0.18, depth: 0 }),
  slate: () => ({ bg: ["#2a3442", "#1c232d"], border: "rgba(160,174,192,0.35)", radius: 0.08, depth: 0.08 }),
  film: () => ({ bg: "rgba(0,0,0,0.6)", border: null, radius: 0, depth: 0 }),
  tiles: () => ({ bg: ["#1d3a63", "#122540"], border: "rgba(127,151,178,0.65)", radius: 0.14, depth: 0.28 }),
  "ink-line": (v) => ({ bg: "rgba(14,34,54,0.6)", border: v.palette.accent, radius: 0.02, depth: 0 }),
  metal: () => ({ bg: ["#3a3f4a", "#22262e"], border: "#6c7380", gloss: true, radius: 0.1, depth: 0.16 }),
};

const lum = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
};

export function clipLook(variant: ClipVariant): ClipLook {
  const t = CLIP_TYPOGRAPHY[variant.typography] ?? CLIP_TYPOGRAPHY["inter-tight"];
  const skin = SKINS[variant.diagram](variant);
  const dark = lum(variant.palette.sky[0]) < 0.45;
  const pal = variant.palette;
  const cardInk = skin.ink ?? pal.ink;
  return {
    family: variant.family,
    variant,
    display: { family: t.family, weight: t.weight, tracking: t.tracking, upper: t.uppercaseTitle },
    // A felirat- és törzsszöveg a 9+. / v3 stílusa szerint Inter; a kicsiknél Nunito (lekerekített, olvasható).
    body: variant.family === "play" ? { family: "Nunito", weight: 800 } : { family: "Inter", weight: 600 },
    depth: skin.depth,
    dark,
    card(tone) {
      const base = { bg: skin.bg ?? undefined, border: skin.border ?? undefined, gloss: skin.gloss, color: cardInk, radius: skin.radius };
      switch (tone) {
        case "main": return base;
        case "chip": return { ...base, border: pal.accent, borderW: 6 };
        case "accent": return { ...base, bg: [pal.accent, pal.accent], border: pal.glow, color: lum(pal.accent) > 0.55 ? "#1a1a1a" : "#ffffff" };
        case "good": return { ...base, border: pal.good, borderW: 8 };
        case "bad": return { ...base, border: pal.bad, borderW: 8 };
      }
    },
  };
}

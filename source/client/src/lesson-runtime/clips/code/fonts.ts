import { CLIP_TYPOGRAPHY, type ClipVariant } from "@shared/clip-variants";

/**
 * KISFILM-KODBOL K2: a kisfilm betűinek lusta betöltése (csak a lejátszó csomagrésze hívja). A display-betűk a `/fonts/clip/`
 * mappából jönnek, a többi (Inter, Nunito, Lexend …) a leckeoldal már kiszolgált betűje. Legfeljebb `timeoutMs`-ig vár: lassú
 * hálózaton a kisfilm a tartalék betűvel indul (a vászon-szöveg akkor is olvasható).
 */
const FACES: ReadonlyArray<{ family: string; url: string; weight: string }> = [
  { family: "Barlow Condensed", url: "/fonts/clip/barlowcondensed-700.woff2", weight: "700" },
  { family: "Barlow Condensed", url: "/fonts/clip/barlowcondensed-300.woff2", weight: "300" },
  { family: "Titan One", url: "/fonts/clip/titanone-400.woff2", weight: "400" },
  { family: "Baloo 2", url: "/fonts/clip/baloo2-var.woff2", weight: "400 800" },
];
let registered = false;

export async function loadClipFonts(variant: ClipVariant, timeoutMs = 2500): Promise<void> {
  if (typeof document === "undefined" || !("fonts" in document)) return;
  const typo = CLIP_TYPOGRAPHY[variant.typography];
  if (!registered && typeof FontFace !== "undefined") {
    registered = true;
    for (const f of FACES) {
      try { document.fonts.add(new FontFace(f.family, `url(${f.url}) format("woff2")`, { weight: f.weight, display: "swap" })); } catch { /* régi böngésző: tartalék betű */ }
    }
  }
  const body = variant.family === "play" ? "800 40px \"Nunito\"" : "600 40px \"Inter\"";
  const wanted = [typo ? `${typo.weight} 40px "${typo.family}"` : "", body].filter(Boolean);
  await Promise.race([
    Promise.all(wanted.map((w) => document.fonts.load(w, "ÁÉŐŰáéőű").catch(() => []))),
    new Promise((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}

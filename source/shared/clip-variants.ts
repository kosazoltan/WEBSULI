import { seedFrom, seededShuffle } from "./seeded";

/**
 * KISFILM-KODBOL K1 (docs/specs/2026-11-30-kisfilm-kodbol.md): a kódos kisfilm előre definiált grafikai változatai. Tiszta adat és
 * determinisztikus választás (`Math.random`, óra, hálózat nélkül) — a szerver gyártáskor ezzel rögzíti a változatot a kisfilm
 * JSON-jában, a kliens lejátszó ugyanebből olvassa a megjelenést.
 *
 * Három stíluscsalád (a jóváhagyott demók szerint): `play` (1–4. évfolyam: fényes 3D játékvilág, érmék, szintlépés), `studio`
 * (5–8.: érett, sötét milliméterpapíros táblák, tanítás-elsődleges), `cinema` (9–12.: filmes mozgógrafika, mélységi tipográfia, részecskék).
 * Családonként 6 változat; egy családon belül MINDEN tengely (témavilág, paletta, kiemelő grafika, ábra-skin, áttűnés, tipográfia)
 * egyedi, így két szomszédos fejezet minden tengelyen különbözik.
 */
export const CLIP_FAMILIES = ["play", "studio", "cinema"] as const;
export type ClipFamily = (typeof CLIP_FAMILIES)[number];

/** Az évfolyam stíluscsaládja (0 = programozás: évfolyam nélküli, érett stílus). */
export function codeClipFamily(classroom: number): ClipFamily {
  if (classroom === 0) return "studio";
  if (classroom <= 4) return "play";
  if (classroom <= 8) return "studio";
  return "cinema";
}

export const CLIP_WORLDS = [
  // play
  "floating-island", "candy-land", "space-garden", "coral-reef", "snow-village", "jungle-camp",
  // studio
  "graph-navy", "slate-board", "drafting-desk", "dot-grid", "carbon-panel", "night-atlas",
  // cinema
  "deep-space", "earth-map", "blueprint-grid", "aurora-ridge", "ink-ocean", "neon-city",
] as const;
export type ClipWorld = (typeof CLIP_WORLDS)[number];

export const CLIP_ACCENTS = ["coins", "stars", "bubbles", "snowflakes", "leaves", "gems", "confetti", "shards", "petals", "dust", "rays", "orbits", "sparks", "grid-lines", "embers", "aurora", "rain", "fireflies"] as const;
export type ClipAccent = (typeof CLIP_ACCENTS)[number];

/** Az ábrák (kártyák, táblák, diagramok) megjelenése. */
export const CLIP_DIAGRAM_SKINS = ["glossy", "sticker", "candy", "bubble", "frost", "wood", "paper", "gold-frame", "glass", "chalk", "clay", "ink", "blueprint", "neon", "editorial", "hologram", "slate", "film", "tiles", "ink-line", "metal"] as const;
export type ClipDiagramSkin = (typeof CLIP_DIAGRAM_SKINS)[number];

export const CLIP_TRANSITIONS = ["pop", "bounce", "zoom-burst", "card-flip", "slide", "spin", "iso-pan", "wipe", "fade-rise", "shutter", "page-turn", "tilt", "board-pan", "slide-up", "dolly", "depth-fade", "whip", "light-sweep", "parallax", "focus-pull"] as const;
export type ClipTransition = (typeof CLIP_TRANSITIONS)[number];

/** Tipográfia: a már kiszolgált, magyar ékezetes (Ő/Ű) változtatható betűtípusok (`/fonts/lesson-fonts.css`) — új fontfájl nincs. */
export type ClipTypography = { id: string; family: string; weight: number; tracking: number; uppercaseTitle: boolean };
/**
 * A jóváhagyott demók saját display-fontjai (Barlow Condensed — 5–8. és 9–12.; Titan One, Baloo 2 — 1–4.) a lejátszó csomagrészével,
 * lustán töltődnek (`/fonts/clip/`, OFL, cmap-ellenőrzött Ő/Ű); a leckeoldal nem tölti be őket.
 */
export const CLIP_DISPLAY_FONTS = ["Barlow Condensed", "Titan One", "Baloo 2"] as const;
export const CLIP_TYPOGRAPHY: Readonly<Record<string, ClipTypography>> = {
  "titan-one": { id: "titan-one", family: "Titan One", weight: 400, tracking: 0.01, uppercaseTitle: false },
  "baloo-heavy": { id: "baloo-heavy", family: "Baloo 2", weight: 800, tracking: 0, uppercaseTitle: false },
  "barlow-bold": { id: "barlow-bold", family: "Barlow Condensed", weight: 700, tracking: 0.02, uppercaseTitle: true },
  "barlow-light": { id: "barlow-light", family: "Barlow Condensed", weight: 300, tracking: 0.04, uppercaseTitle: true },
  "barlow-cine": { id: "barlow-cine", family: "Barlow Condensed", weight: 700, tracking: 0.08, uppercaseTitle: true },
  "barlow-thin-cine": { id: "barlow-thin-cine", family: "Barlow Condensed", weight: 300, tracking: 0.12, uppercaseTitle: true },
  "nunito-black": { id: "nunito-black", family: "Nunito", weight: 900, tracking: 0, uppercaseTitle: false },
  "lexend-bold": { id: "lexend-bold", family: "Lexend", weight: 700, tracking: 0, uppercaseTitle: false },
  "figtree-heavy": { id: "figtree-heavy", family: "Figtree", weight: 900, tracking: 0, uppercaseTitle: true },
  "atkinson-bold": { id: "atkinson-bold", family: "Atkinson Hyperlegible Next", weight: 800, tracking: 0.01, uppercaseTitle: false },
  "nunitosans-black": { id: "nunitosans-black", family: "Nunito Sans", weight: 900, tracking: 0, uppercaseTitle: true },
  "sourcesans-black": { id: "sourcesans-black", family: "Source Sans 3", weight: 900, tracking: 0, uppercaseTitle: false },
  "inter-tight": { id: "inter-tight", family: "Inter", weight: 700, tracking: -0.02, uppercaseTitle: false },
  "lexend-light": { id: "lexend-light", family: "Lexend", weight: 500, tracking: 0, uppercaseTitle: false },
  "figtree-clean": { id: "figtree-clean", family: "Figtree", weight: 700, tracking: 0, uppercaseTitle: false },
  "sourceserif-semibold": { id: "sourceserif-semibold", family: "Source Serif 4", weight: 600, tracking: 0, uppercaseTitle: false },
  "atkinson-regular": { id: "atkinson-regular", family: "Atkinson Hyperlegible Next", weight: 600, tracking: 0, uppercaseTitle: false },
  "nunitosans-bold": { id: "nunitosans-bold", family: "Nunito Sans", weight: 700, tracking: 0.02, uppercaseTitle: true },
  "inter-display": { id: "inter-display", family: "Inter", weight: 800, tracking: 0.06, uppercaseTitle: true },
  "sourceserif-display": { id: "sourceserif-display", family: "Source Serif 4", weight: 700, tracking: -0.01, uppercaseTitle: false },
  "lexend-wide": { id: "lexend-wide", family: "Lexend", weight: 600, tracking: 0.12, uppercaseTitle: true },
  "figtree-black": { id: "figtree-black", family: "Figtree", weight: 900, tracking: 0.04, uppercaseTitle: true },
  "sourcesans-light": { id: "sourcesans-light", family: "Source Sans 3", weight: 300, tracking: 0.08, uppercaseTitle: true },
  "atkinson-mono": { id: "atkinson-mono", family: "Atkinson Hyperlegible Next", weight: 700, tracking: 0.1, uppercaseTitle: true },
};

/** Paletta: égbolt / háttér két színe, talaj, szöveg, panel, két kiemelő, jó / rossz jelzés, izzás. Minden szín `#rrggbb`. */
export type ClipPalette = { sky: readonly [string, string]; ground: string; ink: string; panel: string; accent: string; accent2: string; good: string; bad: string; glow: string };

export type ClipVariant = {
  id: string;
  family: ClipFamily;
  /** Magyar név (admin / napló). */
  name: string;
  palette: ClipPalette;
  world: ClipWorld;
  /** Fő és másodlagos kiemelő grafika (részecskék, jutalom-elemek). */
  accents: readonly [ClipAccent, ClipAccent];
  diagram: ClipDiagramSkin;
  transition: ClipTransition;
  typography: string;
  /** A lecke tananyag-témája (`experience.theme`), amelyhez a változat illik: az 1. fejezet ehhez igazodik, ha a családban van ilyen. */
  themes: readonly string[];
};

const p = (sky0: string, sky1: string, ground: string, ink: string, panel: string, accent: string, accent2: string, good: string, bad: string, glow: string): ClipPalette =>
  ({ sky: [sky0, sky1], ground, ink, panel, accent, accent2, good, bad, glow });

export const CODE_CLIP_VARIANTS: readonly ClipVariant[] = [
  // ---- play (1–4.): fényes, játékos játékvilágok
  { id: "play-sziget", family: "play", name: "Lebegő sziget", world: "floating-island", accents: ["coins", "stars"], diagram: "glossy", transition: "pop", typography: "titan-one",
    palette: p("#7cc8ff", "#d8f1ff", "#6cc04a", "#1d3557", "#fffdf4", "#ffb703", "#fb5607", "#2a9d8f", "#e63946", "#fff3b0"), themes: ["meadow", "forest", "ocean"] },
  { id: "play-cukorvaros", family: "play", name: "Cukorkaváros", world: "candy-land", accents: ["confetti", "gems"], diagram: "candy", transition: "bounce", typography: "figtree-heavy",
    palette: p("#ffc8dd", "#fff0f6", "#ff8fab", "#3d1a4a", "#fffafc", "#ff006e", "#8338ec", "#06d6a0", "#ef233c", "#ffe5ec"), themes: ["candy", "berry", "princess"] },
  { id: "play-urkert", family: "play", name: "Űrkert", world: "space-garden", accents: ["stars", "orbits"], diagram: "sticker", transition: "zoom-burst", typography: "lexend-bold",
    palette: p("#241a5c", "#5b3cc4", "#8be9a8", "#fdfbff", "#2d2370", "#ffd166", "#4cc9f0", "#80ed99", "#ff5d8f", "#c8b6ff"), themes: ["space", "cosmos", "magic"] },
  { id: "play-korallzatony", family: "play", name: "Korallzátony", world: "coral-reef", accents: ["bubbles", "petals"], diagram: "bubble", transition: "slide", typography: "atkinson-bold",
    palette: p("#00b4d8", "#caf0f8", "#ffd6a5", "#023e8a", "#f1fbff", "#ff7b54", "#ffd166", "#52b788", "#d62828", "#bde0fe"), themes: ["ocean-kids", "ocean"] },
  { id: "play-hofalu", family: "play", name: "Hófalu", world: "snow-village", accents: ["snowflakes", "sparks"], diagram: "frost", transition: "card-flip", typography: "nunitosans-black",
    palette: p("#a2d2ff", "#f0f8ff", "#ffffff", "#14213d", "#ffffff", "#4361ee", "#f72585", "#2ec4b6", "#e5383b", "#e0fbfc"), themes: ["dojo", "arena"] },
  { id: "play-dzsungel", family: "play", name: "Dzsungeltábor", world: "jungle-camp", accents: ["leaves", "fireflies"], diagram: "wood", transition: "spin", typography: "baloo-heavy",
    palette: p("#8ac926", "#e9f5db", "#52b788", "#1b4332", "#fefae0", "#ff9f1c", "#e76f51", "#2d6a4f", "#c1121f", "#fff3c4"), themes: ["jungle", "forest", "sunset"] },
  // ---- studio (5–8.): a jóváhagyott v3 nyelve — sötét, milliméterpapíros táblák, kiemelkedő 3D csempék, kamera-utazás a táblák
  // között; borostyán (bővítés / kiemelés), türkiz (második művelet), piros (hiba). Figura, pasztell, játék-UI nincs.
  { id: "studio-millimeter", family: "studio", name: "Milliméterpapír", world: "graph-navy", accents: ["dust", "grid-lines"], diagram: "tiles", transition: "board-pan", typography: "barlow-bold",
    palette: p("#0b1a33", "#06101f", "#10284a", "#eaf2ff", "#0f2340", "#ffb347", "#2ec4b6", "#2ec4b6", "#ff5a5f", "#ffd08a"), themes: ["paper", "ocean", "cosmos"] },
  { id: "studio-pala", family: "studio", name: "Palatábla", world: "slate-board", accents: ["rays", "dust"], diagram: "slate", transition: "wipe", typography: "inter-tight",
    palette: p("#1c2430", "#11161d", "#232d3b", "#f1f5f9", "#18202b", "#f4a259", "#5bc0be", "#5bc0be", "#e5383b", "#ffd6a5"), themes: ["dojo", "arena"] },
  { id: "studio-tervezoasztal", family: "studio", name: "Tervezőasztal", world: "drafting-desk", accents: ["grid-lines", "sparks"], diagram: "ink-line", transition: "slide-up", typography: "barlow-light",
    palette: p("#102a43", "#0a1b2c", "#16324f", "#e6f1ff", "#0e2236", "#ffc857", "#41ead4", "#41ead4", "#ff6b6b", "#fff1b8"), themes: ["sunset", "paper"] },
  { id: "studio-pontracs", family: "studio", name: "Pontrács", world: "dot-grid", accents: ["sparks", "orbits"], diagram: "glass", transition: "fade-rise", typography: "lexend-light",
    palette: p("#141b2d", "#0b0f1a", "#1d2640", "#eef2ff", "#141b2d", "#f6ae2d", "#33a1fd", "#33a1fd", "#ef476f", "#ffe29a"), themes: ["space", "magic", "berry"] },
  { id: "studio-karbon", family: "studio", name: "Karbonpanel", world: "carbon-panel", accents: ["shards", "rays"], diagram: "metal", transition: "shutter", typography: "figtree-clean",
    palette: p("#1a1d24", "#0e1014", "#22262f", "#f5f5f5", "#16191f", "#ffb703", "#219ebc", "#219ebc", "#d62828", "#ffe8a3"), themes: ["candy", "arena", "princess"] },
  { id: "studio-ejszakai-atlasz", family: "studio", name: "Éjszakai atlasz", world: "night-atlas", accents: ["orbits", "dust"], diagram: "chalk", transition: "tilt", typography: "sourceserif-semibold",
    palette: p("#0d1b2a", "#1b263b", "#1f3147", "#f0f4f8", "#13233a", "#e9c46a", "#2a9d8f", "#2a9d8f", "#e76f51", "#f8e1a1"), themes: ["forest", "meadow", "jungle", "ocean-kids"] },
  // ---- cinema (9–12.): filmes mozgógrafika, mélységi tipográfia (Barlow Condensed + Inter felirat), 3D térkép, részecskék
  { id: "cinema-melyur", family: "cinema", name: "Mélyűr", world: "deep-space", accents: ["stars", "embers"], diagram: "hologram", transition: "dolly", typography: "barlow-cine",
    palette: p("#03045e", "#000814", "#0b132b", "#f1faee", "#0d1b2a", "#4cc9f0", "#f72585", "#80ffdb", "#ff595e", "#4895ef"), themes: ["space", "cosmos"] },
  { id: "cinema-terkep", family: "cinema", name: "Földtérkép", world: "earth-map", accents: ["embers", "dust"], diagram: "editorial", transition: "depth-fade", typography: "barlow-thin-cine",
    palette: p("#0f2027", "#203a43", "#2c5364", "#f8f9fa", "#13262f", "#f4a261", "#2ec4b6", "#90be6d", "#f94144", "#ffb703"), themes: ["sunset", "paper"] },
  { id: "cinema-tervrajz", family: "cinema", name: "Tervrajz", world: "blueprint-grid", accents: ["grid-lines", "sparks"], diagram: "blueprint", transition: "wipe", typography: "lexend-wide",
    palette: p("#012a4a", "#013a63", "#01497c", "#e0fbfc", "#012a4a", "#61a5c2", "#ffd60a", "#52b788", "#ef476f", "#89c2d9"), themes: ["dojo", "arena"] },
  { id: "cinema-sarkifeny", family: "cinema", name: "Sarki fény", world: "aurora-ridge", accents: ["aurora", "snowflakes"], diagram: "glass", transition: "light-sweep", typography: "figtree-black",
    palette: p("#10002b", "#240046", "#3c096c", "#f8f7ff", "#1a0b38", "#72efdd", "#c77dff", "#64dfdf", "#ff4d6d", "#80ffdb"), themes: ["magic", "princess", "berry"] },
  { id: "cinema-tintaocean", family: "cinema", name: "Tintaóceán", world: "ink-ocean", accents: ["rain", "shards"], diagram: "ink", transition: "focus-pull", typography: "sourcesans-light",
    palette: p("#001219", "#005f73", "#0a9396", "#f1faee", "#001d23", "#94d2bd", "#ee9b00", "#94d2bd", "#ae2012", "#e9d8a6"), themes: ["ocean", "ocean-kids", "forest"] },
  { id: "cinema-neonvaros", family: "cinema", name: "Neonváros", world: "neon-city", accents: ["fireflies", "rays"], diagram: "neon", transition: "whip", typography: "atkinson-mono",
    palette: p("#0b090a", "#22223b", "#161a1d", "#fdfffc", "#14141f", "#f15bb5", "#00f5d4", "#00f5d4", "#ff006e", "#fee440"), themes: ["candy", "jungle", "meadow"] },
];

/** Az összes tengely, amelyen két szomszédos fejezet változatának különböznie kell. */
export const CLIP_VARIANT_AXES = ["world", "palette", "accent", "diagram", "transition", "typography"] as const;
export function variantAxisValue(v: ClipVariant, axis: (typeof CLIP_VARIANT_AXES)[number]): string {
  switch (axis) {
    case "world": return v.world;
    case "palette": return `${v.palette.sky[0]}|${v.palette.accent}`;
    case "accent": return v.accents[0];
    case "diagram": return v.diagram;
    case "transition": return v.transition;
    case "typography": return v.typography;
  }
}

export const clipVariantById = (id: string): ClipVariant | undefined => CODE_CLIP_VARIANTS.find((v) => v.id === id);
export const clipVariantsOf = (family: ClipFamily): ClipVariant[] => CODE_CLIP_VARIANTS.filter((v) => v.family === family);

/**
 * A lecke változat-sorrendje: a családon belüli 6 változat leckénként (azonosítóból) kevert sora; ha a lecke tananyag-témájához
 * (`theme`) illik változat, az kerül előre (az 1. fejezet így a lecke saját hangulatát veszi fel). A sor ciklikus: a szomszédos
 * fejezetek mindig két különböző változatot kapnak, és bármely egymás utáni 6 fejezet mind a 6-ot.
 */
export function clipVariantOrder(lessonId: string, family: ClipFamily, theme?: string): ClipVariant[] {
  const order = seededShuffle(clipVariantsOf(family), seedFrom(`clipvar\u0001${family}\u0001${lessonId}`));
  const fit = theme ? order.findIndex((v) => v.themes.includes(theme)) : -1;
  return fit > 0 ? [...order.slice(fit), ...order.slice(0, fit)] : order;
}

/** A fejezet változata (determinisztikus: ugyanaz a lecke + fejezet mindig ugyanazt adja). */
export function codeClipVariantFor(lessonId: string, sectionIndex: number, family: ClipFamily, theme?: string): ClipVariant {
  const order = clipVariantOrder(lessonId, family, theme);
  return order[((sectionIndex % order.length) + order.length) % order.length];
}

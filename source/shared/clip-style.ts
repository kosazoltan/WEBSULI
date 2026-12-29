import { designThemeForClassroom, type DesignThemeId } from "./lesson-design";

/**
 * Spec docs/specs/2026-11-10-fejezet-kisfilmek-v2.md (4.): a kisfilm KOROSZTÁLYOS profilja. Ahogy a tananyag képi és színvilága
 * évfolyamsávonként más, úgy a kisfilm figurája, képi stílusa, ábrastílusa, mesélése és hangja is. Egyetlen adatszerkezet: ebből
 * dolgozik a képbrief, a forgatókönyvíró utasítása, a hanggyártás és a lejátszó megjelenése.
 */
export type ClipBandStyle = {
  /** Angol stílusmondat a képmodellnek. */
  imageStyle: string;
  /** Az állandó figura(k) szó szerinti, minden képbriefbe bemásolt leírása; null: a sávban nincs figura. */
  cast: string | null;
  /** A sáv saját képi szabálya (a közös tiltások mellé). */
  imageRule: string;
  narration: {
    scenes: readonly [number, number];
    /** Egy jelenet elmondott szövegének plafonja (karakter). */
    sayMax: number;
    /** A kisfilm összes elmondott szövegének plafonja (mérve: a hosszabb szöveg aránytalanul hosszú és drága kisfilmet ad). */
    totalMax: number;
    /** Magyar szabályok a forgatókönyvírónak (ember vagy modell). */
    rules: readonly string[];
  };
  voice: {
    /** A hang azonosítója a szolgáltatónál (Microsoft: `hu-HU-…`, ElevenLabs: 20 jel). */
    id: string;
    name: string;
    model: string;
  };
  /** A lejátszó megjelenése (CSS-változók). */
  look: { radius: string; stroke: string; panel: string; ink: string; accent: string; accent2: string; font: "rounded" | "clean"; captionPx: number };
};

/** Minden sávban érvényes képi tiltások (a leckeborító szabályaival egyezően). */
export const CLIP_IMAGE_COMMON = "Wide 16:9 scene with calm empty space in the lower third for an overlay. Absolutely no text, letters, digits, numerals, symbols, equations, labels, signs, logos, watermarks or UI elements anywhere in the image. No brands or copyrighted characters. Gender-neutral and inclusive, no stereotypes. Safe for school children: nothing scary, violent or sad, and no weapons anywhere (no spears, swords, bows, guns, not even on racks or walls). No flags, emblems or crests. Original artwork.";

/**
 * A hangmodell hangonként más (mérve 2026-11-10, független beszédfelismerővel, 12–12 felolvasáson): Csaba a flash modellel 12/12
 * betűre pontos; Vera a flash modellel csak 4/12 (a tulajdonos is hibásnak hallotta), az `eleven_v4` modellel 10/12, a maradék 1 betű.
 */
const VERA = { id: "xjlfQQ3ynqiEyRpArrT8", name: "Vera", model: "eleven_v4" } as const;
const CSABA = { id: "TCjj4QxGBFJeq0ODYm1f", name: "Csaba", model: "eleven_flash_v2_5" } as const;
/** Tulajdonosi döntés 2026-12-29: az alapértelmezett mesélő a Microsoft Bence (férfi) és Lilla (női); tartalékuk Csaba és Vera. */
const BENCE = { id: "hu-HU-Bence:MAI-Voice-2.1", name: "Bence", model: "mai-voice-2.1" } as const;
const LILLA = { id: "hu-HU-Lilla:MAI-Voice-2.1", name: "Lilla", model: "mai-voice-2.1" } as const;
/** A nagyok közös képi nyelve: stilizált 2D rajzfilm, nem fotó (tulajdonosi irány 2026-11-10: minden korosztály rajzfilmszerű). */
const FLAT_2D = "Clean modern stylized 2D animation illustration, flat shading with subtle gradients, crisp shapes, like a contemporary science explainer animation, not photographic, not childish.";

export const CLIP_BAND_STYLE: Readonly<Record<DesignThemeId, ClipBandStyle>> = {
  explorer: {
    imageStyle: "Soft, rounded storybook illustration for young children, warm natural light, fresh mint and leaf greens with sunny yellow accents, simple large friendly shapes, thick gentle outlines, gentle depth like a modern picture book.",
    cast: "Recurring character in every image: Bodza, a small friendly hedgehog with a round cream face, big curious eyes, soft brown spines and a tiny yellow scarf, always shown clearly, cheerful and curious.",
    imageRule: "One clear subject, very few objects, nothing tiny or detailed.",
    narration: {
      scenes: [3, 3], sayMax: 90, totalMax: 270,
      rules: [
        "Egy kisfilm egyetlen gondolatot mutat meg.", "Rövid, egyszerű mondatok; szakszó csak azonnali, hétköznapi magyarázattal.",
        "Bodza, a kíváncsi sün kérdez vagy rácsodálkozik; a mesélő megszólítja a gyereket (te).", "A végén egy vidám, megerősítő mondat.",
      ],
    },
    voice: LILLA,
    look: { radius: "28px", stroke: "5px", panel: "#FFFDF2", ink: "#174A39", accent: "#17865F", accent2: "#F2B705", font: "rounded", captionPx: 22 },
  },
  adventure: {
    imageStyle: "Painterly adventure illustration for children aged nine to eleven, warm sand, apricot and orange tones with turquoise accents, sense of expedition and discovery, lively but uncluttered, soft hand-painted brushwork. The place is exactly the one the scene names (a classroom stays a classroom, a shop stays a shop); the expedition mood comes from colour and light, never from an added desert or canyon backdrop.",
    cast: "Recurring characters in every image: two child explorers about ten years old, Zsofi with short dark curly hair, a turquoise jacket and a small orange backpack, and Marci with light brown hair, a mustard yellow sweater and binoculars around his neck; friendly simple faces, shown from a little distance.",
    imageRule: "The children observe or point at the phenomenon; the landscape or object of the lesson is the main subject.",
    narration: {
      scenes: [3, 4], sayMax: 130, totalMax: 420,
      rules: [
        "Kaland: egy helyzet, amelyben Zsófi és Marci felfedez valamit — kihívás, megfigyelés, szabály.", "Élénk, barátságos, tegező; „gyere, nézzük meg” hang.",
        "Mondatonként egy új információ; a szakszó elhangzik és a képen megmutatkozik.", "A végén a szabály egy mondatban.",
      ],
    },
    voice: LILLA,
    look: { radius: "20px", stroke: "4px", panel: "#FFF8EA", ink: "#703C1B", accent: "#C36A28", accent2: "#0B7C71", font: "rounded", captionPx: 19 },
  },
  studio: {
    imageStyle: "Mature, inspiring semi-realistic digital illustration for young teenagers, indigo, violet and teal palette, modern everyday settings, cinematic framing, no childish cartoon look.",
    cast: null,
    imageRule: "No mascots or cartoon characters. People only as contemporary teenagers in everyday situations, seen from behind, in profile from a distance or as silhouettes, no close-up faces.",
    narration: {
      scenes: [4, 4], sayMax: 170, totalMax: 480,
      rules: [
        "Hétköznapi, kortárs helyzetből indul, és arra felel: miért van ez így?", "Természetes, nem gyerekes és nem kioktató hang; tegező.",
        "Jelenség → magyarázat → szabály → egy példa a fejezetből.", "Nincs kabala, nincs mesei keret.",
      ],
    },
    voice: BENCE,
    look: { radius: "14px", stroke: "3px", panel: "#F7F6FF", ink: "#292F62", accent: "#5159A8", accent2: "#0B8F8A", font: "clean", captionPx: 17 },
  },
  laboratory: {
    imageStyle: `${FLAT_2D} Cool blues and graphite with a warm accent, engineering and science subjects, precise and serious.`,
    cast: null,
    imageRule: "No mascots or cartoon characters. The physical phenomenon or object is the main subject; people only from behind or far away, no identifiable faces.",
    narration: {
      scenes: [4, 4], sayMax: 200, totalMax: 480,
      rules: [
        "Tárgyszerű, pontos: jelenség → fogalom vagy törvény → számolás a fejezet adataival.", "Felnőttesen, tegezve; nincs kabala, nincs mese, nincs felkiáltó lelkesedés.",
        "A szakszavak pontosan úgy hangzanak el, ahogy a fejezetben állnak.", "A képlet szavakkal hangzik el, a jelölés az ábrán jelenik meg.",
      ],
    },
    voice: BENCE,
    look: { radius: "8px", stroke: "2px", panel: "#F4F9FF", ink: "#143B62", accent: "#226493", accent2: "#0B7480", font: "clean", captionPx: 16 },
  },
  future: {
    imageStyle: `${FLAT_2D} Deep navy with warm sunset or teal light, wide cinematic framing, sophisticated and calm.`,
    cast: null,
    imageRule: "No mascots or cartoon characters. People only seen from behind or far away, no identifiable faces.",
    narration: {
      scenes: [4, 4], sayMax: 220, totalMax: 480,
      rules: [
        "Összefüggés és alkalmazás: hol számít ez a vizsgán, a továbbtanulásban, a valós döntésekben?", "Felnőtt, dokumentumfilmes hang; tegező, de nem bizalmaskodó.",
        "Állítás → indoklás → következmény; egy pontos példa a fejezetből.", "Nincs kabala, nincs mese.",
      ],
    },
    voice: BENCE,
    look: { radius: "6px", stroke: "2px", panel: "#132540", ink: "#EFF8FF", accent: "#0C929C", accent2: "#F5B841", font: "clean", captionPx: 16 },
  },
};

export function clipBandFor(classroom: number): DesignThemeId {
  return designThemeForClassroom(classroom);
}

export type ClipNarrator = ClipBandStyle["voice"];
export const CLIP_VOICE_VERA: ClipNarrator = VERA;
export const CLIP_VOICE_CSABA: ClipNarrator = CSABA;
export const CLIP_VOICE_BENCE: ClipNarrator = BENCE;
export const CLIP_VOICE_LILLA: ClipNarrator = LILLA;

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** Az összetett nevekben a humán jel dönt („Művészettörténet”, „Hon- és népismeret”), ezért ezt nézzük előbb. */
const HUMANITIES = /magyar(?!orszag)|irodal|nyelv|olvas|iras|fogalmaz|helyesir|tortenel|tortenet|nepismeret|etika|erkolcs|hittan|vallas|filozof|pszichol|tarsadal|allampolg|angol|nemet|francia|spanyol|olasz|latin|english|german|french|enek|zene|muvesz|rajz|vizual|drama|mozgokep|media|human/;
const SCIENCES = /matek|matemat|math|szamtan|geometr|algebra|fizik|physic|kemi|chemi|biolog|geograf|termeszet|kornyezet|informat|digital|programoz|robot|technik|csillagasz|muszaki|real/;
/**
 * A mesélő a tantárgyból (tulajdonosi kérés 2026-12-29): humántárgynál női hang (Lilla), reáltárgynál férfi hang (Bence). Be nem
 * sorolható tárgynál a korábbi szabály marad: alsó tagozat (1–4.) női, a többi férfi.
 */
export function clipVoiceFor(subject: string, classroom: number): ClipNarrator {
  const s = plain(subject ?? "").replace(/programozasi nyelv\p{L}*/gu, "programozas").replace("foldrajz", "geografia");
  if (HUMANITIES.test(s)) return LILLA;
  if (SCIENCES.test(s)) return BENCE;
  return Number.isInteger(classroom) && classroom >= 1 && classroom <= 4 ? LILLA : BENCE;
}
const female = (voice: Pick<ClipNarrator, "name">) => voice.name === "Vera" || voice.name === "Lilla";
/** Ugyanaz a nem a Microsoftnál (elsődleges), illetve az ElevenLabsnél (tartalék). */
export const maiNarrator = (voice: Pick<ClipNarrator, "name">): ClipNarrator => (female(voice) ? LILLA : BENCE);
export const elevenNarrator = (voice: Pick<ClipNarrator, "name">): ClipNarrator => (female(voice) ? VERA : CSABA);
/** A végső tartalék: a másik ElevenLabs-mesélő. */
export const elevenAltNarrator = (voice: Pick<ClipNarrator, "name">): ClipNarrator => (female(voice) ? CSABA : VERA);

/**
 * Írásos tárgy a jelenetben (füzet, munkalap, tábla, könyv, képernyő…). Élő mérés (Render-napló 2026-11-26–28): a seedance-2.0-mini
 * kisfilmek 11 bukott fejezete a kezdőkép minőségkapuján bukott, „text: true” okkal — írás / nyelvtan témájú jeleneteknél a képmodell a
 * tiltás ellenére írást rajzol a lapra. Ilyenkor a lapok, táblák kifejezetten ÜRESEK.
 */
export const CLIP_WRITING_OBJECT = /\b(notebooks?|workbooks?|worksheets?|books?|pages?|papers?|sheets?|blackboards?|whiteboards?|chalkboards?|boards?(?! games?)|letters?|writ(?:e|es|ing|ten)|handwriting|notes?|messages?|posters?|signs?|maps?|screens?|tablets?|laptops?|computers?|phones?|newspapers?|magazines?|cards?(?! games?)|labels?|envelopes?|diary|diaries|textbooks?|exercise (?:books?|sheets?)|menus?|calendars?|charts?)\b/i;
export const CLIP_BLANK_SURFACES = "Every paper, page, notebook, book, board, card, sign, map and screen in the scene is completely blank (plain colour, no marks, no lines, no symbols) or seen from behind; if someone is writing, show it only as a pencil touching an empty page.";
/**
 * A kezdőkép-utasítás változata. A „failed” sor ezt rögzíti: régebbi változattal elhasznált próbálkozás után a fejezet az új utasítással
 * újra kap esélyt (#668 review: a két próbálkozást elhasznált fejezetek különben soha nem kapnák meg a javított utasítást).
 */
// 3 (2026-11-29, KISFILM-MATEK-KEP): írásfelület-tilalom — a 2-es verzióval elbukott (kimerült) fejezetek új esélyt kapnak;
// a kész (ready) kisfilmek NEM gyártódnak újra.
// 4 (2026-11-29, KISFILM-KEPKAPU-GYOKEROK): kezdőkép-létra (célzott javítás → átírás → tartalék), fegyvertilalom, kalibrált képkapu.
export const CLIP_PROMPT_VERSION = 4;

/**
 * A képmodell teljes utasítása egy beállításhoz: a helyzet + (ha van) a képkapu bukására célzott javítás + a figura + a sáv stílusa
 * és szabálya + a közös tiltások. Az üres-felület kiegészítés csak a helyzet szövegétől függ (a javítás szövegétől nem).
 */
export function clipImagePrompt(brief: string, band: DesignThemeId, fix = ""): string {
  const style = CLIP_BAND_STYLE[band];
  const blank = CLIP_WRITING_OBJECT.test(brief) ? CLIP_BLANK_SURFACES : "";
  return [brief.trim(), fix.trim(), style.cast, style.imageStyle, style.imageRule, blank, CLIP_IMAGE_COMMON].filter(Boolean).join(" ");
}

/** A képkapu ítélete: `ok` és a megjegyzés; a jelzők (ha a kapu megadta) a célzott javításhoz. */
export type ClipFrameVerdict = { ok: boolean; note: string; text?: boolean; unsafe?: boolean; matches?: boolean };

/**
 * KISFILM-KEPKAPU-GYOKEROK (mérve 2026-11-29, 100 bukás): az újrapróba korábban UGYANAZT az utasítást küldte, ezért ugyanúgy bukott.
 * A következő kép a bukás okára célzott kiegészítést kap: szövegnél minden írható / jelet hordozó tárgy elmarad, fegyvernél
 * semmilyen fegyver, eltérésnél a fő tárgy nagy és egyértelmű. Ismeretlen ok (képhiba, üres kapuválasz): mindhárom, röviden.
 */
export function clipImageFix(verdict: ClipFrameVerdict): string {
  const known = verdict.text !== undefined || verdict.unsafe !== undefined || verdict.matches !== undefined;
  const parts: string[] = [];
  if (verdict.text || !known) parts.push("The previous picture failed because writing or symbols appeared: leave out every object that could carry writing (paper, books, boards, cards, signs, screens, packaging, flags, labels) — every surface is plain and unmarked.");
  if (verdict.unsafe || !known) parts.push("No weapons at all (no spears, swords, bows, shields), nothing threatening: people hold everyday objects in a calm, friendly moment.");
  if (verdict.matches === false) parts.push("Make the main subject of the situation large, centred and unmistakable, with a simple uncluttered background.");
  return parts.join(" ");
}

/**
 * A létra utolsó foka: írható felület, jel és fegyver nélküli, nyugodt szabadtéri kompozíció (a sáv figurája / szereplői a
 * `clipImagePrompt`-tal kerülnek bele). Itt csak a szöveg és a biztonság számít — a kisfilm ábrája és hangja viszi a tartalmat.
 */
export const CLIP_FALLBACK_SCENE = "A calm, sunny outdoor moment on a grassy meadow with a few trees, smooth round pebbles and wild flowers under a clear blue sky.";
/** A tartalék kép mozgása és magyar képleírása (az eredeti jelenet mezői a lecserélt tárgyakról szólnának). */
export const CLIP_FALLBACK_MOTION = "The camera drifts slowly across the meadow while grass and wild flowers sway gently in a light breeze.";
export const CLIP_FALLBACK_ALT = "Napos rét néhány fával, sima kavicsokkal és vadvirágokkal.";

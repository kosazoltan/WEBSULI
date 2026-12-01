/**
 * TGM S6c-2a (docs/specs/2026-11-29-tgm-s6c2a-sav-abrak.md): a négy leíratlan ábrafajta (tört, térkép, szóépítés, mondatrészek)
 * tiszta elrendezés-logikája — a megjelenítő (`client/src/lesson-runtime/blocks/variety-visuals.tsx`) csak rajzol.
 * A paraméterek modellből jönnek: minden olvasó tűrő (hibás érték → ésszerű alapérték vagy kiesés, sosem kivétel).
 */

type Params = Record<string, unknown>;

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const finite = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/* ------------------------------------------------------------------ tört (L3) */

/** Ennyi cikkig / celláig rajzolunk darabonként; nagyobb nevezőnél a kitöltés arányos (folytonos), a tört ÉRTÉKE nem változik. */
export const FRACTION_MAX_DENOMINATOR = 24;
export const FRACTION_MAX_BARS = 5;

export type FractionLayout = {
  /** a megadott számláló és nevező — a felirat és az akadálymentes szöveg ezt mutatja (review #701: az érték nem torzulhat) */
  numerator: number;
  denominator: number;
  /** darabonként rajzolt cikkek / cellák száma egy egészben; 0 = arányos, folytonos kitöltés (nevező > FRACTION_MAX_DENOMINATOR) */
  cells: number;
  /** valódi egészrész (17/4 → 4) */
  wholes: number;
  /** maradék számláló (17/4 → 1) */
  remainder: number;
  improper: boolean;
  /** sávonként a kitöltött rész a nevezőhöz mérve (legfeljebb FRACTION_MAX_BARS teljes sáv + a maradék sávja) */
  bars: number[];
  /** a sávként meg nem jelenített teljes egészek száma (szövegesen) */
  hiddenWholes: number;
  /** a kör kitöltött része a nevezőhöz mérve: a maradék; maradék nélküli áltörtnél a teljes kör */
  pieFilled: number;
};

export function fractionLayout(rawNumerator: unknown, rawDenominator: unknown): FractionLayout {
  // A megadott érték változatlan (review #701): negatív vagy nem egész szám sem kerekítődik / fordul át; a rajz a nagyságot
  // mutatja, nem egész értéknél arányos (folytonos) kitöltéssel. Csak a hiányzó / érvénytelen érték kap alapértéket.
  const d = finite(rawDenominator);
  const denominator = d !== null && d > 0 ? d : 2;
  const n = finite(rawNumerator);
  const numerator = n ?? 1;
  const size = Math.abs(numerator);
  const wholes = Math.floor(size / denominator + 1e-9);
  const remainder = Math.max(0, size - wholes * denominator);
  const exact = Number.isInteger(numerator) && Number.isInteger(denominator);
  const shownWholes = Math.min(wholes, FRACTION_MAX_BARS);
  const hasRest = remainder > 1e-9;
  const bars = [...Array.from({ length: shownWholes }, () => denominator), ...(hasRest || wholes === 0 ? [remainder] : [])];
  return {
    numerator, denominator, cells: exact && denominator <= FRACTION_MAX_DENOMINATOR ? denominator : 0, wholes, remainder,
    improper: size >= denominator, bars, hiddenWholes: wholes - shownWholes,
    pieFilled: hasRest || wholes === 0 ? remainder : denominator,
  };
}

/** Szám magyar írásmóddal (tizedesvessző, valódi mínuszjel) a tört feliratához. */
export function fractionNumberText(v: number): string {
  const t = String(Math.round(Math.abs(v) * 1000) / 1000).replace(".", ",");
  return v < 0 ? `−${t}` : t;
}

/* ------------------------------------------------------------------ térkép (L4) */

export const MAP_MAX_SPOTS = 8;
/** A térkép dobozának aránya magasság / szélesség (CSS `aspect-ratio: 5 / 3`) — a távolságot a doboz arányában mérjük. */
export const MAP_Y_SCALE = 0.6;
/** Két jelölő középpontjának legkisebb távolsága a doboz szélességének százalékában (360 px-es nézetben is > a jelölő mérete). */
export const MAP_MIN_GAP = 13;
const MAP_X = [6, 94] as const;
const MAP_Y = [10, 90] as const;

export type MapSpot = { label: string; x: number; y: number };

/** Determinisztikus széttolás: az egymáshoz MAP_MIN_GAP-nél közelebbi jelölők szétmennek, a dobozon belül maradva. */
export function spreadMapSpots(raw: unknown): MapSpot[] {
  const spots: MapSpot[] = (Array.isArray(raw) ? raw : [])
    .filter((s): s is Params => !!s && typeof s === "object" && !Array.isArray(s))
    .map((s) => ({ label: str(s.label), x: finite(s.x), y: finite(s.y) }))
    .filter((s) => s.label)
    .slice(0, MAP_MAX_SPOTS)
    .map((s, i) => ({ label: s.label, x: clamp(s.x ?? 15 + i * 11, ...MAP_X), y: clamp(s.y ?? 50, ...MAP_Y) }));
  const gap = MAP_MIN_GAP + 0.05;
  for (let iter = 0; iter < 2000; iter++) {
    let moved = false;
    for (let i = 0; i < spots.length; i++) for (let j = i + 1; j < spots.length; j++) {
      const a = spots[i], b = spots[j];
      let dx = b.x - a.x, dy = (b.y - a.y) * MAP_Y_SCALE;
      let dist = Math.hypot(dx, dy);
      if (dist >= gap) continue;
      if (dist < 1e-6) {
        // Azonos pont: a sorszámból képzett, determinisztikus irány (aranyszög).
        const angle = (j * 2.399963) + i;
        dx = Math.cos(angle); dy = Math.sin(angle); dist = 1;
      }
      const push = (gap - Math.min(dist, gap)) / 2 + 0.01;
      // Review #701: egy egyenesre eső pontok (azonos x vagy y) csak az egyenes mentén tolódnának, és kevés helynél egymásra
      // csúsznának — a tolás iránya párosként váltakozó, kis szöggel elfordul, így a pontok két dimenzióban szétterülnek.
      const turn = ((i + j) % 2 === 0 ? 1 : -1) * 0.5;
      const ux = (dx * Math.cos(turn) - dy * Math.sin(turn)) / dist, uy = (dx * Math.sin(turn) + dy * Math.cos(turn)) / dist;
      a.x = clamp(a.x - ux * push, ...MAP_X); a.y = clamp(a.y - (uy * push) / MAP_Y_SCALE, ...MAP_Y);
      b.x = clamp(b.x + ux * push, ...MAP_X); b.y = clamp(b.y + (uy * push) / MAP_Y_SCALE, ...MAP_Y);
      moved = true;
    }
    if (!moved) break;
  }
  return spots.map((s) => ({ label: s.label, x: Math.round(s.x * 100) / 100, y: Math.round(s.y * 100) / 100 }));
}

/* ------------------------------------------------------------------ szóépítés (L2) */

export const WORD_MAX_PARTS = 6;

/** Összeolvasott szót a program NEM képez (magyar illeszkedés: „kéz + -vel = kézzel”); eredmény csak a megadott `result`-ból. */
export function wordBuilderView(params: Params): { parts: string[]; result: string } {
  const parts = (Array.isArray(params.parts) ? params.parts : []).map(str).filter(Boolean).slice(0, WORD_MAX_PARTS);
  const result = str(params.result).slice(0, 40);
  return { parts, result: parts.length ? result : "" };
}

/* ------------------------------------------------------------------ mondatrészek */

export const SENTENCE_MAX_PARTS = 8;
export const VARIETY_TONES = ["a", "b", "c"] as const;
export type VarietyTone = (typeof VARIETY_TONES)[number];

/** `"[szerep] szöveg"` vagy `{ text, role }`; azonos szerep = azonos tónus (első előfordulás sorrendjében), szerep nélkül sorban. */
export function sentencePartsView(params: Params): Array<{ role: string; text: string; tone: VarietyTone }> {
  const raw = Array.isArray(params.parts) ? params.parts : [];
  const parts = raw.map((p) => {
    if (p && typeof p === "object" && !Array.isArray(p)) return { role: str((p as Params).role).slice(0, 24), text: str((p as Params).text) };
    const s = str(p);
    const m = /^\[([^\]]{1,24})\]\s*(.*)$/u.exec(s);
    if (!m) return { role: "", text: s };
    return m[2].trim() ? { role: m[1].trim(), text: m[2].trim() } : { role: "", text: m[1].trim() };
  }).filter((p) => p.text).slice(0, SENTENCE_MAX_PARTS);
  const roleTone = new Map<string, VarietyTone>();
  return parts.map((p, i) => {
    if (p.role && !roleTone.has(p.role)) roleTone.set(p.role, VARIETY_TONES[roleTone.size % VARIETY_TONES.length]);
    return { ...p, tone: p.role ? roleTone.get(p.role)! : VARIETY_TONES[i % VARIETY_TONES.length] };
  });
}

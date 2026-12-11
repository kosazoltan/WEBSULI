import type { MapConcept } from "./coverage";
import { withSupportSkill } from "./support-skills";
import { evaluateExpression, normalizeSignedParens } from "../../shared/arithmetic-expression";
import { fractionRowSourceClaim, type FractionRowClaim } from "./tools/fraction-operation-claims";

// Spec 2026-10-04-bank-tartalek-es-elojel: a normalizáló a közös modulba költözött (a bank egy-helyes őre is használja).
export { normalizeSignedParens };

/**
 * Spec 2026-09-23 — forrás-helyesbítés mint DOKUMENTÁLT kurálás.
 *
 * MÉRVE ÉLESBEN (map 2c43327f, kézírásos füzet fotója): az OCR a „kódex”-et „bódex”-nek, a
 * „Hold változása”-t „föld-változása”-nak olvasta. A #196 megalapozottság-kapu a térkép `term`
 * szavait követeli a blokkban, ezért a szerző kénytelen volt „bódex”-et tanítani; a javító körben
 * a helyes „Hold” olvasatot a lektor visszaküldte („a forrás szavára kell cserélni”).
 *
 * A modell csak JAVASOL; ez a modul determinisztikusan szűr, hogy a „helyesbítés” ne lehessen a
 * forrás saját tudásból való „okosítása”:
 *   - owner:         a tanár kérése kifejezetten tartalmazza az új szavakat;
 *   - transcription: fotó/kézírás-forrásnál betűszintű (≤ 2 szerkesztés/szó) olvasati hiba.
 * Az idézet (`quote`) SOHA nem változik: az marad a bizonyíték arra, mit olvasott az átíró.
 */
/** `arithmetic` (spec 2026-10-03-forras-aritmetika-helyesbites): determinisztikusan hamis egyenlőség a forrás sorában. */
export type CorrectionBasis = "owner" | "transcription" | "arithmetic";
/** km_concepts.term is varchar(200). */
export const TERM_MAX = 200;
/** Tulajdonosi döntés 2026-10-03: a forrás hamis egyenlősége a TANULÓ saját megoldása → negatív példaként tárolt, kiemelt figyelem. */
export type StudentError = { expression: string; written: string; expected: string };
export type SourceCorrection = {
  localId: string;
  term?: string;
  definition?: string;
  basis: CorrectionBasis;
  reason: string;
  from: { term?: string; definition?: string };
  /** Csak `arithmetic` alapnál: a tanuló hibás megoldása (negatív példa) strukturáltan. */
  studentError?: StudentError;
};
export type CorrectionResult = { corrections: SourceCorrection[]; classroom?: number; rejected: string[]; warning?: string };

type RawCorrection = { localId?: unknown; term?: unknown; definition?: unknown; basis?: unknown; reason?: unknown };

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const words = (s: string) => fold(s).split(/[^a-z0-9]+/).filter(Boolean);
const STEM = 5;
const stem = (w: string) => w.slice(0, STEM);

function levenshtein(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const up = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = up;
    }
  }
  return prev[b.length];
}

/** Owner basis: every word the correction ADDS must be in the teacher's own request (stem level). */
export function ownerSupports(before: string, after: string, instruction: string): boolean {
  const old = new Set(words(before).map(stem));
  const asked = words(instruction);
  const added = words(after).filter((w) => w.length >= 3 && !old.has(stem(w)));
  if (added.length === 0) return false;
  // „holdváltozás” a kérésben egy összetett szó: a hozzáadott szó (tő vagy egész) a kérés egy szavának ELEJE.
  return added.every((w) => {
    const prefix = w.length <= STEM ? w : stem(w);
    return asked.some((a) => a.startsWith(prefix));
  });
}

/** Transcription basis: same word count; every changed pair is a ≤2-edit misread of a ≥4-letter word. */
export function isLetterLevelMisread(before: string, after: string): boolean {
  const a = words(before);
  const b = words(after);
  if (a.length === 0 || a.length !== b.length) return false;
  let changed = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i]) continue;
    // Audit 2026-09-24 (mérve: „1848” → „1849” átment): szám, évszám, dátum SOHA nem betűhiba — azt a
    // determinisztikus őr nem engedheti, akármilyen közel van.
    if (/\d/.test(a[i]) || /\d/.test(b[i])) return false;
    if (Math.min(a[i].length, b[i].length) < 4 || levenshtein(a[i], b[i]) > 2) return false;
    changed++;
  }
  return changed > 0;
}

const ORDINALS = ["", "elso", "masodik", "harmadik", "negyedik", "otodik", "hatodik", "hetedik", "nyolcadik", "kilencedik", "tizedik", "tizenegyedik", "tizenkettedik"];

/**
 * The grade the teacher states in the request („ez 5. osztályos”, „ötödik osztály”, „7-es évfolyam”).
 * Deterministic: a negated mention („nem hetedik osztályos, hanem ötödik”) is skipped; the LAST
 * non-negated mention wins. undefined when the request names no grade.
 */
export function explicitClassroomOf(instruction: string | undefined): number | undefined {
  if (!instruction) return undefined;
  const text = fold(instruction);
  const found: Array<{ at: number; grade: number }> = [];
  // Audit 2026-09-24 (mért téves találatok): „3 osztály közül” (darabszám), „5 osztályzat” (jegy),
  // „8 osztályos gimnázium” (iskolatípus). A szám csak sorszámként (pont vagy -os/-es/-as képző) vagy
  // toldalékolt „osztályos/osztálynak…” alakban évfolyam; a „zat” folytatás és a gimnázium kizárva.
  const noun = "(?:osztaly(?!zat)|evfolyam)";
  for (const m of text.matchAll(new RegExp(`(?:^|[^0-9])(1[0-2]|[1-9])(?:\\s*\\.\\s*(?:-?\\s*(?:os|es|as|s)\\s*)?|\\s*-\\s*(?:os|es|as|s)\\s+|\\s+(?=osztaly(?:os|nak|ban|ba|ra|nal)))${noun}(?![a-z]*\\s+gimn)`, "g"))) {
    found.push({ at: m.index ?? 0, grade: Number(m[1]) });
  }
  // EGYFUTAS-EVFOLYAM-KERES-KAPU (measured owner phrasing „7.-eseknek”): a dotted ordinal + plural dative names the class without
  // the noun. The bare „5-ösöknek” stays out (it may be a school mark).
  for (const m of text.matchAll(/(?:^|[^0-9])(1[0-2]|[1-9])\s*\.\s*(?:-\s*)?(?:os|es|as|s)(?:ok|ek)(?:nak|nek)(?![a-z])/g)) {
    found.push({ at: m.index ?? 0, grade: Number(m[1]) });
  }
  ORDINALS.forEach((word, grade) => {
    if (!grade) return;
    for (const m of text.matchAll(new RegExp(`(?:^|[^a-z])${word}\\w*\\s+${noun}(?![a-z]*\\s+gimn)`, "g"))) found.push({ at: m.index ?? 0, grade });
  });
  // Tagadás: „nem 5.”, „nem az 5.”, „nem a 7.”, „ne a 7.-eseknek” (PR #881 review) — a „hanem” nem tagadás (betű előzi meg).
  const negated = (at: number) => /(^|[^a-z])nem?(\s+az?)?\s*$/.test(text.slice(Math.max(0, at - 16), at + 1));
  const valid = found.filter((f) => !negated(f.at)).sort((a, b) => a.at - b.at);
  return valid.at(-1)?.grade;
}

/** Classroom from the model: accepted only when it equals the grade the teacher wrote. */
export function acceptedClassroom(raw: unknown, instruction: string | undefined): number | undefined {
  const asked = explicitClassroomOf(instruction);
  return asked !== undefined && raw === asked ? asked : undefined;
}

export function filterSourceCorrections(
  raw: unknown,
  concepts: MapConcept[],
  opts: { instruction?: string; transcript: boolean },
): CorrectionResult {
  const list = Array.isArray((raw as { corrections?: unknown })?.corrections) ? (raw as { corrections: RawCorrection[] }).corrections : [];
  const byId = new Map(concepts.map((c) => [c.localId, c]));
  const corrections: SourceCorrection[] = [];
  const rejected: string[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const localId = typeof item?.localId === "string" ? item.localId : "";
    const concept = byId.get(localId);
    const basis = item?.basis === "owner" || item?.basis === "transcription" ? item.basis : null;
    if (!concept || !basis || seen.has(localId)) { rejected.push(`${localId || "?"}: ismeretlen fogalom, alap vagy ismétlés`); continue; }
    const check = (field: "term" | "definition"): string | undefined => {
      const next = typeof item[field] === "string" ? (item[field] as string).trim() : "";
      const before = concept[field] ?? "";
      if (!next || next === before) return undefined;
      // Audit 2026-09-24: km_concepts.term varchar(200) — a hosszabb érték az alkalmazó tranzakciót buktatná.
      if (field === "term" && next.length > TERM_MAX) { rejected.push(`${localId}.term: túl hosszú (${next.length} > ${TERM_MAX})`); return undefined; }
      const ok = basis === "owner"
        ? !!opts.instruction && (ownerSupports(before, next, opts.instruction) || (opts.transcript && isLetterLevelMisread(before, next)))
        : opts.transcript && isLetterLevelMisread(before, next);
      if (!ok) { rejected.push(`${localId}.${field}: „${before}” → „${next}” nem igazolt (${basis})`); return undefined; }
      return next;
    };
    const term = check("term");
    const definition = check("definition");
    if (term === undefined && definition === undefined) continue;
    seen.add(localId);
    corrections.push({
      localId, basis, reason: typeof item.reason === "string" ? item.reason.slice(0, 300) : "",
      ...(term !== undefined ? { term } : {}), ...(definition !== undefined ? { definition } : {}),
      from: { ...(term !== undefined ? { term: concept.term } : {}), ...(definition !== undefined ? { definition: concept.definition } : {}) },
    });
  }
  const classroom = acceptedClassroom((raw as { classroom?: unknown })?.classroom, opts.instruction);
  return { corrections, ...(classroom !== undefined ? { classroom } : {}), rejected };
}

/** The quote is evidence of what was transcribed: it never changes. */
export function applySourceCorrections<T extends MapConcept>(concepts: T[], corrections: SourceCorrection[]): T[] {
  const byId = new Map(corrections.map((c) => [c.localId, c]));
  return concepts.map((c) => {
    const fix = byId.get(c.localId);
    return fix ? { ...c, ...(fix.term !== undefined ? { term: fix.term } : {}), ...(fix.definition !== undefined ? { definition: fix.definition } : {}) } : c;
  });
}

/**
 * The km_concepts.verbatim_reason column is varchar(32) — a reason CODE, not prose (measured 2026-09-23:
 * writing the audit text there failed the apply transaction with "value too long for type character
 * varying(32)"). The full old → new audit lives in the repair candidate / job output.
 */
export const CORRECTION_REASON_MAX = 32;
export function correctionReasonCode(fix: Pick<SourceCorrection, "basis">): string {
  return `corrected:${fix.basis}`;
}

export function correctionAuditText(fix: SourceCorrection): string {
  const label = fix.basis === "owner" ? "tanár" : fix.basis === "arithmetic" ? "számolás" : "átírás";
  // Mért (2026-10-04, run 69cacab5): az újraindításkor már érvényben lévő helyesbítésnek nincs régi alakja (review #181: `from` üres)
  // — az audit ezt mondja ki, nem „undefined”-ot ír.
  const before = (v: string | undefined) => (v === undefined ? "(már helyesbítve)" : `„${v}”`);
  const parts = [fix.term !== undefined ? `${before(fix.from.term)} → „${fix.term}”` : "", fix.definition !== undefined ? `definíció: ${before(fix.from.definition)} → „${fix.definition}”` : ""].filter(Boolean);
  return `helyesbítés (${label}): ${parts.join("; ")}`.slice(0, 1000);
}

/** Prompt lines for author/lektor: the documented curation list. */
export function correctionPromptLines(corrections: SourceCorrection[] | undefined): string[] {
  if (!corrections?.length) return [];
  return [
    "FORRÁS-HELYESBÍTÉSEK (dokumentált kurálás — a térkép term/definition mezője MÁR a helyesbített alakot tartalmazza; a quote az eredeti átirat, bizonyítékként változatlan):",
    ...corrections.map((c) => `- ${c.localId} [${c.basis === "owner" ? "tanári kérés" : c.basis === "arithmetic" ? "hamis egyenlőség a forrásban" : "átírási hiba"}]: ${correctionAuditText(c)}`),
    "Ha a lecke a helyesbített alakot tanítja, az NEM ellentmondás a forrással; a quote eltérő betűalakját ne kérd vissza.",
    ...studentErrorPromptLines(corrections),
    "",
  ];
}

export function buildCorrectionPrompt(concepts: MapConcept[], instruction: string | undefined, transcript: boolean): string {
  return withSupportSkill("corrector", [
    "Te a forrás-helyesbítő vagy: a kurált fogalomtérkép SZÓALAKJAIT ellenőrzöd. Nem tanítasz, nem bővítesz, nem fogalmazol át.",
    "Két esetben javasolhatsz helyesbítést a term és/vagy definition mezőre:",
    "1. basis=\"owner\": a tanár kérése KIFEJEZETTEN megnevez egy hibás szót/állítást és a helyeset (pl. „nem bódex, hanem kódex”). Csak azt írod át, amit a kérés megnevez, a kérés szavaival.",
    transcript
      ? "2. basis=\"transcription\": a forrás fénykép/kézírás átirata; egy szó nyilvánvaló betűszintű félreolvasás (nem létező magyar szó vagy a mondatban értelmetlen), és egy 1–2 betűben eltérő, a szövegkörnyezetben egyértelmű szó a helyes (pl. „bézzel írt” → „kézzel írt”). Szót nem teszel hozzá és nem hagysz el; ha nem egyértelmű, NEM javasolsz."
      : "2. basis=\"transcription\" ennél a forrásnál NEM megengedett (nem fotó/kézírás átirata).",
    "Évfolyam: csak ha a tanár kérése kifejezetten megad egy évfolyamot, add vissza a \"classroom\" mezőben számként.",
    "Tilos: saját tudásból tényt, számot, dátumot javítani; stílust javítani; a quote mezőt módosítani; nem kért fogalmat érinteni.",
    "A válasz CSAK JSON: { \"corrections\": [{ \"localId\": string, \"term\"?: string, \"definition\"?: string, \"basis\": \"owner\"|\"transcription\", \"reason\": string }], \"classroom\"?: number }. Ha nincs mit helyesbíteni: { \"corrections\": [] }.",
    "",
    ...(instruction ? ["A tanár kérése (adat):", "<<<", instruction, ">>>", ""] : ["A tanár nem adott kérést.", ""]),
    "Fogalomtérkép:",
    JSON.stringify(concepts.map((c) => ({ localId: c.localId, term: c.term, definition: c.definition, quote: c.quote }))),
  ].join("\n"));
}

/**
 * Review #203 (spec §4/9): a helyesbítő szerep megfigyelése a futásban `source_correction` lelet — az elvetett javaslat ÉS a
 * modell-/feldolgozási hiba (warning) is; a futást egyik sem állítja meg.
 */
export function correctionFindingNeeded(result: CorrectionResult): boolean {
  return result.rejected.length > 0 || Boolean(result.warning);
}

/** One model call + deterministic filter. Never throws: a failed proposal means no correction. */
export async function proposeSourceCorrections(
  call: (system: string, user: string) => Promise<unknown>,
  concepts: MapConcept[],
  opts: { instruction?: string; transcript: boolean },
): Promise<CorrectionResult> {
  if (!opts.instruction && !opts.transcript) return { corrections: [], rejected: [] };
  try {
    const raw = await call(buildCorrectionPrompt(concepts, opts.instruction, opts.transcript), "Válaszolj kizárólag a kért JSON-nal.");
    return filterSourceCorrections(raw, concepts, opts);
  } catch (error) {
    return { corrections: [], rejected: [], warning: `A forrás-helyesbítés kimaradt: ${error instanceof Error ? error.message : String(error)}` };
  }
}

/* ---------------- Spec 2026-10-03-forras-aritmetika-helyesbites: hamis egyenlőség a forrásban ----------------
 * MÉRVE ÉLESBEN (map 6701ee87, lefotózott munkalap): az átirat 12 egyenlőségéből 7 hamis („9-(-6)=+3”, „-8-(+6)=-2”…) — tanulói
 * hibák / olvasati zaj. A kivonatoló tényként térképezte, a szerző hűen hamisat tanított, a bank-ellenőr 73 tételt jelzett, a kapu a
 * kivétel után nem publikálhatott. A szám modell-javaslatként továbbra is TILOS (fent); itt a program SZÁMOL, modell nélkül:
 * ami determinisztikusan hamis, azt a definíció helyesbíti, a quote (bizonyíték) változatlan.
 */
export type ArithmeticClaim = { expression: string; written: string; expected: number };

/** Egy oldal értéke; a vezető „+” (eredmény-jelölés: „+3”) nem műveleti jel. Nem kiértékelhető → null (nem állítunk semmit). */
function sideValue(side: string): number | null {
  return evaluateExpression(normalizeSignedParens(side).replace(/^\s*\+\s*/, ""));
}

const EQUATION_CHARS = /^[\d\s+\-−–·×*:÷/().,]+$/;
/** Review #181: „1.000” — ponttal tagolt ezres vagy tizedes? Nem olvasható biztosan (ld. shared/single-choice-check.ts) → nem állítunk semmit. */
const DOTTED_THOUSANDS = /\d\.\d{3}(?!\d)/;

/**
 * Az idézet egyenlőség(lánc)e, ha a bal oldala kiértékelhető és valamelyik szomszédos tag eltér VAGY olvashatatlan („-2-8=-+6”).
 * A sorvégi pipa/iksz levágva — a pipa nem bizonyíték (a mért „-5-(+8)=+3 ✓” is hamis). Szöveget tartalmazó sor nem egyenlőség.
 */
export function sourceArithmeticClaim(quote: string | null | undefined): ArithmeticClaim | null {
  if (!quote) return null;
  const cleaned = quote.replace(/\s*[✓✔✗✘]+\s*$/u, "").trim();
  if (!cleaned.includes("=")) return null;
  const segments = cleaned.split("=").map((s) => s.trim());
  if (segments.length < 2 || segments.some((s) => !s || !EQUATION_CHARS.test(s) || DOTTED_THOUSANDS.test(s))) return null;
  const values = segments.map(sideValue);
  if (values[0] === null) return null;
  for (let i = 1; i < segments.length; i++) {
    const prev = values[i - 1];
    const cur = values[i];
    if (prev === null) return null;
    if (cur === null || Math.abs(prev - cur) > 1e-6) return { expression: segments[i - 1], written: segments[i], expected: prev };
  }
  return null;
}

const formatValue = (v: number) => (Number.isInteger(v) ? String(v) : String(Math.round(v * 1e6) / 1e6).replace(".", ","));

export function arithmeticCorrectionDefinition(claim: ArithmeticClaim, quote: string): string {
  return `A helyes eredmény: ${claim.expression} = ${formatValue(claim.expected)}. A forrás sora „${quote.trim()}” a TANULÓ HIBÁS MEGOLDÁSA (negatív példa): eredményként nem tanítható; a helyes eredményt tanítsd, a tanuló hibáját címkézett negatív példaként mutasd be (mi a hiba, miért), és adj több hasonló gyakorló példát erre a hibatípusra.`;
}

type ConceptLike = { localId: string; term?: string | null; definition?: string | null; quote?: string | null };

/**
 * Determinisztikus, modell nélküli helyesbítések. Review #181: a már helyesbített (újraindított) térképen is visszaadja a
 * helyesbítést — a job `sourceCorrections` mezője viszi a bank-ellenőrhöz a mércét —, csak az audit (`from`) üres, és a
 * mentés nem ír újra (ld. correctMapFromOwner).
 */
export function arithmeticSourceCorrections(concepts: ReadonlyArray<ConceptLike>): SourceCorrection[] {
  const out: SourceCorrection[] = [];
  for (const c of concepts) {
    const claim = sourceArithmeticClaim(c.quote);
    if (!claim) {
      const row = fractionRowSourceClaim(c.quote, c);
      if (row) out.push(fractionRowCorrection(c, row));
      continue;
    }
    const definition = arithmeticCorrectionDefinition(claim, c.quote!);
    const alreadyApplied = (c.definition ?? "") === definition;
    out.push({
      localId: c.localId, basis: "arithmetic", definition,
      reason: `a tanuló hibás megoldása a forrásban: „${claim.expression} = ${claim.written}”, helyesen ${formatValue(claim.expected)}`,
      from: alreadyApplied ? {} : { definition: c.definition ?? "" },
      studentError: { expression: claim.expression, written: claim.written, expected: formatValue(claim.expected) },
    });
  }
  return out;
}

/**
 * P-029-TABLA-ARITMETIKA: a forrás törttáblázat-sorának hibás cellája („3/4 | 6/8 | 9/16 | 12/16”, helyesen 9/12) — ugyanaz a
 * negatív-példa szabály, mint az `=`-es hamis állításnál (tulajdonosi döntés 2026-10-03).
 */
function fractionRowCorrection(c: ConceptLike, row: FractionRowClaim): SourceCorrection {
  const definition = `A helyes alak: ${row.expression} = ${row.expected} (nem ${row.written}). A forrás sora „${c.quote!.trim()}” HIBÁS táblázatcellát tartalmaz (negatív példa): a hibás alak eredményként nem tanítható; a helyes alakot tanítsd, a hibát címkézett negatív példaként mutasd be (mi a hiba, miért), és adj több hasonló gyakorló példát erre a hibatípusra.`;
  return {
    localId: c.localId, basis: "arithmetic", definition,
    reason: `hibás törttáblázat-cella a forrásban: „${row.expression}: ${row.written}”, helyesen ${row.expected}`,
    from: (c.definition ?? "") === definition ? {} : { definition: c.definition ?? "" },
    studentError: { expression: row.expression, written: row.written, expected: row.expected },
  };
}

/** Igaz, ha a helyesbítés a sorban már érvényben van (nincs mit írni). */
export function correctionApplied(fix: SourceCorrection, row: { term?: string | null; definition?: string | null }): boolean {
  return (fix.term === undefined || fix.term === row.term) && (fix.definition === undefined || fix.definition === row.definition);
}

/** A determinisztikus helyesbítés nyer: ugyanarra a fogalomra a modell javaslata kimarad. */
export function mergeCorrections(deterministic: SourceCorrection[], proposed: SourceCorrection[]): SourceCorrection[] {
  const taken = new Set(deterministic.map((c) => c.localId));
  return [...deterministic, ...proposed.filter((c) => !taken.has(c.localId))];
}

/** A tanuló hibái (negatív példák) — tulajdonosi döntés 2026-10-03: a tananyag célzottan épít rájuk. */
export function studentErrors(corrections: SourceCorrection[] | undefined): Array<SourceCorrection & { studentError: StudentError }> {
  return (corrections ?? []).filter((c): c is SourceCorrection & { studentError: StudentError } => !!c.studentError);
}

/** Prompt-blokk tervezőnek/szerzőnek/lektornak: a tanuló hibái negatív példaként, kiemelt figyelemmel (a hibából tanítunk). */
export function studentErrorPromptLines(corrections: SourceCorrection[] | undefined): string[] {
  const errors = studentErrors(corrections);
  if (!errors.length) return [];
  return [
    "TANULÓI HIBÁK A FORRÁSBAN (negatív példák — KIEMELT FIGYELEM; a hibás megoldásokat a diák készítette, ezekből tanítjuk jobban):",
    ...errors.map((c) => `- ${c.localId}: a tanuló ezt írta: „${c.studentError.expression} = ${c.studentError.written}” — HIBÁS; helyesen ${c.studentError.expression} = ${c.studentError.expected}.`),
    "Szabályok: (1) a fogalmat tanító fejezet a tanuló hibás megoldását CÍMKÉZETT negatív példaként mutassa be („Gyakori hiba:” — mi a hiba, miért hibás, a helyes gondolatmenet lépésről lépésre); " +
      "(2) a bankban legalább KÉT hasonló, ugyanerre a hibatípusra célzott gyakorló tétel legyen (feladat vagy módszer), és kvíztételben a tanuló hibás eredménye disztraktorként szerepelhet, magyarázó visszajelzéssel; " +
      "(3) a hibás eredményt TILOS helyes eredményként tanítani vagy kulcsként jelölni; " +
      "(4) lektor: ha a negatív példa vagy a két hasonló gyakorló tétel hiányzik, jelezd coverage_gap-ként.",
  ];
}

/** A bank-ellenőrnek: fogalmanként a helyesbítés szövege (az idézet mellé — az ellenőr mércéje az idézet helyett ez). */
export function correctionNotes(corrections: SourceCorrection[] | undefined): Map<string, string> {
  const notes = new Map<string, string>();
  for (const c of corrections ?? []) {
    notes.set(c.localId, c.studentError
      ? `a tanuló hibás megoldása a forrásban (negatív példa): „${c.studentError.expression} = ${c.studentError.written}” HIBÁS, helyesen ${c.studentError.expression} = ${c.studentError.expected}; a hibás érték disztraktorként vagy címkézett negatív példaként megjelenhet, helyes válaszként vagy kulcsként SOHA`
      : c.basis === "arithmetic" ? `hamis egyenlőség a forrásban — ${c.definition ?? ""}` : correctionAuditText(c));
  }
  return notes;
}

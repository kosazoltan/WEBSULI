import { visualItems, codeClipDraftSchema, codeClipMaxMs, codeClipProblems, codeClipSayLengthProblems, codeClipSchema, CODE_CLIP_LIMITS, CODE_CLIP_ROLES, type CodeClip, type CodeClipDraft, type CodeClipRole, type CodeClipStep } from "../shared/clip-scene";
import { codeClipFamily, codeClipVariantFor, type ClipFamily } from "../shared/clip-variants";
import { clipVoiceFor } from "../shared/clip-style";
import { OPENROUTER_TTS_USD_PER_MCHAR } from "./lesson-clips-tts";
import { spokenHu } from "../shared/hu-numbers";
import { clipForeignLang, markLangSpans, parseLangMarks, type ClipForeignLang } from "../shared/clip-lang";
import { LANG_GATE, unitsLangGate } from "../shared/clip-lang-gate";
import { nativeSegmentSpeech } from "./lesson-clips-lang";
import type { DesignThemeId } from "../shared/lesson-design";
import { logger } from "./lib/logger";
import { mediaId } from "./lesson-clip-media";
import { ClipAbortError, CLIP_NARRATION_TEMPO, CLIP_SPEECH_ATTEMPTS, clipLogDetail, speakChecked, unifyVoice, type ClipDeps, type ClipInput, type PutMedia } from "./lesson-clips";
import { astraCostUsd } from "../shared/astra-price";
import { recordChapterVoice } from "./lesson-clips-voice";

/**
 * KISFILM-KODBOL K3 (docs/specs/2026-11-30-kisfilm-kodbol.md): a kódos kisfilm szerveres gyártása. A szövegmodell
 * (Opus, tartalék Astra) tanító forgatókönyvet ír a jelenet-DSL-ben (JSON, NEM kód), a validátor (`codeClipProblems`) ellenőrzi, bukásnál
 * javító kör; lépésenként ElevenLabs-hang (egy kisfilm = egy hang), a lépés hossza a hangé, a szóidők (ha a szolgáltató
 * ad) a hang átiratából. Tárolás: JSON + hang — kép és MP4 nincs.
 */
export type ClipGenMode = "video" | "code" | "hybrid";
/**
 * Tulajdonosi döntés 2026-12-29: minden új kisfilm kódból készül; a mozgóképes (Seedance) gyártás áll. Mérve: 6 mp mozgókép 0,21 USD, és
 * 12 helyett 8 szeletet mutatott; a kódos film szövege 0,03–0,09 USD. A mozgókép csak külön kapcsolóval (`LESSON_CLIP_VIDEO=on`) indulhat —
 * akkor a `LESSON_CLIP_MODE` dönt: video (alap) | code | hybrid (ábrás tárgyak kódból, a többi videóval).
 */
export function clipGenerationMode(env: Record<string, string | undefined> = process.env): ClipGenMode {
  if (env.LESSON_CLIP_VIDEO?.trim().toLowerCase() !== "on") return "code";
  const v = (env.LESSON_CLIP_MODE ?? "").trim().toLowerCase();
  return v === "code" || v === "hybrid" ? v : "video";
}

/** A pontos ábrát igénylő (számolós, szabályos, folyamatos) tárgyak — hibrid módban ezek kapnak kódos kisfilmet (költségelemzés javaslata). */
export const CODE_CLIP_SUBJECT = /matek|matematik|fizik|kémi|kemi|informatik|programoz|nyelvtan|helyesírás|helyesiras|biológi|biologi|földrajz|foldrajz|természet|termeszet|digitális|digitalis/i;
export function chapterUsesCode(mode: ClipGenMode, subject: string): boolean {
  if (mode === "code") return true;
  if (mode === "hybrid") return CODE_CLIP_SUBJECT.test(subject);
  return false;
}

/** A kódos gyártás változata: a régebbi változattal elhasznált próbálkozás nem számít (új esély az új utasítással). */
// 2: KISFILM-POTLAS-BUKASOK (narration fitted before the voice, length repair) — the chapters failed with v1 get a new chance.
export const CODE_CLIP_VERSION = 2;
export const CODE_DRAFT_ROUNDS = 3;
// OpenRouter, 2026-12-16: Astra 8/40, Opus 4/20 USD/M token. Hiányzó díj esetén a drágábbik
// gyorsítótár-írási ára (10), legalább 16k bemenet és a teljes 8k kimeneti keret. Hosszabb
// javításnál minden UTF-8 bájtra egy tokennel, az üzenetkeretre további 256-tal számolunk.
export function codeChatReserveUsd(system = "", user = ""): number {
  const input = Math.max(16_000, Buffer.byteLength(system) + Buffer.byteLength(user) + 256);
  return astraCostUsd(input, 0, 8_000, input);
}

/**
 * Egységárak (USD, felső becslés): forgatókönyv-hívás (csak ha nincs usage.cost), hang (hívásonként; a karakterdíj ezen felül), hangkapu
 * (scribe-v3 ~5 mp), szóidő (scribe-v3 ~5 mp).
 */
export const CODE_CLIP_UNIT_USD = { chat: codeChatReserveUsd(), speech: 0.002, hear: 0.0005, timing: 0.0005 } as const;
type CodeClipDeps = ClipDeps & { revoiceBudgetUsd?: number; chatBudgetUsd?: number; canRepeatVoice?: (spentCredits: number) => boolean };
/** `ttsUsd` / `ttsCredits`: the metered fee of per-character providers (ElevenLabs), summed over every voice call (KISFILM-ELEVENLABS-KOLTSEG). */
export type CodeChapterStats = { chats: number; chatUsd?: number; speeches: number; hears: number; timings: number; audio: number; audioRetries: number; audioImperfect: number; bytes: number; ms: number; tempo?: number; ttsUsd?: number; ttsCredits?: number;
  /** F24: a vegyes videófilm képeinek és mozgóképeinek mért díja. */
  mediaUsd?: number };
/** A hang célhossza és a legnagyobb gyorsítás (fölötte a kisfilm sikertelen, a javító kör rövidebb szöveget kér). */
export const CODE_CLIP_TARGET_MS = 73_000;
export const CODE_CLIP_MAX_TEMPO = 1.18;
/** KISFILM-ELEVENLABS-KOLTSEG: the metered voice fee (`ttsUsd`) comes on top of the flat per-call estimate (kept as an upper bound). */
export function codeClipCostUsd(s: Pick<CodeChapterStats, "chats" | "chatUsd" | "speeches" | "hears" | "timings" | "ttsUsd" | "mediaUsd">): number {
  const u = CODE_CLIP_UNIT_USD;
  return Math.round(((s.chatUsd ?? s.chats * u.chat) + s.speeches * u.speech + s.hears * u.hear + s.timings * u.timing + (s.ttsUsd ?? 0) + (s.mediaUsd ?? 0)) * 10000) / 10000;
}

const VISUALS = `- {"kind":"title","text":"<≤70>","kicker":"<≤40, elhagyható: a kérdés röviden>"} — CSAK a hook lépésben (ott kötelező).
- {"kind":"statement","text":"<≤120>","highlight":"<≤40, a szövegből kiemelt kulcsszó, elhagyható>"} — szabály, meghatározás.
- {"kind":"formula","parts":[{"t":"<≤28>","note":"<≤44, elhagyható>"}]} — képlet / átalakítás 1–4 darabban (pl. "3/4" → "· 3" → "9/12").
- {"kind":"equation","lines":["<≤40>", ...],"result":"<≤28, elhagyható>"} — kidolgozott számolás soronként (1–5 sor).
- {"kind":"steps","items":["<≤70>", ...]} — 2–4 lépés / felsorolás.
- {"kind":"compare","left":"<≤44>","right":"<≤44>","verdict":"<≤70, elhagyható>"} — két fogalom / eset szembeállítása.
- {"kind":"mistake","wrong":"<≤60>","right":"<≤60>","why":"<≤80, elhagyható>"} — CSAK a mistake lépésben (ott kötelező).
- {"kind":"bars","items":[{"label":"<≤20>","value":<szám>}],"unit":"<≤12, elhagyható>"} — 2–6 oszlop, a fejezet számaiból.
- {"kind":"fraction","num":<0–24>,"den":<1–24>,"label":"<≤40, elhagyható>"} — tört területmodellel (számláló ≤ nevező).
- {"kind":"numberLine","from":<szám>,"to":<szám>,"marks":[{"value":<szám>,"label":"<≤16, elhagyható>"}]} — 1–6 jel a tartományon belül.
- {"kind":"groups","groups":[{"count":<1–12>,"label":"<≤20>"}]} — megszámolható tárgycsoportok (1–4).
- {"kind":"timeline","events":[{"when":"<≤16>","label":"<≤30>"}]} — 2–5 esemény időrendben.
- {"kind":"cycle","items":["<≤24>", ...]} — 3–5 elemű körfolyamat.
- {"kind":"recap","bullets":["<≤60>", ...]} — CSAK a recap lépésben (ott kötelező), 2–4 pont.`;

const FAMILY_VOICE: Record<ClipFamily, string> = {
  play: "1–4. osztály: rövid, egyszerű, vidám mondatok, tegező megszólítás, egy gondolat mondatonként; szakszó csak azonnali, hétköznapi magyarázattal.",
  studio: "5–8. osztály: érett, nyugodt, tárgyszerű, tegező; nem gyerekes, nincs mesei keret, nincs felkiáltó lelkesedés.",
  cinema: "9–12. osztály: felnőttes, dokumentumfilmes, pontos szakszavak; állítás → indoklás → következmény.",
};

export function codeClipSystemPrompt(family: ClipFamily, lang: ClipForeignLang | null = null, source = ""): string {
  const expansion = /tört/iu.test(source) && /bővít/iu.test(source) ? `\n- Ha a fejezet törtek bővítését tanítja és a forrás adatai megengedik, mutasd meg ugyanazt az egészet bővítés előtt (terms, fraction) és után (why, fraction). A kijelölt terület határa maradjon a helyén, minden részt ugyanannyi egyenlő részre ossz. A rule formula ábráján a számlálót és a nevezőt ugyanazzal a pozitív egész számmal szorozd. A proof equation két sorában vezesd le a szorzásokat, a result mezőben írd fel az eredeti és a bővített tört egyenlőségét. Az example numberLine ábráján egy közös pont jelölje a két törtet. A csak nevezőt szorzó hibás egyenlőség kizárólag a mistake.wrong mezőbe kerülhet.` : "";
  return `${codeClipBasePrompt(family)}${expansion}${lang ? codeClipLangBlock(lang) : ""}`;
}

/**
 * KISFILM-NYELVI-NATIV-HANG: the extra block of a foreign-language lesson ONLY (every other prompt stays byte-identical): the foreign
 * phrases are marked in `say` so a native voice reads them; the server strips the marks into `langSpans`.
 */
export function codeClipLangBlock(lang: ClipForeignLang): string {
  const t = (s: string) => `[${lang.code}]${s}[/${lang.code}]`;
  return `\n\nIDEGEN NYELVI LECKE (${lang.nameHu}): a mesélő magyarul magyaráz, de minden ${lang.nameHu} szót, kifejezést és mondatot a "say"-ben
PONTOSAN így jelölj: ${t("…")} (pl. "Az alma: ${t(lang.sample)}.", "Így köszönünk reggel: ${t(lang.greeting)}"). A jelölt részt anyanyelvi
(${lang.locale}) hang olvassa fel, lassan, tagoltan — ezért a címkén belül CSAK ${lang.nameHu} szöveg álljon, hibátlan ${lang.nameHu} helyesírással és
nyelvtannal, magyar szó nélkül; a címkén kívül ne maradjon jelöletlen ${lang.nameHu} szó vagy mondat. A címke nem kerül a feliratra és az ábrára
(az ábrán címke nélkül írd), a karakterkeretbe nem számít bele.`;
}

function codeClipBasePrompt(family: ClipFamily): string {
  return `Egy magyar iskolai tanulóoldal EGY leckefejezetéhez írsz rövid, TANÍTÓ magyarázó kisfilmet. A kisfilmet a saját programunk
rajzolja: minden lépésben egy mesélő elmond egy-két mondatot, közben egy pontos ábra épül fel, a kimondott szavakhoz időzítve.
Válaszod KIZÁRÓLAG egyetlen JSON-objektum, előtte és utána semmi (nincs kód, nincs markdown):
{"title":"<rövid magyar cím>","steps":[{"role":"<szerep>","say":"<magyar>","visual":{...}}]}

A tanító ív — ${CODE_CLIP_LIMITS.steps[0]}–${CODE_CLIP_LIMITS.steps[1]} lépés, PONTOSAN ebben a sorrendben (egy szerep ismétlődhet, pl. két példa):
- "hook": kérdés vagy meglepő helyzet a fejezetből, amelyre a kisfilm felel (ábra: title, a kickerben a kérdés röviden).
- "terms": a kulcsfogalmak egyszerű, pontos meghatározása.
- "rule": a szabály / a kulcstudás egy mondatban.
- "why": MIÉRT van így — ok-okozat, szemléletes magyarázat.
- "proof" (elhagyható): bizonyítás vagy második szemléltetés.
- "example": kidolgozott példa a fejezet SAJÁT adataival, lépésről lépésre.
- "simplify" (elhagyható): egyszerűsítés, legegyszerűbb alak, rövidebb út.
- "mistake": a leggyakoribb hiba és a helyes változat (ábra: mistake).
- "recap": egy-két mondatos összefoglaló (ábra: recap).

Ábrák ("visual") — pontosan az alábbiak egyike lépésenként; minden szám, jel, képlet AZ ÁBRÁN jelenik meg:
${VISUALS}

Szabályok:
- "say": a mesélő magyar szövege, lépésenként legfeljebb ${CODE_CLIP_LIMITS.say[family]} karakter, összesen legfeljebb ${CODE_CLIP_LIMITS.total[family]}
  (a kisfilm legfeljebb 75 másodperc). A számot a "say"-ben is MINDIG számjeggyel írd ("180", "3845 forint", "12/5") — a program olvassa ki
  helyesen; a sorszám szavakkal ("második"); jelet (=, <, >, +)
  NE írj a "say"-be — mondd ki szavakkal ("egyenlő", "kisebb, mint", "meg"). Zárójel, emoji, markdown, HTML, webcím nincs.
- Az ábra elemeinek szövege hangozzon el a "say"-ben is (az ábra a kimondott szóra jelenik meg).
- CSAK a kapott fejezetszöveg állításait, fogalmait és számadatait használd — új tény, új példa, új szám nem lehet (az ábrán sem).
- Senki nem mutatkozik be, és a mesélő sem mutat be senkit; nincsenek szereplők — rögtön a tartalommal kezdj.
- Hangnem: ${FAMILY_VOICE[family]}`;
}

/** Az első `{…}` blokk JSON-ként; hibás válasz: null. */
export function parseJsonObject(text: string): unknown {
  const start = text.indexOf("{"), end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(text.slice(start, end + 1)); } catch { return null; }
}

/**
 * KISFILM-NYELVI-NATIV-HANG: in place, every `say` of the raw answer loses its marks ([en]…[/en]) into `langSpans` (strict parser).
 * A broken mark is a named repair-round problem. A step without marks keeps its stored `langSpans` (re-voice of a stored script).
 */
export function unmarkSays(raw: unknown, lang: ClipForeignLang): string[] {
  const steps = (raw as { steps?: unknown } | null)?.steps;
  if (!Array.isArray(steps)) return [];
  const problems: string[] = [];
  steps.forEach((step: unknown, i) => {
    const s = step as { say?: unknown; langSpans?: unknown } | null;
    if (!s || typeof s.say !== "string") return;
    const parsed = parseLangMarks(s.say, lang.code);
    if ("error" in parsed) { problems.push(`A(z) ${i + 1}. lépés "say" szövegében ${parsed.error} — minden ${lang.nameHu} részt pontosan így jelölj: [${lang.code}]…[/${lang.code}].`); return; }
    s.say = parsed.say;
    if (parsed.spans.length) s.langSpans = parsed.spans;
  });
  return problems;
}

export function checkCodeDraftAnswer(answer: string, family: ClipFamily, input: Pick<ClipInput, "source" | "heading">, lang: ClipForeignLang | null = null): { draft: CodeClipDraft } | { problems: string[] } {
  const checked = checkDraft(answer, family, input, lang);
  return checked.problems.length ? { problems: checked.problems } : { draft: checked.draft! };
}

/** The checked answer; `draft` (role-sorted) is set whenever the schema passed — also when the structure gates still fail. */
function checkDraft(answer: string, family: ClipFamily, input: Pick<ClipInput, "source" | "heading">, lang: ClipForeignLang | null = null): { draft?: CodeClipDraft; problems: string[] } {
  const raw = parseJsonObject(answer);
  if (lang) { const markProblems = unmarkSays(raw, lang); if (markProblems.length) return { problems: markProblems }; }
  const parsed = codeClipDraftSchema.safeParse(raw);
  if (!parsed.success) {
    // KISFILM-POTLAS-BUKASOK (measured: 11/72 backfill failures): a schema failure (e.g. a visual text over its cap) skipped the
    // structure gates, so the say-length problems surfaced only in the last round, if at all — now they are named in the same round.
    return { problems: [...parsed.error.issues.slice(0, 8).map((i) => `${i.path.join(".") || "válasz"}: ${i.message}`), ...codeClipSayLengthProblems(rawSays(raw), family)] };
  }
  // K5 (mért: a pótlás bukásainak egy része csak szerep-sorrend): a lépéseket a tanító sorrend szerint stabilan rendezzük — a
  // nyitány első, az összefoglaló utolsó marad, az azonos szerepű lépések sorrendje nem változik; nem kell fizetős javító kör.
  const rank = (r: CodeClipRole) => CODE_CLIP_ROLES.indexOf(r);
  const sorted = { ...parsed.data, steps: [...parsed.data.steps].sort((a, b) => rank(a.role) - rank(b.role)) };
  if (!codeClipProblems(sorted, family, input.source, input.heading).length) return { draft: sorted, problems: [] };
  // Hibánál az EREDETI sorrend diagnosztikája megy vissza (review #727): a javítóprompt az eredeti JSON-t és hosszlistáját küldi,
  // a lépésszámoknak arra kell mutatniuk.
  return { draft: sorted, problems: codeClipProblems(parsed.data, family, input.source, input.heading) };
}

/** The `say` texts of a (possibly schema-invalid) answer, in order; non-string entries count as empty. */
function rawSays(raw: unknown): Array<{ say: string }> {
  const steps = (raw as { steps?: unknown } | null)?.steps;
  return Array.isArray(steps) ? steps.map((s) => ({ say: typeof (s as { say?: unknown } | null)?.say === "string" ? (s as { say: string }).say : "" })) : [];
}

function lengthHint(answer: string, family: ClipFamily): string {
  const lengths = rawSays(parseJsonObject(answer)).map((s) => s.say.length);
  if (!lengths.length) return "";
  const total = lengths.reduce((a, b) => a + b, 0), max = CODE_CLIP_LIMITS.total[family];
  return `\nA "say" hossza most: ${lengths.map((n, i) => `${i + 1}.: ${n}`).join(", ")}; összesen ${total}${total > max ? ` — rövidíts legalább ${total - max + 30} karakterrel` : ""}. A szerepek sorrendje: ${CODE_CLIP_ROLES.join(" → ")}.`;
}

/** Csak teljes a/b = c/d (= …) lánc. A szöveges vagy műveletes részkifejezés nem önálló állítás. */
function invalidFractionChain(text: string): boolean {
  const terms = text.replace(/−/g, "-").split("=");
  if (terms.length < 2) return false;
  const fractions = terms.map(term => /^\s*([+-]?\d+)\s*[/⁄]\s*([+-]?\d+)\s*$/.exec(term));
  const first = fractions[0];
  if (!first || fractions.some(f => !f)) return false;
  const num = BigInt(first[1]), den = BigInt(first[2]);
  return fractions.some(f => f && (BigInt(f[2]) === 0n || num * BigInt(f[2]) !== den * BigInt(f[1])));
}

/** Csak új forgatókönyvhöz. Az eltárolt jelenetek újrahangosítását nem érinti. */
export function teachingVisualProblems(draft: CodeClipDraft, source: string): string[] {
  const core = draft.steps.filter(s => !["hook", "mistake", "recap"].includes(s.role));
  const kinds = core.map(s => s.visual.kind);
  const errors: string[] = [];
  for (const { visual } of draft.steps) {
    if (visual.kind !== "equation" && visual.kind !== "formula" && visual.kind !== "numberLine" && visual.kind !== "mistake") continue;
    const fields = visual.kind === "mistake" ? [visual.right] : visualItems(visual);
    for (const field of fields) {
      if (invalidFractionChain(field)) errors.push("Hibás törtegyenlőség: " + field + ". Minden nevező legyen nullától különböző, minden tört értéke egyezzen.");
    }
  }
  if (new Set(kinds).size < 3) errors.push("Legalább három ábratípus kell a magyarázatban és a példában együtt.");
  if (kinds.some((k, i) => k === kinds[i - 1] && k === kinds[i - 2])) errors.push("Három azonos ábratípus követi egymást.");
  const keys = core.map(({ visual }) => JSON.stringify(visual, (key, value) =>
    key === "highlight" ? undefined : typeof value === "string" ? value.trim().replace(/\s+/g, " ").toLowerCase() : value));
  if (new Set(keys).size < keys.length) errors.push("Ismétlődő ábra helyett mutasd meg a következő lépést.");
  if (!core.some(({ role, visual: v }) => role === "example" &&
    (v.kind === "fraction" || v.kind === "numberLine" || (v.kind === "groups" && v.groups.some(g => g.count > 1)) ||
      (v.kind !== "statement" && v.kind !== "title" && new Set(visualItems(v)).size >= 2)))) {
    errors.push("Az example ábrája mutasson összefüggést vagy több lépést.");
  }
  const calculation = /\d\s*[+·⋅×*/:÷−-]\s*\d+(?:[.,]\d+)?\s*=/;
  if (calculation.test(source) && !core.some(({ visual: v }) =>
    (v.kind === "formula" || v.kind === "equation") && calculation.test(visualItems(v).join(" ")))) {
    errors.push("A fejezet számítását a számokkal és művelettel együtt mutasd meg equation vagy formula ábrán.");
  }
  return errors;
}

export async function writeCodeDraft(input: ClipInput, family: ClipFamily, deps: Pick<ClipDeps, "chat">, stored = false): Promise<{ draft: CodeClipDraft } | { problems: string[] }> {
  const lang = clipForeignLang(input.subject);
  const system = codeClipSystemPrompt(family, lang, stored ? "" : input.source.slice(0, 6000));
  const visuals = stored ? "" : `- "example": kidolgozott példa a fejezet SAJÁT adataival, legalább két külön elemet összekapcsoló ábrával.
A terms és a mistake között (a terms lépést is beleértve) legalább három ábratípus legyen. Ne ismételd az ábrát, egymás után legfeljebb két azonos típust használj. Az időrendet timeline, az eltérést compare, a folyamatot steps mutassa. A forrásban szereplő számszerű műveletet egyenlőségjellel vezesd le equation vagy formula ábrán.
`;
  const brief = `${visuals}Évfolyam: ${input.classroom || "felnőtt"}\nTantárgy: ${input.subject}\nA lecke címe: ${input.title}\nA fejezet címe: ${input.heading}\n\nA fejezet szövege:\n${input.source.slice(0, 6000)}`;
  let answer = await deps.chat(system, brief);
  const validate = (raw: string) => {
    const checked = checkDraft(raw, family, input, lang);
    if (!stored && checked.draft) checked.problems.push(...teachingVisualProblems(checked.draft, input.source));
    return checked;
  };
  let result = validate(answer);
  for (let round = 2; round <= CODE_DRAFT_ROUNDS && result.problems.length; round++) {
    logger.info(`[lesson-clips] kódos forgatókönyv javító kör (${round}.): ${result.problems.join(" | ").slice(0, 300)}`);
    answer = await deps.chat(system, `${brief}\n\nAz előző válaszod:\n${answer.slice(0, 6000)}\n\nEz nem felelt meg, javítsd ki, és add vissza a TELJES JSON-t:\n- ${result.problems.join("\n- ")}${lengthHint(answer, family)}`);
    result = validate(answer);
  }
  if (!result.problems.length) return { draft: result.draft! };
  // KISFILM-POTLAS-BUKASOK (measured: a "7. lépés 135 > 130" stayed 135 after being named): when ONLY say lengths are left, one
  // targeted round asks for exactly those texts within a per-step budget; the validator re-checks the merged script.
  const draft = result.draft;
  // A javítóprompt az eredeti lépésszámokat kapja, a rövidítő már a rendezett forgatókönyvet.
  const lengthErrors = draft ? codeClipSayLengthProblems(draft.steps, family) : [];
  if (draft && lengthErrors.length && (stored || !teachingVisualProblems(draft, input.source).length) &&
      codeClipProblems(draft, family, input.source, input.heading).every(p => lengthErrors.includes(p))) {
    const sayMax = CODE_CLIP_LIMITS.say[family], total = draft.steps.reduce((n, s) => n + s.say.length, 0);
    const ratio = Math.min(1, (CODE_CLIP_LIMITS.total[family] - 20) / total);
    const shorter = await shortenCodeSays(draft, draft.steps.map((s) => Math.min(sayMax, Math.floor(s.say.length * ratio))), family, input, deps);
    if (shorter) return { draft: shorter };
  }
  return { problems: result.problems };
}

/**
 * KISFILM-POTLAS-BUKASOK (measured on the 12-01 backfill, 3526 Nova calls): spoken length ≈ 1080 ms per step + 78 ms per character
 * of the SPOKEN text (`spokenHu`: the digits are read out — "3845" is 28 characters aloud). Error on 42 clean chapters: mean −1.3 s,
 * sd 2.6 s, max +5.8 s. The 900-character cap counts digits, so number-heavy chapters ran 90–108 s raw — past the ×1.18 tempo cap
 * (22/72 failures, every one AFTER the paid voice).
 */
export const CODE_STEP_OVERHEAD_MS = 1080;
export const CODE_SPOKEN_MS_PER_CHAR = 78;
export function estimateNarrationMs(steps: ReadonlyArray<{ say: string }>): number {
  // #754 review: digits `spokenHu` leaves as they are (e.g. a 7+ digit number) are read out by the voice — ~8 characters each.
  return steps.reduce((sum, s) => { const spoken = spokenHu(s.say); return sum + CODE_STEP_OVERHEAD_MS + CODE_SPOKEN_MS_PER_CHAR * (spoken.length + 7 * (spoken.match(/\d/g)?.length ?? 0)); }, 0);
}
/** Raw narration above this is shortened before the voice: ×1.18 → 71.2 s, so even the largest measured estimate error stays near 75 s. */
export const CODE_NARRATION_BUDGET_MS = 84_000;
/** The shortening aims a little lower (the model overshoots its character budget). */
export const CODE_NARRATION_SHORTEN_TO_MS = 78_000;

const SHORTEN_SYSTEM = `Egy magyar iskolai magyarázó kisfilm kész forgatókönyvének mesélő-szövegeit rövidíted. Válaszod KIZÁRÓLAG egyetlen
JSON-objektum: {"say":["…", …]} — előtte és utána semmi. A számot számjeggyel írd; jelet (=, <, >, +), zárójelet, emojit ne írj.`;

/**
 * One cheap text call: the SAME script with shorter `say` texts (per-step character budget). Accepted only if the merged script passes
 * the validator and every text got no longer; otherwise null (the caller keeps the original).
 */
export async function shortenCodeSays(draft: CodeClipDraft, limits: readonly number[], family: ClipFamily, input: Pick<ClipInput, "source" | "heading">, deps: Pick<ClipDeps, "chat">): Promise<CodeClipDraft | null> {
  // KISFILM-NYELVI-NATIV-HANG: a language script is shortened WITH its marks (and read back by the same strict parser).
  const code = draft.steps.flatMap((s) => s.langSpans ?? [])[0]?.lang;
  const list = draft.steps.map((s, i) => `${i + 1}. (legfeljebb ${Math.max(CODE_CLIP_LIMITS.sayMin, limits[i])} karakter): ${markLangSpans(s.say, s.langSpans)}`).join("\n");
  const ask = `A kész kisfilm mesélő-szövegei ("say") túl hosszúak. Írd át őket RÖVIDEBBRE, a megadott karakterkereten belül: ugyanaz a
tartalom, ugyanazok a számok számjeggyel (új tény, új szám nem lehet), az ábrán szereplő kulcsszavak maradjanak. A kimondott szám hosszabb,
mint a számjegye — ahol lehet, kevesebb számot mondj ki. Válaszod KIZÁRÓLAG: {"say":["…", …]} pontosan ${draft.steps.length} elemmel, ugyanebben a sorrendben.${code ? ` A [${code}]…[/${code}] jelölést tartsd meg.` : ""}
${list}`;
  // KISFILM-HOSSZ-UTOLAGOS-ROVIDITES (measured 12-12 on 14 clips): the rejections were an unparsable reply (0/N texts) or a
  // dropped language mark (nyelvkapu 0 → N). A second round gets the rejection reason as feedback.
  const check = (answer: string): { shorter: CodeClipDraft } | { why: string } => {
    // #754 review: a reply in the full-script format (`steps[].say`) is accepted too.
    const parsed = parseJsonObject(answer) as { say?: unknown; steps?: unknown } | null;
    const said = parsed?.say;
    const reply: unknown[] = Array.isArray(said) ? said : rawSays(parsed).map((s) => s.say);
    if (reply.length !== draft.steps.length || !reply.every((x) => typeof x === "string")) return { why: `formátum (${reply.length}/${draft.steps.length} szöveg; a válasz eleje: ${answer.slice(0, 120).replace(/\s+/g, " ")})` };
    const unmarked = (reply as string[]).map((r) => (code ? parseLangMarks(r, code) : { say: r.trim(), spans: [] }));
    const bad = unmarked.find((u) => "error" in u) as { error: string } | undefined;
    if (bad) return { why: `nyelvi jelölés: ${bad.error}` };
    const shorter = { ...draft, steps: draft.steps.map((s, i) => { const u = unmarked[i] as { say: string; spans: NonNullable<CodeClipStep["langSpans"]> }; const { langSpans: _old, ...rest } = s; return { ...rest, say: u.say, ...(u.spans.length ? { langSpans: u.spans } : {}) }; }) };
    if (shorter.steps.some((s, i) => s.say.length > draft.steps[i].say.length)) return { why: "egy szöveg hosszabb lett" };
    // nyelvkapu: the shortening may not bring in a new language-gate error (an unmarked foreign word, Hungarian inside a mark).
    if (code && gateCount(shorter, code) > gateCount(draft, code)) return { why: `nyelvkapu ${gateCount(draft, code)} → ${gateCount(shorter, code)}: ${codeDraftLangGate(shorter, code).flatMap((g, i) => g.map((x) => `${i + 1}. ${x}`)).slice(0, 4).join(" | ")}` };
    const schema = codeClipDraftSchema.safeParse(shorter);
    if (!schema.success) return { why: `séma: ${schema.error.issues.slice(0, 3).map((x) => `${x.path.join(".")}: ${x.message}`).join(" | ")}` };
    const problems = codeClipProblems(shorter, family, input.source, input.heading);
    if (problems.length) return { why: `ellenőrző: ${problems.slice(0, 3).join(" | ")}` };
    return { shorter };
  };
  let feedback = "";
  for (let round = 1; round <= 2; round++) {
    logger.info(`[lesson-clips] kódos forgatókönyv rövidítő kör (${draft.steps.length} lépés, ${round}. próba)`);
    let answer: string;
    // #754 review: the call is optional — a provider error / timeout keeps the already valid original script (only shutdown aborts).
    try { answer = await deps.chat(SHORTEN_SYSTEM, ask + feedback); }
    catch (error) { if (error instanceof ClipAbortError) throw error; logger.warn(`[lesson-clips] a rövidítő kör nem érhető el, az eredeti szöveg marad: ${clipLogDetail(error)}`); return null; }
    const r = check(answer);
    if ("shorter" in r) return r.shorter;
    logger.info(`[lesson-clips] a rövidítés elutasítva (${round}. próba): ${r.why.slice(0, 400)}`);
    feedback = `\n\nAz előző válaszod NEM volt elfogadható: ${r.why.slice(0, 400)}\nJavítsd: KIZÁRÓLAG {"say":[…]} JSON, pontosan ${draft.steps.length} szöveggel${code ? `, és MINDEN idegen nyelvű szó [${code}]…[/${code}] jelölésben maradjon, magyar szó a jelölésen belül nem lehet` : ""}.`;
  }
  return null;
}

/** nyelvkapu: the gate problems of every step of a draft (its marked narration, with the clip's own term list). */
export function codeDraftLangGate(draft: { steps: ReadonlyArray<{ say: string; langSpans?: CodeClipStep["langSpans"] }> }, code: string): string[][] {
  return unitsLangGate(draft.steps.map((s) => markLangSpans(s.say, s.langSpans)), code);
}
const gateCount = (draft: Pick<CodeClipDraft, "steps">, code: string) => codeDraftLangGate(draft, code).reduce((n, p) => n + p.length, 0);

const REMARK_SYSTEM = `Egy magyar iskolai magyarázó kisfilm mesélő-szövegeinek ("say") nyelvi jelölését javítod. Válaszod KIZÁRÓLAG egyetlen
JSON-objektum: {"say":["…", …]} — előtte és utána semmi. A szöveg betűre azonos maradjon: csak a nyelvi címkét teheted be, veheted ki
vagy mozgathatod.`;

/**
 * KISFILM-NYELVI-NATIV-HANG nyelvkapu (owner rule 2026-12-05, accent ban): the final script of a language lesson is checked BEFORE
 * any voice. A failing step gets ONE focused re-marking call (the faulty steps with their problems; a reply is accepted per step
 * only if it is the same text with other tags). Still failing → `nyelvkapu: <n>. lépés: …` problems: the chapter fails, no voice.
 */
export async function langGateCodeDraft<D extends { steps: Array<{ say: string; langSpans?: CodeClipStep["langSpans"] }> }>(draft: D, lang: ClipForeignLang, deps: Pick<ClipDeps, "chat">): Promise<{ draft: D } | { problems: string[] }> {
  const first = codeDraftLangGate(draft, lang.code);
  const bad = first.flatMap((p, i) => (p.length ? [i] : []));
  if (!bad.length) return { draft };
  const tag = `[${lang.code}]…[/${lang.code}]`;
  const ask = `IDEGEN NYELVI LECKE (${lang.nameHu}). A mesélő-szöveg jelöletlen részét MAGYAR hang olvassa, a ${tag} részt anyanyelvi
(${lang.locale}) hang. Az alábbi lépések jelölése hibás: minden ${lang.nameHu} szó, kifejezés és mondat kerüljön ${tag} közé, a címkén
belül pedig csak ${lang.nameHu} szöveg álljon, magyar szó nélkül. Pontosan ${bad.length} elemet adj vissza, ugyanebben a sorrendben.
${bad.map((i, k) => `${k + 1}. (${i + 1}. lépés) ${markLangSpans(draft.steps[i].say, draft.steps[i].langSpans)}\n   hiba: ${first[i].join("; ")}`).join("\n")}`;
  logger.info(`[lesson-clips] ${LANG_GATE}: újrajelölő kör (${bad.map((i) => i + 1).join(", ")}. lépés): ${first.flat().join(" | ").slice(0, 300)}`);
  let answer = "";
  try { answer = await deps.chat(REMARK_SYSTEM, ask); }
  catch (error) { if (error instanceof ClipAbortError) throw error; logger.warn(`[lesson-clips] ${LANG_GATE}: az újrajelölő kör nem érhető el: ${clipLogDetail(error)}`); }
  const parsed = parseJsonObject(answer) as { say?: unknown } | null;
  const reply: unknown[] = Array.isArray(parsed?.say) ? parsed.say : rawSays(parsed).map((s) => s.say);
  const steps = draft.steps.map((s) => ({ ...s }));
  if (reply.length === bad.length) {
    bad.forEach((i, k) => {
      const text = reply[k];
      if (typeof text !== "string") return;
      const p = parseLangMarks(text, lang.code);
      if ("error" in p || p.say !== draft.steps[i].say) return;
      const { langSpans: _old, ...rest } = steps[i];
      steps[i] = { ...rest, ...(p.spans.length ? { langSpans: p.spans } : {}) };
    });
  }
  const next = { ...draft, steps };
  const again = codeDraftLangGate(next, lang.code).flatMap((p, i) => p.map((x) => `${LANG_GATE}: ${i + 1}. lépés: ${x}`));
  return again.length ? { problems: again } : { draft: next };
}

/** Egy fejezeten belül ennyi lépés hangja készül egyszerre. */
export const CODE_TTS_PARALLEL = 3;
export async function inParallel<T>(items: readonly T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0, failure: unknown = null;
  const lane = async () => { while (next < items.length && !failure) { const item = items[next++]; try { await work(item); } catch (error) { if (!failure || (error instanceof ClipAbortError && !(failure instanceof ClipAbortError))) failure = error; } } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
  if (failure) throw failure;
}

/** Egy elmondott lépés: a kódos kisfilm (v3) és a vegyes videófilm (v5) közös része. */
export type NarratedStep = Pick<CodeClipStep, "say" | "langSpans" | "audio" | "ms" | "words"> & { tts?: string };
/** A lépések hangja a közös úton: hangkapu, szóidők, egységes mesélő, tempó. A `steps` elemeit helyben tölti ki; a hang még memóriában van. */
export async function narrateSteps(steps: NarratedStep[], input: Pick<ClipInput, "subject" | "classroom">, lang: ClipForeignLang | null, deps: ClipDeps, stats: CodeChapterStats): Promise<{ audioBytes: Map<string, Buffer> } | { problems: string[] }> {
  // KISFILM-HANG-TERMESZETES: the narrator comes from the subject (humanities: Lilla, sciences: Bence), not from the band.
  const voice = clipVoiceFor(input.subject, input.classroom);
  // KISFILM-NYELVI-NATIV-HANG: a language lesson speaks its marked foreign segments with the native voice (other lessons unchanged).
  const narration = (s: { say: string }) => (lang ? markLangSpans(s.say, (s as NarratedStep).langSpans) : s.say);
  // A hangok előbb csak memóriában (tartalomcímzett azonosítóval) gyűlnek; a médiatárba csak a VÉGLEGES (tempózott, egységesített)
  // hang kerül — így nem marad árva köztes hang (a pótlásnál 2000+ fejezet: a médiakeret számít).
  const audioBytes = new Map<string, Buffer>();
  const put: PutMedia = async (_kind, _mime, bytes) => { const id = mediaId(bytes); audioBytes.set(id, bytes); return id; };
  const hear = deps.hear ? async (audio: Buffer) => { stats.hears++; return deps.hear!(audio); } : undefined;
  try {
    if (deps.speech) {
      // Lépésenként párhuzamosan (legfeljebb CODE_TTS_PARALLEL; a szolgáltatói korlát — 2 — ezen belül is érvényes):
      // a fejezetek sorban mennek, a fejezeten belüli hangok nem várnak egymásra (mérve: sorosan ~150 s / fejezet).
      const speechDeps = lang ? nativeSegmentSpeech(deps.speech, deps, lang) : deps.speech;
      await inParallel(steps, CODE_TTS_PARALLEL, async (step) => {
        const spoken = await speakChecked(narration(step), voice, { speech: speechDeps, hear });
        stats.speeches += spoken.attempts; stats.audioRetries += spoken.attempts - 1;
        if (spoken.distance) stats.audioImperfect++;
        step.tts = (spoken.bytes as Buffer & { tts?: string }).tts;
        const ms = deps.audioMs(spoken.bytes);
        step.audio = await put("audio", "audio/mpeg", spoken.bytes);
        if (ms >= 500) step.ms = Math.min(60_000, ms);
        stats.audio++;
        if (deps.timings) {
          try { stats.timings++; const words = await deps.timings(spoken.bytes); if (words.length) step.words = words.slice(0, 120); }
          catch (error) { if (error instanceof ClipAbortError) throw error; logger.warn(`[lesson-clips] szóidő nem érhető el (becslés marad): ${clipLogDetail(error)}`); }
        }
      });
      // Egy kisfilm = egy hang (KISFILM-HANG-EGYSEG): vegyes szolgáltatónál minden lépés a tartalékhangon készül újra.
      const before = steps.map((s) => s.audio);
      // The provider calls are already metered above: `unifyVoice` gets a scratch ledger for the fee (no double count).
      const unifyStats = { speeches: 0, audioRetries: 0, ttsUsd: 0 };
      try { await unifyVoice(steps, voice, { ...deps, speech: speechDeps, hear }, put, unifyStats, { tempo: false, text: narration }); }
      finally { stats.speeches += unifyStats.speeches; stats.audioRetries += unifyStats.audioRetries; }
      // Az újra felvett lépés szóidői a régi hangé voltak: elvetjük (a lejátszó a szópozícióból becsül).
      steps.forEach((s, i) => { if (s.audio !== before[i]) s.words = undefined; });
      // Mesélő-tempó (tulajdonosi döntés: Aoede ×1,05), és ha a hang így is 73 s fölött van, tovább gyorsul (atempo ≤ 1,18 — a v3 demó
      // ×1,12-vel készült); a lépéshossz a gyorsított hangé, a szóidők 1/tempóval skálázódnak (felirat és ábra szinkronban marad).
      const total = steps.reduce((sum, s) => sum + (s.ms ?? 0), 0);
      if (deps.tempo) {
        const factor = Math.min(CODE_CLIP_MAX_TEMPO, Math.max(CLIP_NARRATION_TEMPO, total / CODE_CLIP_TARGET_MS));
        // Előbb minden lépés gyorsított hangja elkészül, csak utána cserélünk: hibázó átalakításnál (pl. nincs ffmpeg) az eredeti
        // hang marad (review #725, mint a videós `narrationTempo`); ha az így 75 s fölött van, a séma-kapu utasítja el.
        try {
          const sped: ({ bytes: Buffer; ms: number } | null)[] = [];
          for (const step of steps) {
            if (!step.audio || !step.ms) { sped.push(null); continue; }
            const bytes = await deps.tempo(audioBytes.get(step.audio)!, factor);
            sped.push({ bytes, ms: deps.audioMs(bytes) });
          }
          for (const [i, step] of steps.entries()) {
            const s = sped[i];
            if (!s) continue;
            step.audio = await put("audio", "audio/mpeg", s.bytes);
            if (s.ms >= 500) step.ms = Math.min(60_000, s.ms);
            if (step.words) step.words = step.words.map((x) => ({ ...x, t: Math.round(x.t / factor) }));
          }
          stats.tempo = Math.round(factor * 1000) / 1000;
        } catch (error) {
          if (error instanceof ClipAbortError) throw error;
          logger.warn(`[lesson-clips] tempó-átalakítás sikertelen, az eredeti hang marad: ${clipLogDetail(error)}`);
        }
      }
    }
  } catch (error) {
    if (error instanceof ClipAbortError) { error.partialStats = stats; throw error; }
    return { problems: [`hang: ${clipLogDetail(error)}`] };
  }
  return { audioBytes };
}
/** Csak érvényes kisfilm hangja kerül a tárba (a bukott fejezet nem fogyaszt médiakeretet). */
export async function storeNarration(steps: NarratedStep[], audioBytes: ReadonlyMap<string, Buffer>, putMedia: PutMedia, stats: CodeChapterStats): Promise<string[]> {
  try { for (const step of steps) if (step.audio) { const bytes = audioBytes.get(step.audio)!; stats.bytes += bytes.length; step.audio = await putMedia("audio", "audio/mpeg", bytes); } return []; }
  catch (error) { return [`médiamentés: ${clipLogDetail(error)}`]; }
}
/** Minden hanghívás mért díja a fejezet költségébe kerül, és a szolgáltató hangneve megmarad a címkéhez. */
export function meteredVoices(deps: ClipDeps, stats: CodeChapterStats): ReturnType<typeof recordChapterVoice> {
  // KISFILM-ELEVENLABS-KOLTSEG: every voice call (gate retries and the unifyVoice re-record included) adds its metered fee.
  // Both chains are metered at the call (the Hungarian `speech` and the native `foreignSpeech`): each provider call is added once here.
  const meter = (bytes: { usd?: number; credits?: number }) => {
    if (typeof bytes.usd === "number" && bytes.usd > 0) stats.ttsUsd = (stats.ttsUsd ?? 0) + bytes.usd;
    if (typeof bytes.credits === "number" && bytes.credits > 0) stats.ttsCredits = (stats.ttsCredits ?? 0) + bytes.credits;
  };
  const rawSpeech = deps.speech, rawForeign = deps.foreignSpeech;
  if (rawSpeech) deps = { ...deps, speech: async (text, voice, o) => { const bytes = await rawSpeech(text, voice, o); meter(bytes); return bytes; } };
  if (rawForeign) deps = { ...deps, foreignSpeech: async (text, l) => { const bytes = await rawForeign(text, l); meter(bytes); return bytes; } };
  // KISFILM-KLIP-HANG-TAROLAS: provider → voice name of this chapter; the finished (unified) steps give the stored voice label.
  return recordChapterVoice(deps);
}

export type CodeClipInput = ClipInput & { lessonId: string; sectionIndex: number; theme?: string };

/**
 * Egy fejezet kódos kisfilmje. Hang nélkül (nincs hangszolgáltató) a lépések a felirat-időzítéssel mennek; ha van hangszolgáltató,
 * de egy lépés hangja nem készül el, a fejezet sikertelen (a kódos kisfilm narrációja kötelező — tulajdonosi elv: Aoede).
 */
/** `fitNarration: false`: the stored script is not shortened BEFORE the voice (re-voice); `shortenChat`: the text model of the post-voice
 * shortening (a separate provider can be injected for tests); `lengthRetry: false`: no post-voice shortening (the retry pass). */
export type CodeClipOpts = { fitNarration?: boolean; shortenChat?: ClipDeps["chat"]; lengthRetry?: boolean };
export function emptyCodeStats(): CodeChapterStats {
  return { chats: 0, speeches: 0, hears: 0, timings: 0, audio: 0, audioRetries: 0, audioImperfect: 0, bytes: 0, ms: 0 };
}
export async function makeChapterCodeClip(input: CodeClipInput, band: DesignThemeId, deps: CodeClipDeps, putMedia: PutMedia, opts: CodeClipOpts = {}): Promise<{ clip: CodeClip; stats: CodeChapterStats; voice: string | null } | { problems: string[]; stats: CodeChapterStats; stopped?: boolean }> {
  return makeCodePass(input, band, deps, putMedia, opts, emptyCodeStats());
}

// Mindkét hangfelvétel ugyanazt a számlálót használja. Az eredeti szolgáltatókat adjuk át,
// így a második körben sem kerül kétszer mérő a hangszolgáltató köré.
async function makeCodePass(input: CodeClipInput, band: DesignThemeId, deps: CodeClipDeps, putMedia: PutMedia, opts: CodeClipOpts & { storedAnswer?: string }, stats: CodeChapterStats): ReturnType<typeof makeChapterCodeClip> {
  const family = codeClipFamily(input.classroom);
  const plainDeps = deps;
  // A díj mindig az adott híváshoz tartozik, beleértve a rövidítő és az újrajelölő köröket.
  const meteredChat = (ask: ClipDeps["chat"]) => ({ chat: async (system: string, user: string) => {
    const spent = stats.chatUsd ?? 0;
    const reserve = codeChatReserveUsd(system, user);
    // A következő hangfelvétel tartalékát a hívó már levonta. Az első kör hangja tényleges kiadás.
    const voiceUsd = codeClipCostUsd({ ...stats, chats: 0, chatUsd: 0 });
    if (deps.chatBudgetUsd !== undefined && voiceUsd + spent + reserve > deps.chatBudgetUsd) {
      const stop = new ClipAbortError("költségplafon a következő forgatókönyv-hívás előtt");
      stop.partialStats = stats;
      throw stop;
    }
    let cost: number | undefined;
    try {
      const answer = await ask(system, user, (usd) => { cost = usd; });
      cost ??= reserve;
      if (deps.chatBudgetUsd !== undefined && voiceUsd + spent + cost > deps.chatBudgetUsd) throw new ClipAbortError("költségplafon a forgatókönyv-hívás után");
      return answer;
    } catch (error) {
      if (error instanceof ClipAbortError) error.partialStats = stats;
      throw error;
    } finally {
      if (cost !== undefined) {
        stats.chats++;
        stats.chatUsd = spent + cost;
      }
    }
  } });
  // A tárolt vagy már rövidített JSON visszaolvasása helyi művelet.
  const chat = opts.storedAnswer !== undefined ? { chat: async () => opts.storedAnswer! } : meteredChat(plainDeps.chat);
  const voices = meteredVoices(deps, stats);
  deps = voices.deps;
  const written = await writeCodeDraft(input, family, chat, opts.fitNarration === false).catch((error) => {
    if (error instanceof ClipAbortError || !stats.chats) throw error;
    return { problems: [`forgatókönyv: ${clipLogDetail(error)}`] };
  });
  if ("problems" in written) return { problems: [...written.problems, `(${stats.chats} szöveghívás)`], stats };
  let draft = written.draft;
  // KISFILM-POTLAS-BUKASOK: a narration the ×1.18 tempo cannot bring under 75 s is shortened BEFORE the paid voice (the re-voice of a
  // stored script keeps its text: `fitNarration: false`).
  const estimate = estimateNarrationMs(draft.steps);
  if (deps.speech && opts.fitNarration !== false && estimate > CODE_NARRATION_BUDGET_MS) {
    const fixed = draft.steps.length * CODE_STEP_OVERHEAD_MS, ratio = (CODE_NARRATION_SHORTEN_TO_MS - fixed) / (estimate - fixed);
    const shorter = await shortenCodeSays(draft, draft.steps.map((s) => Math.floor(s.say.length * ratio)), family, input, chat);
    if (shorter) draft = shorter;
    logger.info(`[lesson-clips] kódos hang-becslés ${Math.round(estimate / 1000)} s > ${CODE_NARRATION_BUDGET_MS / 1000} s: ${shorter ? `rövidítve ${Math.round(estimateNarrationMs(draft.steps) / 1000)} s-ra` : "a rövidítés nem sikerült, az eredeti szöveg marad"}`);
  }
  // nyelvkapu (owner rule 2026-12-05): a language script reaches the voices only through the language gate (one re-marking round).
  const lang = clipForeignLang(input.subject);
  if (lang && deps.speech) {
    const gated = await langGateCodeDraft(draft, lang, chat);
    if ("problems" in gated) {
      logger.warn(`[lesson-clips] ${LANG_GATE}: a fejezet nem készül (akcentus-tilalom, ${input.lessonId}:${input.sectionIndex}): ${gated.problems.join(" | ").slice(0, 400)}`);
      return { problems: [...gated.problems, `(${stats.chats} szöveghívás)`], stats };
    }
    draft = gated.draft;
  }
  // The manual Hungarian batch is pinned to one provider. Check the actual draft
  // before launching parallel calls, including a shortened second pass with new text.
  if (deps.revoiceBudgetUsd !== undefined) {
    const native = draft.steps.some((step) => !!step.langSpans);
    if (native || codeClipCostUsd(stats) + revoiceMaxUsd(draft.steps) > deps.revoiceBudgetUsd) {
      return { stopped: true, problems: [native ? "natív szakasz" : "költségplafon a hangfelvétel előtt"], stats };
    }
  }
  const variant = codeClipVariantFor(input.lessonId, input.sectionIndex, family, input.theme);
  const steps: Array<CodeClipStep & { tts?: string }> = draft.steps.map((s) => ({ ...s }));
  const told = await narrateSteps(steps, input, lang, deps, stats);
  if ("problems" in told) return { problems: told.problems, stats };
  const { audioBytes } = told;
  stats.ms = steps.reduce((sum, s) => sum + (s.ms ?? 0), 0);
  // KISFILM-HOSSZ-UTOLAGOS-ROVIDITES (owner 12-12): still over 110 s after the tempo (native segments are slower than the estimate) →
  // the narration is shortened once and the chapter voiced again with the same counters.
  if (stats.ms > codeClipMaxMs({ steps }) && deps.speech && opts.lengthRetry !== false) {
    if (plainDeps.canRepeatVoice && !plainDeps.canRepeatVoice(stats.ttsCredits ?? 0)) {
      const stop = new ClipAbortError("ElevenLabs-kreditkeret a második hangfelvétel előtt");
      stop.partialStats = stats;
      throw stop;
    }
    const ask = opts.shortenChat ?? plainDeps.chat;
    const ratio = Math.min(0.95, (0.95 * CODE_CLIP_TARGET_MS) / stats.ms);
    const shorter = await shortenCodeSays(draft, draft.steps.map((s) => Math.floor(s.say.length * ratio)), family, input, meteredChat(ask));
    logger.info(`[lesson-clips] kódos kisfilm ${Math.round(stats.ms / 1000)} s a hang után: ${shorter ? "rövidítve, újra hangosítva" : "a rövidítés nem sikerült, a 110 s-os hiba marad"}`);
    if (shorter) {
      stats.ms = 0;
      delete stats.tempo;
      return makeCodePass(input, band, plainDeps, putMedia, { fitNarration: false, lengthRetry: false, storedAnswer: JSON.stringify(shorter) }, stats);
    }
  }
  // Csak érvényes kisfilm hangja kerül a tárba (a bukott fejezet nem fogyaszt médiakeretet).
  const draftClip = codeClipSchema.safeParse({ v: 3, kind: "code", band, family, variant: variant.id, title: draft.title, steps: steps.map(({ tts: _tts, ...s }) => s) });
  // a failing media save returns the stats too: the synthesis is already paid and the caller must book it
  if (draftClip.success) {
    const lost = await storeNarration(steps, audioBytes, putMedia, stats);
    if (lost.length) return { problems: lost, stats };
  }
  const clip = codeClipSchema.safeParse({
    v: 3, kind: "code", band, family, variant: variant.id, title: draft.title,
    steps: steps.map(({ tts: _tts, ...s }) => s),
  });
  if (!clip.success) return { problems: clip.error.issues.slice(0, 6).map((i) => `${i.path.join(".")}: ${i.message}`), stats };
  return { clip: clip.data, stats, voice: voices.label(steps) };
}

/** KISFILM-AOEDE-UJRAHANG: a kész kódos kisfilm tárolt forgatókönyve helyi vázlat-válaszként. */
export function codeClipDraftAnswer(clip: CodeClip): string {
  return JSON.stringify({ title: clip.title, steps: clip.steps.map(({ audio: _audio, ms: _ms, words: _words, ...step }) => step) });
}

/**
 * KISFILM-AOEDE-UJRAHANG (mérve 12-01: a pótlás 43 kisfilmje a Nova-tartalékhangon készült, Gemini 402): a forgatókönyv marad,
 * CSAK a hang készül újra a megadott szolgáltatóval (alap: az évfolyam mesélője) a gyártás saját útján (hangkapu, egységesítés, tempó,
 * szóidők). A tárolt forgatókönyv olvasása ingyenes. Csak a 110 mp feletti hang utólagos rövidítése hív szövegmodellt.
 */
export async function revoiceCodeClip(clip: CodeClip, input: CodeClipInput, band: DesignThemeId, deps: CodeClipDeps, putMedia: PutMedia, only = "openrouter-elevenlabs"): ReturnType<typeof makeChapterCodeClip> {
  const stats = emptyCodeStats();
  const speech = deps.speech;
  if (!speech) return { problems: ["hang: nincs hangszolgáltató"], stats };
  const answer = codeClipDraftAnswer(clip);
  // #735 review: the stored look stays — the stored band drives the voice style, and band / family / variant / fallback video
  // of the stored clip are kept (a theme change since then must not swap the graphics or orphan the fallback media)
  const result = await makeCodePass(input, clip.band ?? band, {
    ...deps, speech: (text, voice, opts) => speech(text, voice, { ...opts, only }),
  }, putMedia, { fitNarration: false, storedAnswer: answer }, stats).catch((error) => {
    // A költségplafonos parancsoknak a leállításkor már kifizetett díjat is menteniük kell.
    if (!(error instanceof ClipAbortError) || deps.chatBudgetUsd === undefined) throw error;
    return { problems: [error.message], stats, stopped: true };
  });

  if (!("clip" in result)) return result;
  return { ...result, clip: { ...result.clip, band: clip.band, family: clip.family, variant: clip.variant, ...(clip.fallback ? { fallback: clip.fallback } : {}) } };
}

/** #735 review: worst-case cost of one re-voice — every step × every speech attempt + recognition, TWICE (the first pass
 * and the unifyVoice re-record pass when providers mix), plus one word-timing call per step.
 * A function, not a constant: lesson-clips ⇄ lesson-clips-code import each other (module-load order). */
export const revoiceMaxUsd = (steps: readonly { say: string }[] = []): number => {
  // Match speakChecked and the OpenRouter transport, including digits expanded into words.
  // Reserve both passes of the voice gate and round the fee upwards to the ledger precision.
  const chars = steps.reduce((n, step) => n + spokenHu(step.say).length, 0);
  const charUnits = Math.ceil(2 * CLIP_SPEECH_ATTEMPTS * chars * OPENROUTER_TTS_USD_PER_MCHAR / 100);
  return charUnits / 10_000 + codeClipCostUsd({
    chats: 0,
    speeches: 2 * CODE_CLIP_LIMITS.steps[1] * CLIP_SPEECH_ATTEMPTS,
    hears: 2 * CODE_CLIP_LIMITS.steps[1] * CLIP_SPEECH_ATTEMPTS,
    timings: CODE_CLIP_LIMITS.steps[1],
  });
};

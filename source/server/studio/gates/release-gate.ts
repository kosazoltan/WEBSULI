/**
 * SK4 — kiadás előtti kapu (docs/specs/2026-11-18-tananyag-gyartas-minoseg-vegrehajtas.md, SK4). Modell nélkül, a közzététel ELŐTT:
 * séma, tiltott minták a gyereknek megjelenő szövegekben, a pontozási szabály lenyomat-őre; az angol (en-GB) lecke hangjainak megléte
 * külön, aszinkron részellenőrzés (`releaseTtsCheck`, saját üzemmóddal).
 *
 * Eltérés a tervtől (tulajdonosi döntés 2026-11-22, „NINCS LEVÁGÁS”, shared/lesson-feedback-openers.ts): a régi bátorító nyitás a jelölt
 * leckében megengedett (a megjelenítő nem tesz elé kódszótári nyitást) — ezért nem tiltott minta.
 */
import { createHash } from "node:crypto";
import { lessonSchema } from "../../../shared/lesson-schema";
import { OPEN_ANSWER_RULES_HU, OPEN_ANSWER_RULES_VERSION } from "../../../shared/lesson-experience-score";
import { hasPreparedAudio, ttsAudioHash } from "../../../shared/tts-audio-key";
import { registerGate, type GateInput, type GateResult } from "./types";

/** A nem megjelenő (gépi) mezők: ezek szövege nem kerül a gyerek elé, a mintakeresés kihagyja. */
export const MACHINE_KEYS = new Set([
  "kind", "animKind", "id", "localId", "conceptId", "conceptIds", "tryKind", "lang", "language", "shape", "src", "href", "url", "imageId",
  "sourceId", "assetId", "hash", "mapId", "variety", "openingForm", "marker", "sourceVisualId", "covers", "role", "voice", "audioId", "icon",
  "color", "unit", "format", "layout", "type", "mode", "key", "slug", "version", "sourceHash", "contentHash", "svg", "credit", "sourceUrl",
]);

/** Tiltott minták — mindegyik indoklással (a gyerek elé kerülő szövegben egyik sem jelenhet meg). */
export const FORBIDDEN_PATTERNS: ReadonlyArray<{ id: string; re: RegExp; why: string }> = [
  { id: "placeholder", re: /\b(TODO|TBD|lorem ipsum)\b|<…>|<\.\.\.>|\[\.\.\.\]/iu, why: "helykitöltő maradt a kész szövegben" },
  { id: "source-file", re: /\bPDF\b|\ba forrás szerint\b|\ba feltöltött (anyag|forrás|dokumentum|fájl|tananyag)/iu, why: "a forrásfájlra utal — a gyerek nem látja a forrást (élő mérés: az „oldalszám” és a puszta „feltöltött” programozásleckében téves találat)" },
  { id: "raw-url", re: /https?:\/\/\S+/iu, why: "nyers URL a tananyagban (nem kattintható, kiszivárgó forrás)" },
  { id: "empty-cell", re: /\|[ \t]*\|/u, why: "üres táblacella (hiányzó adat) a szöveges táblázatban" },
];
const UNDERSCORES = /_{3,}/u;
/**
 * A kitöltendő hely (`___`) a kérdés-mezőkben szándékos (kiegészítős kérdés). P-033 SK5c (SK5b élő mérés: 23 / 268 kiadott lecke
 * csak emiatt bukott): a kidolgozott példa feladata (`problem`) és a válaszlehetőség (`options[N]`) is kiegészítős feladat lehet.
 */
const BLANK_KEYS = /\.(question|q|prompt|stem|sentence|problem)$|\.options\[\d+\]$/u;

export type TextHit = { pattern: string; path: string; sample: string };

/**
 * KIADAS-FORRASUTALAS (docs/specs/2026-12-10-kiadas-forrasutalas.md): a „a forrás szerint” / „a feltöltött anyag…” fordulat és a nyers
 * URL determinisztikusan kitisztul a gyerek elé kerülő szövegből (a gépi mezők kimaradnak) — egy fordulat miatt nem áll meg a gyártás.
 * A „PDF” szó nem tisztul (a jelentése gépileg nem állítható vissza): az továbbra is kapu-hiba. A bemenetet nem módosítja.
 */
// Review #875: a „szerint” után betű nem állhat („a forrás szerinti …” nem attribúció).
const NOT_LETTER = "(?![\\p{L}\\p{N}])";
// KIADAS-FORRASUTALAS-2 (R5): a fordulat után gondolatjel és kiemelés (`**`, `*`, `_`) is állhat — a következő betű nagybetűs lesz.
const AFTER_ATTR = `,?\\s*(?:[—–-]\\s*)?(\\*{1,2}|_)?(\\p{L})`;
const ATTR_START = new RegExp(`^(\\s*)a forrás szerint${NOT_LETTER}${AFTER_ATTR}`, "iu");
const ATTR_AFTER_SENTENCE = new RegExp(`([.!?]\\s+)a forrás szerint${NOT_LETTER}${AFTER_ATTR}`, "giu");
// Review #875: a fordulat előtti ÉS utáni vessző / gondolatjel is elmegy („Ez, a forrás szerint — fontos” → „Ez fontos”).
const ATTR_INLINE = new RegExp(`\\s*[,—–-]?\\s*\\ba forrás szerint${NOT_LETTER}\\s*[,—–-]?\\s*`, "giu");
// KIADAS-FORRASUTALAS-2 (R1): kis/nagybetű-független (mint a kapu); a „feltöltött” szó nagybetűje a „Tananyag”-ra száll.
const UPLOADED = /\b(a) (feltöltött) (?:anyag|forrás|dokumentum|fájl|tananyag)(\p{L}*)/giu;
/** Review #875: a toldalék a „tananyag” tőhöz igazítva (forrást / fájlt → tananyagot, forrással / fájllal → tananyaggal). */
function tananyagSuffix(raw: string): string {
  const suffix = raw.toLowerCase();
  if (suffix === "t") return "ot";
  const assim = /^(?:s|l|m)(al|el)$/u.exec(suffix);
  if (assim) return "gal";
  if (/^(?:s|l|m)(á|é)$/u.test(suffix)) return "gá";
  return suffix;
}
// Review #875: a nyers URL nem nyeli el a záró `**`-t.
const URL_PAREN = /\s*\(\s*https?:\/\/[^\s)*]+\s*\)/giu;
// KIADAS-FORRASUTALAS-2 (R2): kódként (`…`), csúcsos zárójelben (<…>) és markdown-linkként ([szöveg](…)) írt URL; a csillag az
// URL-en belül is lehet (a záró `**` a lusta illesztés miatt kimarad).
const URL_MD_LINK_START = /\[([^\]\n]+)\]\(\s*https?:\/\//giu;
/** Review #884: a link célja kiegyensúlyozott zárójeleket és opcionális címet ("…") tartalmazhat; csak a szöveg (címke) marad.
 *  Review #884 (3. kör): az idézeten BELÜL kezdődő link érintetlen — az idézet szövege nem változhat, és a benne lévő URL-t a kiadási
 *  kapu (raw-url) utasítja el. */
function stripMdLinks(s: string): string {
  const quoted = [...s.matchAll(QUOTED_ALL)].map((q) => [q.index, q.index + q[0].length] as const);
  let out = "";
  let last = 0;
  URL_MD_LINK_START.lastIndex = 0;
  for (let m = URL_MD_LINK_START.exec(s); m; m = URL_MD_LINK_START.exec(s)) {
    const at = m.index;
    if (quoted.some(([a, b]) => at > a && at < b)) continue;
    let i = m.index + m[0].length;
    let depth = 1;
    let inQuote = false;
    for (; i < s.length && depth > 0; i++) {
      const c = s[i];
      if (c === '"') inQuote = !inQuote;
      else if (!inQuote && c === "(") depth++;
      else if (!inQuote && c === ")") depth--;
    }
    if (depth > 0) continue; // nincs záró zárójel: nem link, a többi minta kezeli
    out += s.slice(last, m.index) + m[1];
    last = i;
    URL_MD_LINK_START.lastIndex = i;
  }
  return out + s.slice(last);
}
const URL_CODE = /\s*`\s*https?:\/\/[^`\s]+\s*`/giu;
const URL_ANGLE = /\s*<\s*https?:\/\/[^>\s]+\s*>/giu;
const URL_BARE = /\s*https?:\/\/\S+?(?=[.,;:!?)*]*(?:\s|$))/giu;
function scrubPlain(s: string): string {
  return s
    .replace(ATTR_START, (_m, sp: string, em: string | undefined, c: string) => sp + (em ?? "") + c.toUpperCase())
    .replace(ATTR_AFTER_SENTENCE, (_m, p: string, em: string | undefined, c: string) => p + (em ?? "") + c.toUpperCase())
    .replace(ATTR_INLINE, " ")
    .replace(UPLOADED, (_m, a: string, f: string, suffix: string) => `${a} ${f[0] === "F" ? "Tananyag" : "tananyag"}${tananyagSuffix(suffix)}`)
    .replace(URL_CODE, "")
    .replace(URL_ANGLE, "")
    .replace(URL_PAREN, "")
    .replace(URL_BARE, "")
    .replace(/\*\*\s*\*\*/gu, "")
    .replace(/ {2,}/gu, " ")
    .replace(/ +([.,;:!?])/gu, "$1");
}
// Review #875: az idézőjelek („…”, "…") közötti szöveg érintetlen — az irodalmi idézet-kapu a hiteles szöveggel vetette össze.
// KIADAS-FORRASUTALAS-2 (R4): a külső idézet a nyitó „ jeltől a következő „ előtti UTOLSÓ zárójelig tart (mohó), így a beágyazott /
// vegyes idézőjel („… "…" …”, „… »…« …”) is az idézet része marad.
// Review #884: nem mohó — a külső „…” az ELSŐ záró ” -ig tart; közben csak KIEGYENSÚLYOZOTT beágyazott pár ("…", “…”, »…«) szerepelhet,
// így két külön idézet közötti szöveg nem válik idézetté.
// Review #884 (2. kör): beágyazott „…”, »…« és több soros "…" is védett (egyenes idézőjel sortörésen át is).
export const QUOTED = /(„(?:[^„”“"»]|"[^"]*"|“[^“”„]*”|»[^«]*«|„[^„”“"»]*”)*[”“]|“[^“„]*”|»[^«]*«|"[^"]*")/u;
function scrubText(s: string): string {
  // A link-cím ("…") idézőjel-szerű: a linkeket az idézet-szétvágás ELŐTT, egészben kell kezelni (az idézetben a nyers URL úgyis kapu-hiba).
  const out = stripMdLinks(s).split(QUOTED).map((part, i) => (i % 2 === 1 ? part : scrubPlain(part))).join("");
  // Review #875 + R6: ha a mezőből csak írásjel / szóköz maradna, az eredeti marad (a kiadási kapu jelzi, nem üres mező kerül ki).
  return /[\p{L}\p{N}]/u.test(out) ? out : s;
}
/** R3: az idézeten BELÜLI „a forrás szerint” / „a feltöltött …” idézett szöveg (a tisztító sem nyúl hozzá) — azonos hosszú kitakarás. */
const QUOTED_ALL = new RegExp(QUOTED.source, "gu");
const SOURCE_PHRASE = /\ba forrás szerint\b|\ba feltöltött (?:anyag|forrás|dokumentum|fájl|tananyag)/giu;
function maskQuotedSourcePhrases(s: string): string {
  return s.replace(QUOTED_ALL, (q) => q.replace(SOURCE_PHRASE, (m) => " ".repeat(m.length)));
}


const SCRUB_NEEDED = /forrás szerint|feltöltött (?:anyag|forrás|dokumentum|fájl|tananyag)|https?:\/\//iu;
export function scrubSourceReferences<T>(lesson: T): { lesson: T; count: number } {
  let count = 0;
  // KIADAS-FORRASUTALAS-2 (R8): előkészített hangú nyelvnél a szószedet hangja a gyártott szöveghez készült — a szószedet nem tisztul.
  const language = (lesson as { experience?: { language?: unknown } } | null)?.experience?.language;
  const keepGlossary = typeof language === "string" && hasPreparedAudio(language);
  const walk = (value: unknown, key?: string): unknown => {
    if (keepGlossary && key === "glossary") return value;
    if (typeof value === "string") {
      if (!SCRUB_NEEDED.test(value)) return value;
      const next = scrubText(value);
      if (next !== value) count++;
      return next;
    }
    if (Array.isArray(value)) return value.map((v) => walk(v));
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, MACHINE_KEYS.has(k) ? v : walk(v, k)]));
    }
    return value;
  };
  const out = walk(lesson) as T;
  return { lesson: count ? out : lesson, count };
}

/** A gyereknek megjelenő szövegek bejárása (`path` a hibaüzenethez). A `try` blokkban a kitöltendő hely (`___`) megengedett. */
export function forbiddenTextHits(value: unknown, path = "lesson", inTry = false): TextHit[] {
  if (typeof value === "string") {
    const hits: TextHit[] = [];
    for (const p of FORBIDDEN_PATTERNS) {
      const m = p.re.exec(p.id === "source-file" ? maskQuotedSourcePhrases(value) : value);
      if (m) hits.push({ pattern: p.id, path, sample: value.slice(Math.max(0, m.index - 20), m.index + 30) });
    }
    // A szövegmezők markdownt renderelnek (a `**…**` félkövér szándékos) — csak a PÁRATLAN számú `**` (lezáratlan kiemelés) hiba.
    // Számlálás, nem regex: a „páros számú előfordulás” mintája katasztrofális visszalépéssel lefagyott (mért: 20 s / mező).
    if ((value.match(/\*\*/gu)?.length ?? 0) % 2 === 1) hits.push({ pattern: "markdown-unclosed", path, sample: value.slice(0, 50) });
    if (!inTry && !BLANK_KEYS.test(path) && UNDERSCORES.test(value)) hits.push({ pattern: "underscores", path, sample: value.slice(0, 50) });
    return hits;
  }
  if (Array.isArray(value)) return value.flatMap((v, i) => forbiddenTextHits(v, `${path}[${i}]`, inTry));
  if (value && typeof value === "object") {
    const o = value as Record<string, unknown>;
    const tryBlock = inTry || o.kind === "try";
    return Object.entries(o).filter(([k]) => !MACHINE_KEYS.has(k)).flatMap(([k, v]) => forbiddenTextHits(v, `${path}.${k}`, tryBlock));
  }
  return [];
}

export const rulesFingerprint = (): string => createHash("sha256").update(OPEN_ANSWER_RULES_HU).digest("hex").slice(0, 16);

export type ReleaseInput = GateInput & { rulesVersion?: string; rulesFingerprint?: string };

/** A kapu (szinkron, regisztrált): séma + tiltott minták + szabály-lenyomat. */
export function releaseGate(input: ReleaseInput): GateResult {
  const problems: string[] = [];
  const parsed = lessonSchema.safeParse(input.lesson);
  if (!parsed.success) problems.push(`séma: ${parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  const hits = forbiddenTextHits(input.lesson);
  for (const h of hits.slice(0, 10)) problems.push(`tiltott minta (${h.pattern}) itt: ${h.path} — „${h.sample}”`);
  if ("rulesVersion" in input || "rulesFingerprint" in input) {
    if (input.rulesVersion !== OPEN_ANSWER_RULES_VERSION) problems.push(`a bank más szabállyal készült, mint amivel a program pontoz (verzió: ${input.rulesVersion ?? "hiányzik"} ≠ ${OPEN_ANSWER_RULES_VERSION})`);
    else if (input.rulesFingerprint !== rulesFingerprint()) problems.push("a bank más szabállyal készült, mint amivel a program pontoz (a szabályszöveg lenyomata eltér)");
  }
  return { gate: "release", ok: problems.length === 0, problems, metrics: { forbiddenHits: hits.length, schemaOk: parsed.success ? 1 : 0 } };
}

registerGate("release", releaseGate);

type GlossaryCarrier = { experience?: { language?: string; glossary?: ReadonlyArray<{ word?: string; example?: string }> } };

/**
 * SK4 TTS-részellenőrzés (aszinkron, külön üzemmód): `en-GB` leckénél a szószedet minden szavának és példamondatának hangja
 * (`ttsAudioHash`) megvan-e a tárban. Más nyelvnél nem fut (`null`).
 */
export async function releaseTtsCheck(lesson: GlossaryCarrier, ttsHas: (ids: string[]) => Promise<Set<string>>): Promise<GateResult | null> {
  const language = lesson.experience?.language;
  if (!language || !hasPreparedAudio(language)) return null;
  const texts = (lesson.experience?.glossary ?? []).flatMap((g) => [g.word, g.example]).filter((t): t is string => !!t && !!t.trim());
  const ids = await Promise.all(texts.map((t) => ttsAudioHash(t, language)));
  const have = await ttsHas([...new Set(ids)]);
  const missing = texts.filter((_, i) => !have.has(ids[i]));
  return { gate: "ttsPresence", ok: missing.length === 0, problems: missing.slice(0, 10).map((t) => `hiányzó hang: „${t.slice(0, 60)}”`), metrics: { texts: texts.length, missing: missing.length } };
}

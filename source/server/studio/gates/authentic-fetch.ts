/**
 * IRODALOM-SZOVEG-AUTO-LETOLTES (docs/specs/2026-12-06-irodalom-szoveg-auto.md) — automatic retrieval of the authentic text of the
 * literary works named in a lesson, for the literary quote gate (`quote-gate.ts`).
 *
 *  - Only PUBLIC-DOMAIN works are downloaded (Szjt. 31. § (1): protection lasts 70 years from Jan 1 of the year after the author's
 *    death). Protected or unknown authors are never requested — the owner gets a readable reason instead (a short, attributed
 *    excerpt may be attached by hand, Szjt. 34. §).
 *  - Source: hu.wikisource.org MediaWiki API (batched, identifying User-Agent — Wikimedia API policy). A page is accepted only when
 *    its `{{fej}}` header names the requested author (not merely as translator) and the requested title (`cím` or `szakasz`).
 *  - Authenticity: two sources must agree (normalized text), or a single trusted source must match author + title exactly.
 *  - No new storage: the engine keeps fetched texts on the job output (`fetchedAuthenticTexts`); an in-process cache avoids repeats.
 */
import { AUTHENTIC_TEXT_MAX_CHARS, lessonStrings, normalizeQuoteText, type AuthenticText } from "./quote-gate";

/** A named work; `count`: how often the lesson / source names this author–title pair (wrong-pair exercises name it less often). */
export type WorkRef = { author: string; title: string; count?: number };
/** `capped`: over the per-run work / search limit (never requested); `too_long`: the page exceeds `AUTHENTIC_TEXT_MAX_CHARS`. */
export type SkipReason = "protected" | "unknown_author" | "not_found" | "mismatch" | "unverified" | "network" | "capped" | "too_long";
export type FetchSkip = { work: WorkRef; reason: SkipReason; deathYear?: number; publicFrom?: number; detail?: string };
export type FetchOutcome = { texts: AuthenticText[]; skipped: FetchSkip[] };
/** A provider's answer for one work: the text with attribution, or why there is none. */
export type ProviderHit = { author: string; title: string; text: string; source: string; translator?: string };
export type ProviderResult = ProviderHit | { error: "not_found" | "network" | "protected" | "capped" | "too_long"; detail?: string };
/**
 * `searchable`: whether an unresolved work may cost a search request (only the dominant author of a title); `year`: for the
 * translator's copyright status; `signal`: aborted at the total deadline — no further request may start (review #862).
 */
export type FetchWorksOptions = { searchable?: (work: WorkRef) => boolean; year?: number; signal?: AbortSignal };
export type TextProvider = { name: string; trusted: boolean; fetchWorks(works: WorkRef[], opts?: FetchWorksOptions): Promise<Map<string, ProviderResult>> };
/** MediaWiki API call (query parameters → parsed JSON); injected so the tests run on recorded responses. */
export type WikiApi = (params: Record<string, string>, signal?: AbortSignal) => Promise<unknown>;

/** Wikimedia API policy: an identifying User-Agent with contact (measured 2026-12-06: an anonymous "probe" UA got HTTP 429). */
export const WIKISOURCE_USER_AGENT = "WebsuliStudio/1.0 (https://github.com/kosazoltan/WEBSULI; literary public-domain text check for the lesson quote gate)";
const WIKISOURCE_API = "https://hu.wikisource.org/w/api.php";
const WIKISOURCE_PAGE = "https://hu.wikisource.org/wiki/";
/**
 * Upper bounds (politeness + run time): named author–title PAIRS collected (`NAMED_MAX` — the deliberately wrong pairs are needed to
 * find each title's dominant author), public works requested per run (`MAX_WORKS`) and search requests (`MAX_SEARCHES`). Works over
 * a limit are reported as `capped`, never silently dropped (review #862).
 */
export const NAMED_MAX = 24;
export const MAX_WORKS = 12;
export const MAX_SEARCHES = 6;
/** Total time budget of one provider for a run (the per-request timeout is 15 s; up to ~8 sequential requests). */
export const FETCH_DEADLINE_MS = 45_000;

/**
 * Curated author table (death year). Short aliases only for distinctive surnames. Authors missing here are treated as UNKNOWN:
 * nothing is downloaded (conservative — copyright status cannot be decided).
 */
const AUTHORS: ReadonlyArray<{ name: string; died: number; alias?: string }> = [
  { name: "Balassi Bálint", died: 1594, alias: "Balassi" }, { name: "Zrínyi Miklós", died: 1664, alias: "Zrínyi" },
  { name: "Csokonai Vitéz Mihály", died: 1805, alias: "Csokonai" }, { name: "Kazinczy Ferenc", died: 1831, alias: "Kazinczy" },
  { name: "Berzsenyi Dániel", died: 1836, alias: "Berzsenyi" }, { name: "Kölcsey Ferenc", died: 1838, alias: "Kölcsey" },
  { name: "Katona József", died: 1830 }, { name: "Kisfaludy Károly", died: 1830 }, { name: "Kisfaludy Sándor", died: 1844 },
  { name: "Petőfi Sándor", died: 1849, alias: "Petőfi" }, { name: "Vörösmarty Mihály", died: 1855, alias: "Vörösmarty" },
  { name: "Madách Imre", died: 1864, alias: "Madách" }, { name: "Tompa Mihály", died: 1868 }, { name: "Eötvös József", died: 1871 },
  { name: "Kemény Zsigmond", died: 1875 }, { name: "Arany János", died: 1882, alias: "Arany" }, { name: "Reviczky Gyula", died: 1889 },
  { name: "Komjáthy Jenő", died: 1895 }, { name: "Vajda János", died: 1897 }, { name: "Arany László", died: 1898 },
  { name: "Jókai Mór", died: 1904, alias: "Jókai" }, { name: "Gyulai Pál", died: 1909 }, { name: "Mikszáth Kálmán", died: 1910, alias: "Mikszáth" },
  { name: "Kaffka Margit", died: 1918 }, { name: "Ady Endre", died: 1919, alias: "Ady" }, { name: "Gárdonyi Géza", died: 1922, alias: "Gárdonyi" },
  { name: "Tóth Árpád", died: 1928 }, { name: "Benedek Elek", died: 1929 }, { name: "Krúdy Gyula", died: 1933, alias: "Krúdy" },
  { name: "Móra Ferenc", died: 1934 }, { name: "Kosztolányi Dezső", died: 1936, alias: "Kosztolányi" }, { name: "Juhász Gyula", died: 1937 },
  { name: "József Attila", died: 1937 }, { name: "Karinthy Frigyes", died: 1938, alias: "Karinthy" }, { name: "Dsida Jenő", died: 1938 },
  { name: "Babits Mihály", died: 1941, alias: "Babits" }, { name: "Móricz Zsigmond", died: 1942, alias: "Móricz" },
  { name: "Radnóti Miklós", died: 1944, alias: "Radnóti" }, { name: "Szerb Antal", died: 1945 }, { name: "Heltai Jenő", died: 1957 },
  { name: "Szabó Lőrinc", died: 1957 }, { name: "Sík Sándor", died: 1963 }, { name: "Tamási Áron", died: 1966 }, { name: "Füst Milán", died: 1967 },
  { name: "Áprily Lajos", died: 1967 }, { name: "Kassák Lajos", died: 1967 }, { name: "Tersánszky Józsi Jenő", died: 1969 },
  { name: "Fekete István", died: 1970 }, { name: "Németh László", died: 1975 }, { name: "Hajnal Anna", died: 1977 }, { name: "Nagy László", died: 1978 },
  { name: "Örkény István", died: 1979, alias: "Örkény" }, { name: "Pilinszky János", died: 1981, alias: "Pilinszky" }, { name: "Zelk Zoltán", died: 1981 },
  { name: "Illyés Gyula", died: 1983, alias: "Illyés" }, { name: "Romhányi József", died: 1983 }, { name: "Gazdag Erzsi", died: 1987 },
  { name: "Weöres Sándor", died: 1989, alias: "Weöres" }, { name: "Márai Sándor", died: 1989, alias: "Márai" }, { name: "Kormos István", died: 1990 },
  { name: "Szécsi Margit", died: 1990 }, { name: "Nemes Nagy Ágnes", died: 1991 }, { name: "Mándy Iván", died: 1995 }, { name: "Janikovszky Éva", died: 2003 },
  { name: "Lázár Ervin", died: 2006 }, { name: "Szabó Magda", died: 2007 }, { name: "Juhász Ferenc", died: 2015 }, { name: "Csoóri Sándor", died: 2016 },
  { name: "Kányádi Sándor", died: 2018, alias: "Kányádi" }, { name: "Csukás István", died: 2020 },
  { name: "Hans Christian Andersen", died: 1875, alias: "Andersen" }, { name: "William Shakespeare", died: 1616, alias: "Shakespeare" },
  { name: "Oscar Wilde", died: 1900 },
];

const AUTHOR_BY_KEY = new Map<string, { name: string; died: number }>();
for (const a of AUTHORS) {
  AUTHOR_BY_KEY.set(normalizeQuoteText(a.name), a);
  if (a.alias) AUTHOR_BY_KEY.set(normalizeQuoteText(a.alias), a);
}

/** The canonical (table) name of an author, or null when unknown. */
export function canonicalAuthor(name: string): string | null {
  return AUTHOR_BY_KEY.get(normalizeQuoteText(name))?.name ?? null;
}

/** Copyright status (Szjt. 31. § (1)): public from Jan 1 of death year + 71. Unknown author → `unknown` (never downloaded). */
export function publicDomainStatus(author: string, year = new Date().getFullYear()): { status: "public" | "protected" | "unknown"; deathYear?: number; publicFrom?: number } {
  const entry = AUTHOR_BY_KEY.get(normalizeQuoteText(author));
  if (!entry) return { status: "unknown" };
  const publicFrom = entry.died + 71;
  return { status: year >= publicFrom ? "public" : "protected", deathYear: entry.died, publicFrom };
}

/** Normalized work key (author|title) — accents kept, case and punctuation dropped. */
export const workKey = (w: WorkRef) => `${normalizeQuoteText(w.author)}|${normalizeQuoteText(w.title)}`;

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
const AUTHOR_ALT = [...AUTHOR_BY_KEY.values()].flatMap((a) => [a.name, AUTHORS.find((x) => x.name === a.name)?.alias].filter((x): x is string => !!x))
  .filter((v, i, all) => all.indexOf(v) === i).sort((a, b) => b.length - a.length).map(escapeRegex).join("|");
/** „Author: Title” (the title stops at sentence punctuation, quotes and brackets; a lookahead, so a following author still matches). */
const AUTHOR_COLON_TITLE = new RegExp(`(?<!\\p{L})(${AUTHOR_ALT})\\s*:\\s*[„"“]?(?=(\\p{Lu}[^\\n.;!?:„”"“()\\[\\]]{0,80}))`, "gu");
/** „Title (Author)”. */
const TITLE_PAREN_AUTHOR = new RegExp(`(\\p{Lu}[^\\n.;!?:„”"“()\\[\\]]{0,80}?)\\s*\\(\\s*(${AUTHOR_ALT})\\s*\\)`, "gu");
const AUTHOR_INSIDE = new RegExp(`(?:,|\\s+és|\\s+meg)?\\s+(?:${AUTHOR_ALT})(?!\\p{L})`, "u");

/**
 * Review #862: a title is sent to the public Wikisource search — text that looks like personal data (phone / ID number, e-mail,
 * URL) or is longer than any real title is never treated as a work title.
 */
const PRIVATE_LOOKING = /\d{5,}|\d[\d /-]{6,}\d|@|https?(?!\p{L})|www(?!\p{L})|:\/\//iu;
const TITLE_MAX_CHARS = 60;

/** Cleans a raw title capture: cut at a following author, a dash clause, „című …” or a comma; 1–8 words. */
function cleanTitle(raw: string): string | null {
  let t = raw;
  const other = AUTHOR_INSIDE.exec(t);
  if (other) t = t.slice(0, other.index);
  t = t.split(/\s+[–—-]\s+|\s+című(?!\p{L})|,\s/u)[0].replace(/[\s„”"“'’]+$/u, "").replace(/[^\p{L}\p{N}!?]+$/u, "").trim();
  const words = t.split(/\s+/u).filter(Boolean);
  return words.length >= 1 && words.length <= 8 && /^\p{Lu}/u.test(t) && !PRIVATE_LOOKING.test(t) && t.length <= TITLE_MAX_CHARS ? t : null;
}

/**
 * Works named in the lesson's displayed strings (and optional extra texts, e.g. the map's source text): „Author: Title” and
 * „Title (Author)” with authors from the curated table only. Most frequent first, deduplicated (with `count`), at most `NAMED_MAX`.
 */
export function namedWorkRefs(lesson: unknown, extra: ReadonlyArray<string> = []): WorkRef[] {
  const counts = new Map<string, { ref: WorkRef; n: number; first: number }>();
  let order = 0;
  const add = (authorRaw: string, titleRaw: string) => {
    const author = canonicalAuthor(authorRaw);
    const title = cleanTitle(titleRaw);
    if (!author || !title) return;
    const key = workKey({ author, title });
    const seen = counts.get(key);
    if (seen) seen.n += 1;
    else counts.set(key, { ref: { author, title }, n: 1, first: order++ });
  };
  for (const text of [...lessonStrings(lesson).map((s) => s.text), ...extra]) {
    for (const m of text.matchAll(AUTHOR_COLON_TITLE)) add(m[1], m[2]);
    for (const m of text.matchAll(TITLE_PAREN_AUTHOR)) add(m[2], m[1]);
  }
  return [...counts.values()].sort((a, b) => b.n - a.n || a.first - b.first).slice(0, NAMED_MAX).map((c) => ({ ...c.ref, count: c.n }));
}

/**
 * Works not yet covered by the given texts. A title already known under ANOTHER author is a deliberately wrong "who wrote it" pair
 * when that author's pair is named more often (or is not named at all — e.g. the lesson's own corpus work); named equally often,
 * the two are distinct same-title works and both are fetched (review #862).
 */
export function missingWorks(refs: ReadonlyArray<WorkRef>, have: ReadonlyArray<AuthenticText>): WorkRef[] {
  const known = have.filter((t) => t.author).map((t) => ({ title: normalizeQuoteText(t.title), author: normalizeQuoteText(t.author!) }));
  const countOf = (author: string, title: string) => refs.find((r) => normalizeQuoteText(r.author) === author && normalizeQuoteText(r.title) === title)?.count ?? 1;
  const named = (author: string, title: string) => refs.some((r) => normalizeQuoteText(r.author) === author && normalizeQuoteText(r.title) === title);
  return refs.filter((r) => {
    const title = normalizeQuoteText(r.title), author = normalizeQuoteText(r.author);
    return !known.some((k) => k.title === title && (k.author === author || !named(k.author, title) || countOf(k.author, title) > (r.count ?? 1)));
  });
}

/** Removes nested `{{…}}` templates. */
function stripTemplates(s: string): string {
  let prev: string;
  let out = s;
  do { prev = out; out = out.replace(/\{\{[^{}]*\}\}/gu, ""); } while (out !== prev);
  return out;
}

/** Inline wiki markup → plain text (links, bold/italic, tags, entities). */
function inlinePlain(s: string): string {
  return stripTemplates(s)
    .replace(/<!--[\s\S]*?-->/gu, "").replace(/<ref[^>]*\/>/giu, "").replace(/<ref[^>]*>[\s\S]*?<\/ref\s*>/giu, "")
    .replace(/<br\s*\/?>/giu, " ").replace(/<[^>]+>/gu, "")
    .replace(/\[\[(?:Kategória|Category|Fájl|File|Kép|Image):[^\]]*\]\]/giu, "")
    .replace(/\[\[[^\]|]*\|([^\]]*)\]\]/gu, "$1").replace(/\[\[([^\]]*)\]\]/gu, "$1").replace(/\[https?:\/\/\S+\s+([^\]]*)\]/gu, "$1")
    .replace(/'{2,}/gu, "").replace(/&nbsp;/gu, " ").replace(/&amp;/gu, "&");
}

/** Wikisource page text: the `<poem>` blocks (stanza breaks kept), otherwise the body without header and markup. */
export function wikitextToPlain(wikitext: string): string {
  const poems = [...wikitext.matchAll(/<poem[^>]*>([\s\S]*?)<\/poem\s*>/giu)].map((m) => m[1]);
  const body = poems.length ? poems.join("\n\n") : stripTemplates(wikitext);
  return body.replace(/\r\n/gu, "\n").split("\n").map((line) => inlinePlain(line).replace(/[ \t]+/gu, " ").trim()).join("\n")
    .replace(/\n{3,}/gu, "\n\n").trim();
}

/** The `{{fej …}}` header fields of a wikisource page (lower-case keys, plain values). */
export function wikisourceHeader(wikitext: string): Record<string, string> {
  const start = wikitext.search(/\{\{\s*fej\b/iu);
  if (start < 0) return {};
  let depth = 0, end = -1;
  for (let i = start; i < wikitext.length - 1; i++) {
    if (wikitext.startsWith("{{", i)) { depth += 1; i += 1; } else if (wikitext.startsWith("}}", i)) { depth -= 1; i += 1; if (depth === 0) { end = i; break; } }
  }
  const inner = wikitext.slice(start + 2, end > 0 ? end - 1 : undefined);
  const fields: Record<string, string> = {};
  for (const line of inner.split(/\r?\n/u)) {
    const m = /^\s*\|\s*([^=|]+?)\s*=\s*(.*)$/u.exec(line);
    if (m) fields[m[1].toLowerCase()] = inlinePlain(m[2]).replace(/\s+/gu, " ").trim();
  }
  return fields;
}

const pageUrl = (title: string) => WIKISOURCE_PAGE + title.split("/").map((seg) => encodeURIComponent(seg.replace(/ /gu, "_"))).join("/");
const phraseIn = (hay: string, needle: string) => !!needle && ` ${hay} `.includes(` ${needle} `);

/** Does this wikisource page hold the requested work (author as `szerző`, title as `cím` or inside `szakasz`)? */
function pageMatches(content: string, work: WorkRef): { translator?: string } | null {
  const head = wikisourceHeader(content);
  const author = canonicalAuthor(head["szerző"] ?? "") ?? head["szerző"] ?? "";
  if (normalizeQuoteText(author) !== normalizeQuoteText(work.author)) return null;
  const title = normalizeQuoteText(work.title);
  if (normalizeQuoteText(head["cím"] ?? "") !== title && !phraseIn(normalizeQuoteText(head["szakasz"] ?? ""), title)) return null;
  const translator = head["fordító"]?.trim();
  return translator ? { translator } : {};
}

type PagesQuery = { query?: { pages?: Array<{ title?: string; missing?: boolean; revisions?: Array<{ slots?: { main?: { content?: string } } }> }>;
  normalized?: Array<{ from: string; to: string }>; redirects?: Array<{ from: string; to: string }> } };

/** Batched page contents (≤ 50 titles per request), keyed by the REQUESTED title (normalization and redirects resolved). */
async function fetchPages(api: WikiApi, titles: ReadonlyArray<string>, signal?: AbortSignal): Promise<Map<string, { title: string; content: string }>> {
  const out = new Map<string, { title: string; content: string }>();
  const unique = [...new Set(titles)];
  for (let i = 0; i < unique.length; i += 50) {
    signal?.throwIfAborted();
    const chunk = unique.slice(i, i + 50);
    const res = await api({ action: "query", prop: "revisions", rvprop: "content", rvslots: "main", redirects: "1", titles: chunk.join("|"), format: "json", formatversion: "2", maxlag: "5" }, signal) as PagesQuery;
    const q = res.query ?? {};
    const norm = new Map((q.normalized ?? []).map((n) => [n.from, n.to]));
    const redir = new Map((q.redirects ?? []).map((n) => [n.from, n.to]));
    const byTitle = new Map((q.pages ?? []).filter((p) => !p.missing && p.title).map((p) => [p.title!, p.revisions?.[0]?.slots?.main?.content ?? ""]));
    for (const requested of chunk) {
      const n = norm.get(requested) ?? requested;
      const final = redir.get(n) ?? n;
      const content = byTitle.get(final);
      if (content) out.set(requested, { title: final, content });
    }
  }
  return out;
}

/** hu.wikisource provider: exact titles and „Title (Author)” in one batch, then ≤ 6 searches and one batch of the hits. */
export function wikisourceProvider(api: WikiApi): TextProvider {
  return {
    name: "hu.wikisource.org",
    trusted: true,
    async fetchWorks(works, opts = {}) {
      const results = new Map<string, ProviderResult>();
      const year = opts.year ?? new Date().getFullYear();
      const signal = opts.signal;
      /** A page is final for a work when it matches (author + title): the text, or why it cannot be used. */
      const accept = (work: WorkRef, page: { title: string; content: string } | undefined): boolean => {
        if (!page) return false;
        const match = pageMatches(page.content, work);
        if (!match) return false;
        // Review #862: the translator's copyright status is checked BEFORE the text is extracted — a protected / unknown
        // translation never becomes a hit (it is neither parsed, returned, stored nor cached).
        if (match.translator && publicDomainStatus(match.translator, year).status !== "public") {
          results.set(workKey(work), { error: "protected", detail: `fordító: ${match.translator}` });
          return true;
        }
        const text = wikitextToPlain(page.content);
        if (!text) return false;
        // Review #862: never truncated — a cut text would make a late, authentic quote fail; the owner gets the reason instead.
        if (text.length > AUTHENTIC_TEXT_MAX_CHARS) {
          results.set(workKey(work), { error: "too_long", detail: `${text.length} karakter > ${AUTHENTIC_TEXT_MAX_CHARS}` });
          return true;
        }
        results.set(workKey(work), { author: work.author, title: work.title, text, source: pageUrl(page.title), ...match });
        return true;
      };
      try {
        const direct = await fetchPages(api, works.flatMap((w) => [w.title, `${w.title} (${w.author})`]), signal);
        const open = works.filter((w) => !accept(w, direct.get(`${w.title} (${w.author})`)) && !accept(w, direct.get(w.title)));
        // A title already found for a MORE OFTEN named other author, or a non-dominant pair, is a deliberately wrong pairing — no
        // search for it; a same-title work named as often is a distinct work and is searched (IDEZET-KAPU-TOBB-MU, PRRT_…BRbrC).
        const resolved = works.filter((w) => results.has(workKey(w)));
        const outranked = (w: WorkRef) => resolved.some((r) => normalizeQuoteText(r.title) === normalizeQuoteText(w.title) && (r.count ?? 1) > (w.count ?? 1));
        const toSearch = open.filter((w) => !outranked(w) && opts.searchable?.(w) !== false);
        const hitsByWork = new Map<string, string[]>();
        for (const w of toSearch.slice(0, MAX_SEARCHES)) {
          signal?.throwIfAborted();
          const res = await api({ action: "query", list: "search", srsearch: `"${w.title}" ${w.author}`, srnamespace: "0", srlimit: "5", format: "json", formatversion: "2", maxlag: "5" }, signal) as { query?: { search?: Array<{ title?: string }> } };
          hitsByWork.set(workKey(w), (res.query?.search ?? []).map((h) => h.title).filter((t): t is string => !!t));
        }
        // Review #862: eligible works over the search budget were never searched — `capped`, not `not_found`.
        const capped = new Set(toSearch.slice(MAX_SEARCHES).map(workKey));
        const hitTitles = [...hitsByWork.values()].flat();
        const hitPages = hitTitles.length ? await fetchPages(api, hitTitles, signal) : new Map<string, { title: string; content: string }>();
        for (const w of open) {
          if (capped.has(workKey(w))) results.set(workKey(w), { error: "capped", detail: `keresési korlát: ${MAX_SEARCHES}` });
          else if (!(hitsByWork.get(workKey(w)) ?? []).some((t) => accept(w, hitPages.get(t)))) results.set(workKey(w), { error: "not_found" });
        }
      } catch (error) {
        const detail = error instanceof Error ? error.message.slice(0, 200) : String(error);
        for (const w of works) if (!results.has(workKey(w))) results.set(workKey(w), { error: "network", detail });
      }
      return results;
    },
  };
}

/** Live MediaWiki API client (GET, identifying User-Agent, 15 s timeout or the caller's abort; HTTP / API error → throw). */
export function liveWikiApi(fetchImpl: typeof fetch = fetch, timeoutMs = 15_000): WikiApi {
  return async (params, signal) => {
    const timeout = AbortSignal.timeout(timeoutMs);
    const res = await fetchImpl(`${WIKISOURCE_API}?${new URLSearchParams(params).toString()}`, {
      headers: { "User-Agent": WIKISOURCE_USER_AGENT, "Api-User-Agent": WIKISOURCE_USER_AGENT, Accept: "application/json" },
      // Review #862: the caller's deadline also cancels the in-flight request.
      signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`.trim());
    const json = await res.json() as { error?: { code?: string; info?: string } };
    if (json?.error) throw new Error(`API ${json.error.code ?? "error"}: ${json.error.info ?? ""}`.trim());
    return json;
  };
}

/** Two texts agree: equal after normalization, or the shorter is contained in the longer with ≥ 95% length. */
export function textsAgree(a: string, b: string): boolean {
  const na = normalizeQuoteText(a), nb = normalizeQuoteText(b);
  if (na === nb) return !!na;
  const [short, long] = na.length <= nb.length ? [na, nb] : [nb, na];
  return !!short && long.includes(short) && short.length / long.length >= 0.95;
}

/** In-process cache shared by the live fetcher (bounded). */
export const defaultAuthenticCache = new Map<string, AuthenticText>();
const CACHE_MAX = 200;

/**
 * Fetches the authentic text of the given works: public-domain check first (no request for protected / unknown authors), then all
 * providers; a text is used only when ≥ 2 providers agree, or a single TRUSTED provider matches author + title exactly.
 */
export async function fetchAuthenticTexts(works: ReadonlyArray<WorkRef>, opts: { providers: ReadonlyArray<TextProvider>; year?: number; cache?: Map<string, AuthenticText>; deadlineMs?: number }): Promise<FetchOutcome> {
  const year = opts.year ?? new Date().getFullYear();
  const texts: AuthenticText[] = [];
  const skipped: FetchSkip[] = [];
  let toFetch: WorkRef[] = [];
  const seen = new Set<string>();
  // The dominant (most often named) author of each title, over ALL named pairs (protected ones included).
  const topCount = new Map<string, number>();
  for (const w of works) topCount.set(normalizeQuoteText(w.title), Math.max(topCount.get(normalizeQuoteText(w.title)) ?? 0, w.count ?? 1));
  const searchable = (w: WorkRef) => (w.count ?? 1) >= (topCount.get(normalizeQuoteText(w.title)) ?? 0);
  for (const raw of works) {
    const work: WorkRef = { author: canonicalAuthor(raw.author) ?? raw.author, title: raw.title.trim(), ...(raw.count ? { count: raw.count } : {}) };
    const key = workKey(work);
    if (seen.has(key)) continue;
    seen.add(key);
    const st = publicDomainStatus(work.author, year);
    if (st.status === "unknown") { skipped.push({ work, reason: "unknown_author" }); continue; }
    if (st.status === "protected") { skipped.push({ work, reason: "protected", deathYear: st.deathYear, publicFrom: st.publicFrom }); continue; }
    const cached = opts.cache?.get(key);
    if (cached) texts.push(cached);
    else toFetch.push(work);
  }
  if (!toFetch.length) return { texts, skipped };
  toFetch = toFetch.sort((a, b) => (b.count ?? 1) - (a.count ?? 1));
  // Review #862: works over the per-run limit are reported, not silently dropped.
  for (const work of toFetch.slice(MAX_WORKS)) skipped.push({ work, reason: "capped", detail: `futásonkénti korlát: ${MAX_WORKS} mű` });
  toFetch = toFetch.slice(0, MAX_WORKS);
  const networkMap = (detail: string) => new Map<string, ProviderResult>(toFetch.map((w) => [workKey(w), { error: "network", detail }]));
  // Total deadline per provider: a hanging source must not hold the gate (sequential requests × per-request timeout); at the
  // deadline the provider's signal is aborted, so its in-flight and further requests stop too (review #862).
  const deadlineMs = opts.deadlineMs ?? FETCH_DEADLINE_MS;
  const answers = await Promise.all(opts.providers.map(async (p) => {
    const ctrl = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<Map<string, ProviderResult>>((resolve) => {
      timer = setTimeout(() => { ctrl.abort(new Error(`időtúllépés (${deadlineMs} ms)`)); resolve(networkMap(`időtúllépés (${deadlineMs} ms)`)); }, deadlineMs);
    });
    try {
      return await Promise.race([p.fetchWorks(toFetch, { searchable, year, signal: ctrl.signal }).catch((error: unknown) => networkMap(error instanceof Error ? error.message.slice(0, 200) : String(error))), deadline]);
    } finally {
      clearTimeout(timer);
    }
  }));
  for (const work of toFetch) {
    const key = workKey(work);
    const all = opts.providers.map((p, i) => ({ p, r: answers[i].get(key) }));
    const hits = all.filter((x): x is { p: TextProvider; r: ProviderHit } => !!x.r && "text" in x.r && workKey(x.r) === key && !!x.r.text.trim());
    if (!hits.length) {
      // The most telling provider error wins: a definite reason (protected translation, too long, capped) over a network error over not found.
      const errors = all.map((x) => x.r).filter((r): r is Extract<ProviderResult, { error: string }> => !!r && "error" in r);
      const pick = (["protected", "too_long", "capped", "network"] as const).map((e) => errors.find((r) => r.error === e)).find(Boolean);
      skipped.push({ work, reason: pick?.error ?? "not_found", ...(pick?.detail ? { detail: pick.detail } : {}) });
      continue;
    }
    // A translation is a separate work: the translator must be public domain too.
    const lawful = hits.filter((h) => !h.r.translator || publicDomainStatus(h.r.translator, year).status === "public");
    if (!lawful.length) { skipped.push({ work, reason: "protected", detail: `fordító: ${hits[0].r.translator}` }); continue; }
    if (lawful.some((h) => !textsAgree(lawful[0].r.text, h.r.text))) { skipped.push({ work, reason: "mismatch" }); continue; }
    if (lawful.length === 1 && !lawful[0].p.trusted) { skipped.push({ work, reason: "unverified" }); continue; }
    const text: AuthenticText = { title: work.title, author: work.author, text: lawful[0].r.text, source: lawful.map((h) => h.r.source).join(" ; "), origin: "fetched" };
    texts.push(text);
    if (opts.cache) {
      if (opts.cache.size >= CACHE_MAX) opts.cache.delete(opts.cache.keys().next().value!);
      opts.cache.set(key, text);
    }
  }
  return { texts, skipped };
}

const workLabel = (w: WorkRef) => `${w.author}: ${w.title}`;

/** Owner-readable reasons per work (empty when nothing was attempted). */
export function authenticFetchNote(outcome: FetchOutcome): string {
  if (!outcome.skipped.length) return "";
  const group = (reason: SkipReason) => outcome.skipped.filter((s) => s.reason === reason);
  const parts: string[] = [];
  const protectedWorks = group("protected");
  if (protectedWorks.length) {
    parts.push(`védett mű, a teljes szöveg nem tölthető le: ${protectedWorks.map((s) => `${workLabel(s.work)}${s.deathYear ? ` (†${s.deathYear}, közkincs ${s.publicFrom}-tól)` : s.detail ? ` (${s.detail})` : ""}`).join(", ")} — rövid, forrásmegjelölt részlet a „Hiteles műszöveg” mezőben csatolható (Szjt. 34. §)`);
  }
  const list = (reason: SkipReason, label: string) => { const g = group(reason); if (g.length) parts.push(`${label}: ${g.map((s) => workLabel(s.work)).join(", ")}`); };
  list("unknown_author", "ismeretlen szerzői jogállás (nincs a szerzőtáblában), nem töltöttük le");
  list("not_found", "nem található a közkincs-forrásban (hu.wikisource)");
  list("mismatch", "a források szövege eltér, nem hiteles");
  list("unverified", "csak nem megbízható forrásban található");
  list("network", "hálózati hiba a letöltéskor (a folytatás újrapróbálja)");
  list("too_long", "a közkincs-forrás szövege túl hosszú az ellenőrzéshez (nem vágjuk le, mert a késői idézet hamisan bukna)");
  list("capped", `nem került sorra a futásonkénti korlát miatt (legfeljebb ${MAX_WORKS} mű, ${MAX_SEARCHES} keresés) — a folytatás újrapróbálja`);
  return `Automatikus műszöveg-beszerzés: ${parts.join("; ")}.`;
}

/** Attribution note for the fetched texts (shown to the owner as a quality note). */
export function authenticFetchedNote(texts: ReadonlyArray<AuthenticText>): string {
  return `Hiteles műszöveg automatikusan beszerezve (közkincs): ${texts.map((t) => `${t.author ? `${t.author}: ` : ""}${t.title} — forrás: ${t.source ?? "?"}`).join("; ")}.`;
}

/** The fetched texts stored on a job output (continuation): well-formed entries only. */
export function storedFetchedTexts(raw: unknown): AuthenticText[] {
  if (!Array.isArray(raw)) return [];
  // Review #862: an oversize stored text is dropped, never cut (a cut text would fail a late, authentic quote).
  return raw.filter((t): t is Record<string, unknown> => !!t && typeof t === "object" && typeof (t as { text?: unknown }).text === "string" && typeof (t as { title?: unknown }).title === "string"
    && (t as { text: string }).text.length <= AUTHENTIC_TEXT_MAX_CHARS)
    .map((t) => ({ title: String(t.title), text: String(t.text), origin: "fetched" as const,
      ...(typeof t.author === "string" ? { author: t.author } : {}), ...(typeof t.source === "string" ? { source: t.source } : {}) }));
}

/** Automatic fetching switch: on unless `STUDIO_AUTHENTIC_AUTOFETCH=off` (owner instruction #340, 2026-12-06). */
export function authenticAutofetchEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.STUDIO_AUTHENTIC_AUTOFETCH?.trim().toLowerCase() !== "off";
}

/** The live fetcher used by the engine (`live.ts`). */
export function liveAuthenticFetcher(): (works: WorkRef[]) => Promise<FetchOutcome> {
  return (works) => fetchAuthenticTexts(works, { providers: [wikisourceProvider(liveWikiApi())], cache: defaultAuthenticCache });
}

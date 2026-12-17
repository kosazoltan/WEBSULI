import test from "node:test";
import assert from "node:assert/strict";
import recorded from "./fixtures/wikisource-hu.json";
import {
  authenticFetchNote, fetchAuthenticTexts, liveWikiApi, MAX_WORKS, missingWorks, namedWorkRefs, publicDomainStatus, storedFetchedTexts, WIKISOURCE_USER_AGENT,
  wikisourceProvider, wikitextToPlain, type FetchWorksOptions, type TextProvider, type WikiApi, type WorkRef,
} from "../server/studio/gates/authentic-fetch";
import { AUTHENTIC_TEXT_MAX_CHARS, quoteGate } from "../server/studio/gates/quote-gate";

/* IRODALOM-SZOVEG-AUTO-LETOLTES (docs/specs/2026-12-06-irodalom-szoveg-auto.md): the literary quote gate's authentic text is fetched
   automatically from a public-domain source (hu.wikisource, recorded responses — public-domain works only), with attribution. */

const PAGES = (recorded as { pages: Record<string, string> }).pages;
const SEARCH = (recorded as { search: Record<string, string[]> }).search;

/** Mocked MediaWiki API built from the recorded responses; every call is logged. */
function mockApi(extraSearch: Record<string, string[]> = {}, fail?: Error) {
  const calls: Array<Record<string, string>> = [];
  const api: WikiApi = async (params) => {
    calls.push(params);
    if (fail) throw fail;
    if (params.list === "search") return { query: { search: (extraSearch[params.srsearch] ?? SEARCH[params.srsearch] ?? []).map((title) => ({ ns: 0, title })) } };
    if (params.prop === "revisions") {
      const titles = params.titles.split("|");
      return { batchcomplete: true, query: { pages: titles.map((title) => (PAGES[title] ? { ns: 0, title, revisions: [{ slots: { main: { content: PAGES[title] } } }] } : { ns: 0, title, missing: true })) } };
    }
    throw new Error(`unexpected API call ${JSON.stringify(params)}`);
  };
  return { api, calls };
}

const PETOFI_ESTEM: WorkRef = { author: "Petőfi Sándor", title: "Egy estém otthon" };
const PETOFI_MAGYAR: WorkRef = { author: "Petőfi Sándor", title: "Magyar vagyok" };
const ARANY_REGE: WorkRef = { author: "Arany János", title: "Rege a csodaszarvasról" };
const WEORES_CINKE: WorkRef = { author: "Weöres Sándor", title: "Ó ha cinke volnék" };

test("namedWorkRefs: 'Author: Title' and 'Title (Author)' with known authors only — short alias, trailing clause and dash cut", () => {
  const lesson = { sections: [{ blocks: [
    { kind: "explain", text: "Petőfi Sándor: Egy estém otthon és Arany János: Családi kör című versében a család ül együtt." },
    { kind: "explain", text: "Arany János: Rege a csodaszarvasról – keresd benne a mondai elemeket. Petőfi: Füstbement terv." },
    { kind: "explain", text: "Weöres Sándor: Ó ha cinke volnék. Kiss Pista: Kitalált cím. Magyar vagyok (Petőfi Sándor)" },
    { kind: "explain", text: "Petőfi Sándor: Egy estém otthon — ismét." },
  ] }] };
  const refs = namedWorkRefs(lesson);
  const has = (author: string, title: string) => refs.some((r) => r.author === author && r.title === title);
  assert.ok(has("Petőfi Sándor", "Egy estém otthon"), JSON.stringify(refs));
  assert.ok(has("Arany János", "Családi kör"), JSON.stringify(refs));
  assert.ok(has("Arany János", "Rege a csodaszarvasról"), JSON.stringify(refs));
  assert.ok(has("Petőfi Sándor", "Füstbement terv"), JSON.stringify(refs));
  assert.ok(has("Weöres Sándor", "Ó ha cinke volnék"), JSON.stringify(refs));
  assert.ok(has("Petőfi Sándor", "Magyar vagyok"), JSON.stringify(refs));
  assert.ok(!refs.some((r) => /Kiss|Kitalált/u.test(`${r.author} ${r.title}`)), "unknown authors are ignored");
  assert.equal(refs[0].title, "Egy estém otthon", "most frequent first");
  assert.equal(refs.filter((r) => r.title === "Egy estém otthon").length, 1, "deduplicated");
});

test("namedWorkRefs: extra source text is scanned too; the cap limits the number of works", () => {
  const refs = namedWorkRefs({ title: "Mesék és mondák" }, ["Arany János: Rege a csodaszarvasról\nmonda fogalma"]);
  assert.deepEqual(refs.map((r) => ({ author: r.author, title: r.title })), [ARANY_REGE]);
  const many = Array.from({ length: 30 }, (_, i) => `Petőfi Sándor: Vers ${String.fromCharCode(65 + i)}cím`).join(". ");
  assert.equal(namedWorkRefs({ text: many }).length, 24);
});

test("namedWorkRefs: each ref carries its count (wrong-pair exercises name the same title with other authors less often)", () => {
  const text = "Arany János: Családi kör. Arany János: Családi kör. Petőfi Sándor: Családi kör.";
  assert.deepEqual(namedWorkRefs({ text }).map((r) => [r.author, r.title, r.count]), [["Arany János", "Családi kör", 2], ["Petőfi Sándor", "Családi kör", 1]]);
});

test("wikisourceProvider: a title already resolved for a MORE OFTEN named author is not searched again (deliberately wrong pair)", async () => {
  const { api, calls } = mockApi();
  const results = await wikisourceProvider(api).fetchWorks([{ author: "Arany János", title: "Családi kör", count: 2 }, { author: "Petőfi Sándor", title: "Családi kör", count: 1 }]);
  assert.ok("text" in (results.get("arany jános|családi kör") ?? {}));
  assert.deepEqual(results.get("petőfi sándor|családi kör"), { error: "not_found" });
  assert.equal(calls.filter((c) => c.list === "search").length, 0, JSON.stringify(calls));
});

test("fetchAuthenticTexts: only the dominant author of a title is searched (a protected dominant pair blocks the wrong public pairs)", async () => {
  const { api, calls } = mockApi();
  const outcome = await fetchAuthenticTexts([
    { ...WEORES_CINKE, count: 7 }, { author: "Arany János", title: "Ó ha cinke volnék", count: 3 }, { ...ARANY_REGE, count: 1 },
  ], { providers: [wikisourceProvider(api)], year: 2026 });
  assert.deepEqual(calls.filter((c) => c.list === "search").map((c) => c.srsearch), ["\"Rege a csodaszarvasról\" Arany János"]);
  assert.deepEqual(outcome.texts.map((t) => t.title), ["Rege a csodaszarvasról"]);
  assert.deepEqual(outcome.skipped.map((s) => [s.work.author, s.reason]), [["Weöres Sándor", "protected"], ["Arany János", "not_found"]]);
});

test("fetchAuthenticTexts: at most MAX_WORKS public works are requested, the most frequent first", async () => {
  const p = fakeProvider("ws", true, ESTEM_TEXT);
  let asked: WorkRef[] = [];
  const spy: TextProvider = { name: "spy", trusted: true, async fetchWorks(works) { asked = works; return p.fetchWorks(works); } };
  const works = Array.from({ length: 20 }, (_, i) => ({ author: "Petőfi Sándor", title: `Vers ${i}`, count: i }));
  await fetchAuthenticTexts(works, { providers: [spy], year: 2026 });
  assert.equal(asked.length, MAX_WORKS);
  assert.equal(asked[0].title, "Vers 19");
});

test("publicDomainStatus: Szjt. 31. § — public from Jan 1 of death year + 71; protected and unknown authors", () => {
  assert.deepEqual(publicDomainStatus("Petőfi Sándor", 2026), { status: "public", deathYear: 1849, publicFrom: 1920 });
  assert.equal(publicDomainStatus("József Attila", 2007).status, "protected");
  assert.equal(publicDomainStatus("József Attila", 2008).status, "public");
  assert.equal(publicDomainStatus("Radnóti Miklós", 2015).status, "public");
  assert.deepEqual(publicDomainStatus("Weöres Sándor", 2026), { status: "protected", deathYear: 1989, publicFrom: 2060 });
  assert.equal(publicDomainStatus("Kányádi Sándor", 2026).status, "protected");
  assert.equal(publicDomainStatus("petőfi", 2026).status, "public", "short alias, case-insensitive");
  assert.deepEqual(publicDomainStatus("Kiss Pista", 2026), { status: "unknown" });
});

test("wikitextToPlain: <poem> blocks with stanza breaks, no wiki markup", () => {
  const plain = wikitextToPlain(PAGES["Buda halála/Hatodik ének"]);
  assert.ok(plain.startsWith("Száll a madár, ágrul ágra,\nSzáll az ének, szájrul szájra;"), plain.slice(0, 120));
  assert.ok(!/''|\{\{|\}\}|\[\[|<poem|<\/poem/u.test(plain), "markup stripped");
  assert.ok(/\n\n/u.test(plain), "stanza breaks kept");
  const estem = wikitextToPlain(PAGES["Egy estém otthon"]);
  assert.ok(estem.startsWith("Borozgatánk apámmal;\nIvott a jó öreg,"));
  assert.ok(!estem.includes("Kategória"));
});

test("wikisourceProvider: exact page, disambiguated 'Title (Author)' page and a section ('szakasz') match — batched, attributed", async () => {
  const { api, calls } = mockApi();
  const results = await wikisourceProvider(api).fetchWorks([PETOFI_ESTEM, PETOFI_MAGYAR, ARANY_REGE]);
  const estem = results.get("petőfi sándor|egy estém otthon");
  assert.ok(estem && "text" in estem, JSON.stringify(estem));
  assert.ok(estem.text.startsWith("Borozgatánk apámmal;"));
  assert.equal(estem.source, "https://hu.wikisource.org/wiki/Egy_est%C3%A9m_otthon");
  const magyar = results.get("petőfi sándor|magyar vagyok");
  assert.ok(magyar && "text" in magyar, JSON.stringify(magyar));
  assert.equal(magyar.source, "https://hu.wikisource.org/wiki/Magyar_vagyok_(Pet%C5%91fi_S%C3%A1ndor)");
  assert.ok(magyar.text.startsWith("Magyar vagyok. Legszebb ország hazám"), magyar.text.slice(0, 60));
  const rege = results.get("arany jános|rege a csodaszarvasról");
  assert.ok(rege && "text" in rege, JSON.stringify(rege));
  assert.ok(rege.text.includes("Száll a madár, ágrul ágra"));
  assert.equal(rege.source, "https://hu.wikisource.org/wiki/Buda_hal%C3%A1la/Hatodik_%C3%A9nek");
  assert.ok(calls.length <= 3, `batched requests: ${calls.length}`);
  assert.ok(calls.every((c) => c.format === "json" && c.maxlag), "API etiquette params");
});

test("wikisourceProvider: a translation (other author, our author only as translator) is NOT accepted; missing work → not_found", async () => {
  const { api } = mockApi({ "\"Szerenád\" Kosztolányi Dezső": ["Szerenád (Zöldelt a...)"], "\"Nincs ilyen vers\" Petőfi Sándor": [] });
  const results = await wikisourceProvider(api).fetchWorks([{ author: "Kosztolányi Dezső", title: "Szerenád" }, { author: "Petőfi Sándor", title: "Nincs ilyen vers" }]);
  assert.deepEqual(results.get("kosztolányi dezső|szerenád"), { error: "not_found" });
  assert.deepEqual(results.get("petőfi sándor|nincs ilyen vers"), { error: "not_found" });
});

test("wikisourceProvider: network error / HTTP 429 → every work 'network' (no throw)", async () => {
  const { api } = mockApi({}, new Error("HTTP 429 Too Many Requests"));
  const results = await wikisourceProvider(api).fetchWorks([PETOFI_ESTEM]);
  const r = results.get("petőfi sándor|egy estém otthon");
  assert.ok(r && "error" in r && r.error === "network", JSON.stringify(r));
});

test("fetchAuthenticTexts: public-domain work from the trusted source → origin 'fetched' with attribution; the gate verifies its quotes", async () => {
  const { api } = mockApi();
  const outcome = await fetchAuthenticTexts([PETOFI_ESTEM], { providers: [wikisourceProvider(api)], year: 2026 });
  assert.equal(outcome.texts.length, 1);
  const [t] = outcome.texts;
  assert.deepEqual([t.author, t.title, t.origin, t.source], ["Petőfi Sándor", "Egy estém otthon", "fetched", "https://hu.wikisource.org/wiki/Egy_est%C3%A9m_otthon"]);
  assert.deepEqual(outcome.skipped, []);
  const lesson = { sections: [{ blocks: [{ kind: "explain", text: "A vers így kezdődik: „Borozgatánk apámmal; Ivott a jó öreg”. A költő később: „Ivott a jó apám, s a kedvemért kétszer”." }] }] };
  const verdict = quoteGate({ lesson, authentic: outcome.texts });
  assert.equal(verdict.metrics.verified, 1);
  assert.deepEqual(verdict.badQuotes.map((b) => b.quote), ["Ivott a jó apám, s a kedvemért kétszer"], "a non-verbatim quote is still flagged");
});

test("fetchAuthenticTexts: protected author → no HTTP call at all, reason 'protected'; unknown author → 'unknown_author'", async () => {
  const { api, calls } = mockApi();
  const outcome = await fetchAuthenticTexts([WEORES_CINKE, { author: "Kiss Pista", title: "Kitalált" }], { providers: [wikisourceProvider(api)], year: 2026 });
  assert.equal(calls.length, 0, "protected / unknown works are never downloaded");
  assert.deepEqual(outcome.texts, []);
  assert.deepEqual(outcome.skipped.map((s) => [s.work.author, s.reason]), [["Weöres Sándor", "protected"], ["Kiss Pista", "unknown_author"]]);
  assert.equal(outcome.skipped[0].publicFrom, 2060);
});

test("fetchAuthenticTexts: no hit → 'not_found'; network error → 'network'", async () => {
  const notFound = await fetchAuthenticTexts([{ author: "Petőfi Sándor", title: "Nincs ilyen vers" }], { providers: [wikisourceProvider(mockApi().api)], year: 2026 });
  assert.deepEqual(notFound.skipped.map((s) => s.reason), ["not_found"]);
  const down = await fetchAuthenticTexts([PETOFI_ESTEM], { providers: [wikisourceProvider(mockApi({}, new Error("fetch failed")).api)], year: 2026 });
  assert.deepEqual([down.texts.length, down.skipped.map((s) => s.reason)], [0, ["network"]]);
});

function fakeProvider(name: string, trusted: boolean, text: string, extra: Partial<{ author: string; title: string }> = {}): TextProvider & { calls: number } {
  const p = { name, trusted, calls: 0, async fetchWorks(works: WorkRef[]) {
    p.calls += 1;
    return new Map(works.map((w) => [`${w.author.toLowerCase()}|${w.title.toLowerCase()}`, { author: extra.author ?? w.author, title: extra.title ?? w.title, text, source: `https://${name}.example/${encodeURIComponent(w.title)}` }]));
  } };
  return p;
}
const ESTEM_TEXT = wikitextToPlain(PAGES["Egy estém otthon"]);

test("fetchAuthenticTexts: two sources agree (punctuation / case differ) → accepted, both attributed", async () => {
  const other = fakeProvider("mek", true, ESTEM_TEXT.replace(/;/gu, ",").toUpperCase());
  const outcome = await fetchAuthenticTexts([PETOFI_ESTEM], { providers: [wikisourceProvider(mockApi().api), other], year: 2026 });
  assert.equal(outcome.texts.length, 1);
  assert.match(outcome.texts[0].source ?? "", /hu\.wikisource\.org.*mek\.example/u);
});

test("fetchAuthenticTexts: two sources disagree → 'mismatch', nothing used", async () => {
  const other = fakeProvider("mek", true, ESTEM_TEXT.replace("Borozgatánk apámmal", "Beszélgettünk anyámmal"));
  const outcome = await fetchAuthenticTexts([PETOFI_ESTEM], { providers: [wikisourceProvider(mockApi().api), other], year: 2026 });
  assert.deepEqual([outcome.texts.length, outcome.skipped.map((s) => s.reason)], [0, ["mismatch"]]);
});

test("fetchAuthenticTexts: a single untrusted source is not enough; a result for another author/title is rejected", async () => {
  const untrusted = await fetchAuthenticTexts([PETOFI_ESTEM], { providers: [fakeProvider("blog", false, ESTEM_TEXT)], year: 2026 });
  assert.deepEqual(untrusted.skipped.map((s) => s.reason), ["unverified"]);
  const wrong = await fetchAuthenticTexts([PETOFI_ESTEM], { providers: [fakeProvider("ws2", true, ESTEM_TEXT, { title: "Egy estém a pusztán" })], year: 2026 });
  assert.deepEqual(wrong.skipped.map((s) => s.reason), ["not_found"]);
});

test("fetchAuthenticTexts: the cache serves a repeated request without a provider call", async () => {
  const cache = new Map();
  const p = fakeProvider("ws", true, ESTEM_TEXT);
  await fetchAuthenticTexts([PETOFI_ESTEM], { providers: [p], year: 2026, cache });
  const again = await fetchAuthenticTexts([PETOFI_ESTEM], { providers: [p], year: 2026, cache });
  assert.equal(p.calls, 1);
  assert.equal(again.texts.length, 1);
});

test("fetchAuthenticTexts: a hanging source is cut by the total deadline → 'network' (the gate never waits unbounded)", async () => {
  const hanging: TextProvider = { name: "hang", trusted: true, fetchWorks: () => new Promise(() => {}) };
  const t0 = Date.now();
  const outcome = await fetchAuthenticTexts([PETOFI_ESTEM], { providers: [hanging], year: 2026, deadlineMs: 50 });
  assert.ok(Date.now() - t0 < 2000);
  assert.deepEqual([outcome.texts.length, outcome.skipped.map((s) => s.reason)], [0, ["network"]]);
});

test("missingWorks: works already covered by stored texts (normalized author + title) are not fetched again", () => {
  const stored = [{ title: "Egy estém otthon", author: "Petőfi Sándor", text: ESTEM_TEXT, origin: "fetched" as const }];
  assert.deepEqual(missingWorks([PETOFI_ESTEM, ARANY_REGE], stored), [ARANY_REGE]);
  assert.deepEqual(missingWorks([{ author: "Petőfi Sándor", title: "egy estém otthon!" }], stored), []);
  assert.deepEqual(missingWorks([{ author: "Arany János", title: "Egy estém otthon" }], stored), [], "the same title under another author is a wrong pair once the work is known");
});

test("authenticFetchNote: per-work reasons readable for the owner (protected with public-domain year, network, not found)", () => {
  const note = authenticFetchNote({ texts: [], skipped: [
    { work: WEORES_CINKE, reason: "protected", deathYear: 1989, publicFrom: 2060 },
    { work: PETOFI_ESTEM, reason: "network" },
    { work: { author: "Petőfi Sándor", title: "Nincs ilyen vers" }, reason: "not_found" },
  ] });
  assert.match(note, /Weöres Sándor: Ó ha cinke volnék/u);
  assert.match(note, /védett/u);
  assert.match(note, /2060/u);
  assert.match(note, /rövid, forrásmegjelölt részlet/u);
  assert.match(note, /hálózati hiba/u);
  assert.match(note, /nem található/u);
  assert.equal(authenticFetchNote({ texts: [], skipped: [] }), "", "nothing tried → no note");
});

test("WIKISOURCE_USER_AGENT identifies the client with a contact URL (Wikimedia API policy — an anonymous UA got HTTP 429)", () => {
  assert.match(WIKISOURCE_USER_AGENT, /^WebsuliStudio\/\d+(\.\d+)* \(https:\/\/[^;)]+;[^)]+\)/u);
});

/* Review #862 (PR IRODALOM-SZOVEG-AUTO): live client headers and cancellation, private-looking titles, translator status before the
   text is used, explicit caps, no silent truncation, same-title works of different authors. */
const header = (fields: Record<string, string>) => `{{fej\n${Object.entries(fields).map(([k, v]) => `| ${k} = ${v}`).join("\n")}\n}}\n`;
/** Mocked API over the recorded pages plus `extra` pages; `onCall` sees every call (and its signal). */
function pagesApi(extra: Record<string, string>, onCall?: (params: Record<string, string>, signal?: AbortSignal) => void) {
  const calls: Array<Record<string, string>> = [];
  const api: WikiApi = async (params, signal) => {
    calls.push(params);
    onCall?.(params, signal);
    if (params.list === "search") return { query: { search: (SEARCH[params.srsearch] ?? []).map((title) => ({ ns: 0, title })) } };
    const titles = params.titles.split("|");
    const page = (title: string) => extra[title] ?? PAGES[title];
    return { query: { pages: titles.map((title) => (page(title) ? { ns: 0, title, revisions: [{ slots: { main: { content: page(title) } } }] } : { ns: 0, title, missing: true })) } };
  };
  return { api, calls };
}

test("review #862: liveWikiApi sends the identifying User-Agent (and Api-User-Agent) on every real request", async () => {
  const seen: Array<{ url: string; init?: RequestInit }> = [];
  const fetchMock = (async (url: string | URL | Request, init?: RequestInit) => { seen.push({ url: String(url), init }); return new Response(JSON.stringify({ query: {} }), { status: 200 }); }) as typeof fetch;
  await liveWikiApi(fetchMock)({ action: "query", format: "json" });
  assert.equal(seen.length, 1);
  assert.match(seen[0].url, /^https:\/\/hu\.wikisource\.org\/w\/api\.php\?action=query&format=json$/u);
  const headers = new Headers(seen[0].init?.headers);
  assert.equal(headers.get("User-Agent"), WIKISOURCE_USER_AGENT);
  assert.equal(headers.get("Api-User-Agent"), WIKISOURCE_USER_AGENT);
});

test("review #862: liveWikiApi aborts the in-flight request when the caller's signal aborts (deadline cancellation)", async () => {
  let inner: AbortSignal | undefined;
  const fetchMock = ((_url: string | URL | Request, init?: RequestInit) => { inner = init?.signal ?? undefined; return new Promise<Response>(() => {}); }) as typeof fetch;
  const outer = new AbortController();
  void liveWikiApi(fetchMock)({ action: "query" }, outer.signal).catch(() => {});
  await new Promise((r) => setTimeout(r, 5));
  outer.abort(new Error("deadline"));
  assert.equal(inner?.aborted, true);
});

test("review #862: fetchAuthenticTexts aborts the provider's signal at the total deadline", async () => {
  let got: FetchWorksOptions | undefined;
  const hanging: TextProvider = { name: "hang", trusted: true, fetchWorks: (_w, opts) => { got = opts; return new Promise(() => {}); } };
  await fetchAuthenticTexts([PETOFI_ESTEM], { providers: [hanging], year: 2026, deadlineMs: 30 });
  assert.equal(got?.signal?.aborted, true);
});

test("review #862: wikisourceProvider stops issuing requests once the signal is aborted", async () => {
  const ctrl = new AbortController();
  const signals: Array<AbortSignal | undefined> = [];
  const { api, calls } = pagesApi({}, (_p, signal) => { signals.push(signal); ctrl.abort(new Error("deadline")); });
  const results = await wikisourceProvider(api).fetchWorks([ARANY_REGE], { signal: ctrl.signal });
  assert.equal(calls.length, 1, JSON.stringify(calls));
  assert.equal(signals[0], ctrl.signal, "the signal is handed to the API call");
  const r = results.get("arany jános|rege a csodaszarvasról");
  assert.ok(r && "error" in r && r.error === "network", JSON.stringify(r));
});

test("review #862: namedWorkRefs never turns private-looking text (phone number, e-mail, URL, long text) into a searchable title", () => {
  const text = [
    "Petőfi Sándor: Hívj fel a 06301234567 számon",
    "Arany János: Kovács Kati kati@example.com",
    "Petőfi Sándor: Https www példa hu oldal",
    "Arany János: Elküldtem Kovácsnénak Szombathelyre Bajcsy Zsilinszky utcába tegnapelőtt",
    "Petőfi Sándor: Egy estém otthon",
  ].join("\n");
  assert.deepEqual(namedWorkRefs({ text }).map((r) => r.title), ["Egy estém otthon"]);
});

test("review #862: a translation by a protected / unknown translator yields no text in the provider (status checked before use)", async () => {
  const body = "<poem>\nZöldelt a fa, a lomb alatt\nTe vártál rám a hold alatt\n\nMost hallgat már a dal, a szó\nA csend fölöttünk takaró\n</poem>";
  const { api } = pagesApi({
    "Szerenád": header({ "szerző": "Oscar Wilde", "fordító": "Weöres Sándor", "cím": "Szerenád" }) + body,
    "A hold": header({ "szerző": "Oscar Wilde", "fordító": "Kiss Pista", "cím": "A hold" }) + body,
  });
  const results = await wikisourceProvider(api).fetchWorks([{ author: "Oscar Wilde", title: "Szerenád" }, { author: "Oscar Wilde", title: "A hold" }], { year: 2026 });
  const protectedOne = results.get("oscar wilde|szerenád");
  assert.ok(protectedOne && "error" in protectedOne && protectedOne.error === "protected", JSON.stringify(protectedOne));
  assert.match(protectedOne.detail ?? "", /fordító: Weöres Sándor/u);
  const unknown = results.get("oscar wilde|a hold");
  assert.ok(unknown && "error" in unknown && unknown.error === "protected", JSON.stringify(unknown));
  const outcome = await fetchAuthenticTexts([{ author: "Oscar Wilde", title: "Szerenád" }], { providers: [wikisourceProvider(api)], year: 2026 });
  assert.deepEqual(outcome.skipped.map((s) => [s.reason, s.detail]), [["protected", "fordító: Weöres Sándor"]]);
});

test("review #862: works over MAX_WORKS and unsearched works over the search budget are reported as 'capped', not dropped / not_found", async () => {
  const p = fakeProvider("ws", true, ESTEM_TEXT);
  const works = Array.from({ length: 20 }, (_, i) => ({ author: "Petőfi Sándor", title: `Vers ${i}`, count: i }));
  const outcome = await fetchAuthenticTexts(works, { providers: [p], year: 2026 });
  assert.equal(outcome.texts.length, MAX_WORKS);
  assert.deepEqual(outcome.skipped.map((s) => s.reason), Array(20 - MAX_WORKS).fill("capped"));
  assert.match(authenticFetchNote(outcome), /korlát/u);
  const { api, calls } = pagesApi({});
  const eight = Array.from({ length: 8 }, (_, i) => ({ author: "Petőfi Sándor", title: `Nincs ilyen ${i}` }));
  const results = await wikisourceProvider(api).fetchWorks(eight);
  assert.equal(calls.filter((c) => c.list === "search").length, 6);
  assert.deepEqual(eight.map((w) => (results.get(`petőfi sándor|${w.title.toLowerCase()}`) as { error?: string }).error), [...Array(6).fill("not_found"), "capped", "capped"]);
});

test("review #862: a page longer than AUTHENTIC_TEXT_MAX_CHARS is not truncated (a late quote would falsely fail) — 'too_long'", async () => {
  const stanza = "Ez egy nagyon hosszú vers sora itt\nés még egy sor ugyanebből a versből\n\n";
  const long = header({ "szerző": "Petőfi Sándor", "cím": "Hosszú vers" }) + `<poem>\n${stanza.repeat(Math.ceil((AUTHENTIC_TEXT_MAX_CHARS + 1000) / stanza.length))}</poem>`;
  const { api } = pagesApi({ "Hosszú vers": long });
  const outcome = await fetchAuthenticTexts([{ author: "Petőfi Sándor", title: "Hosszú vers" }], { providers: [wikisourceProvider(api)], year: 2026 });
  assert.equal(outcome.texts.length, 0);
  assert.deepEqual(outcome.skipped.map((s) => s.reason), ["too_long"]);
  assert.match(authenticFetchNote(outcome), /túl hosszú/u);
  assert.deepEqual(storedFetchedTexts([{ title: "Hosszú vers", text: "x".repeat(AUTHENTIC_TEXT_MAX_CHARS + 1) }]), [], "a stored oversize text is dropped, not cut");
});

test("review #862: missingWorks — a same-title work of another author named as often is a distinct work (still fetched)", () => {
  const stored = [{ title: "Magyar vagyok", author: "Petőfi Sándor", text: "Magyar vagyok. Legszebb ország hazám", origin: "fetched" as const }];
  const both: WorkRef[] = [{ ...PETOFI_MAGYAR, count: 1 }, { author: "Arany János", title: "Magyar vagyok", count: 1 }];
  assert.deepEqual(missingWorks(both, stored).map((w) => w.author), ["Arany János"]);
  const wrongPair: WorkRef[] = [{ ...PETOFI_MAGYAR, count: 3 }, { author: "Arany János", title: "Magyar vagyok", count: 1 }];
  assert.deepEqual(missingWorks(wrongPair, stored), [], "named less often than the known author → deliberately wrong pair");
});

test("IDEZET-KAPU-TOBB-MU (3): a same-title work of another author named as OFTEN is still searched after the first direct hit", async () => {
  const { api, calls } = mockApi();
  const results = await wikisourceProvider(api).fetchWorks([{ author: "Arany János", title: "Családi kör", count: 1 }, { author: "Petőfi Sándor", title: "Családi kör", count: 1 }]);
  assert.ok("text" in (results.get("arany jános|családi kör") ?? {}));
  assert.deepEqual(calls.filter((c) => c.list === "search").map((c) => c.srsearch), ["\"Családi kör\" Petőfi Sándor"]);
  assert.deepEqual(results.get("petőfi sándor|családi kör"), { error: "not_found" }, "searched, no matching page");
});

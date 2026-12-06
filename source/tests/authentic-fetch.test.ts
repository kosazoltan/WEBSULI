import test from "node:test";
import assert from "node:assert/strict";
import recorded from "./fixtures/wikisource-hu.json";
import {
  authenticFetchNote, fetchAuthenticTexts, MAX_WORKS, missingWorks, namedWorkRefs, publicDomainStatus, WIKISOURCE_USER_AGENT, wikisourceProvider, wikitextToPlain,
  type TextProvider, type WikiApi, type WorkRef,
} from "../server/studio/gates/authentic-fetch";
import { quoteGate } from "../server/studio/gates/quote-gate";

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

test("wikisourceProvider: a title already resolved for another author is not searched again (deliberately wrong pair)", async () => {
  const { api, calls } = mockApi();
  const results = await wikisourceProvider(api).fetchWorks([{ author: "Arany János", title: "Családi kör" }, { author: "Petőfi Sándor", title: "Családi kör" }]);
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

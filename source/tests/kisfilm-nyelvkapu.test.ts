import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { CLIP_FOREIGN_LANGS } from "../shared/clip-lang";
import { LANG_GATE, clipLangTerms, langGateProblems, unitsLangGate } from "../shared/clip-lang-gate";
import { clipBandFor } from "../shared/clip-style";
import type { CodeClipDraft } from "../shared/clip-scene";
import { makeChapterCodeClip } from "../server/lesson-clips-code";
import { nativeSegmentSpeech } from "../server/lesson-clips-lang";
import type { ClipDeps } from "../server/lesson-clips";
import { auditReport, checkAudit, planRevoice, revoiceLangGate, type AuditClip } from "../scripts/kisfilm-nyelvi-lib";

// KISFILM-NYELVI-NATIV-HANG — nyelvkapu (owner rule 2026-12-05): an English / German / French voice never gets Hungarian text,
// the Hungarian narrator never gets a foreign phrase (accent). Deterministic, before any synthesis.

test("gate (b): an English word left unmarked in the Hungarian text is an error", () => {
  const p = langGateProblems("Gyakori hiba: she play. Helyesen: [en]She plays tennis[/en].", "en");
  assert.ok(p.some((x) => /„she”/.test(x) && /jelöletlen angol szó/.test(x)), p.join(" | "));
  assert.ok(langGateProblems("A the névelő a főnév előtt áll.", "en").some((x) => /„the”/.test(x)));
  assert.ok(langGateProblems("Mondd utánam: I am happy.", "en").some((x) => /„I”/.test(x)), "the pronoun I");
  assert.ok(langGateProblems("A német névelő: der.", "de").some((x) => /német szó/.test(x) && /„der”/.test(x)));
  assert.ok(langGateProblems("Így köszönünk: bonjour.", "fr").some((x) => /„bonjour”/.test(x)));
  assert.ok(langGateProblems("A kastély franciául château.", "fr").some((x) => /francia betű \(â\)/.test(x)), "a French-only letter");
});

test("gate (a): a Hungarian word or Hungarian accent inside [en] is an error", () => {
  assert.ok(langGateProblems("Az alma: [en]az apple[/en].", "en").some((x) => /\[en\] részben magyar szó: „az”/.test(x)));
  assert.ok(langGateProblems("[en]körte[/en]", "en").some((x) => /magyar betű \(ö\)/.test(x)));
  assert.ok(langGateProblems("[en]Minden történésnek oka van.[/en]", "en").length > 0, "a Hungarian sentence marked as English (measured in the audit)");
  assert.ok(langGateProblems("[en]apple és pear[/en]", "en").some((x) => /„és”/.test(x)));
});

test("gate (a): German [de] — ä ö ü ß are German (OK), ő / ű / á are Hungarian (error)", () => {
  assert.deepEqual(langGateProblems("A pékség: [de]Die Bäckerei ist schön, Brötchen für dich, groß und süß.[/de]", "de"), []);
  assert.ok(langGateProblems("[de]főzni[/de]", "de").some((x) => /\[de\] részben magyar betű \(ő\)/.test(x)));
  assert.ok(langGateProblems("[de]Tür[/de] és [de]hű[/de]", "de").some((x) => /\(ű\)/.test(x)));
  assert.ok(langGateProblems("[de]Ich bin álmos[/de]", "de").some((x) => /\(á\)/.test(x)));
  assert.deepEqual(langGateProblems("[de]Das Café[/de]", "de"), [], "a German loanword with é");
});

test("gate (a): French [fr] — é è ê à ç are French (OK), ö / ő / á / ó are Hungarian (error)", () => {
  assert.deepEqual(langGateProblems("Kérdezzük meg: [fr]Où est la gare ? Il a été très gentil, ça va.[/fr]", "fr"), []);
  assert.ok(langGateProblems("[fr]Bonjour ő[/fr]", "fr").some((x) => /\(ő\)/.test(x)));
  assert.ok(langGateProblems("[fr]la pomme és la poire[/fr]", "fr").some((x) => /„és”/.test(x)), "é is French, but „és” is a Hungarian word");
  assert.deepEqual(langGateProblems("[fr]Il a un chat.[/fr]", "fr"), [], "French „a” is not the Hungarian article");
});

test("gate: a clean, correct marking passes", () => {
  assert.deepEqual(langGateProblems("Az alma angolul [en]apple[/en], így köszönünk reggel: [en]Good morning![/en]", "en"), []);
  assert.deepEqual(langGateProblems("Harmadik személyben: [en]he[/en], [en]she[/en] és [en]it[/en] után az ige s-t kap.", "en"), []);
  assert.deepEqual(langGateProblems("Ez is jó, és a ház szép.", "en"), [], "Hungarian „is” / „a” are no English words here");
  assert.deepEqual(langGateProblems("A [fr]le[/fr] hímnemű, le is írjuk.", "fr"), [], "Hungarian „le” is no French word here");
});

test("gate: proper names and numbers are no false alarm (reasoned exceptions)", () => {
  assert.deepEqual(langGateProblems("Bemutatkozás: [en]My name is Péter. I live in Győr.[/en]", "en"), [], "a Hungarian name inside an English sentence");
  assert.deepEqual(langGateProblems("[en]I am 10 years old.[/en] Ez 10 évet jelent.", "en"), []);
  assert.deepEqual(langGateProblems("Az I. fejezetben 3 szót tanulunk, például az I betűt is.", "en"), [], "Roman numeral / letter name I");
  assert.deepEqual(langGateProblems("Peti 2024-ben Londonban járt, december 24-én.", "en"), []);
  assert.deepEqual(langGateProblems("[en]I play football.[/en]", "en"), []);
  assert.deepEqual(langGateProblems("Bármi [en]szöveg[/en]", "xx"), [], "not a gated language");
});

test("gate (b): the clip's own marked phrases may not appear unmarked elsewhere; Hungarian-looking ones are no terms", () => {
  const texts = ["Így köszönünk: [en]Good morning![/en]", "Ismételd: Good morning!", "Szenteste: [en]December 24[/en].", "A magyar naptárban december 24 a szenteste."];
  const terms = clipLangTerms(texts, "en");
  assert.ok(terms.includes("Good morning"), terms.join(","));
  assert.ok(!terms.includes("December 24"), "December 24 is Hungarian too");
  const gate = unitsLangGate(texts, "en");
  assert.deepEqual(gate[0], []);
  assert.ok(gate[1].some((x) => /kifejezés.*„Good morning”/.test(x)), gate[1].join(" | "));
  assert.deepEqual(gate[3], []);
});

// --- wiring: production (code clip), voice chain, audit / re-voice ---

const mp3 = (tag: string) => Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x00]), Buffer.from(`${tag}${"x".repeat(200)}`)]);
type Log = { hu: string[]; foreign: string[]; chats: string[] };
function deps(log: Log, answers: string[]): ClipDeps {
  return {
    chat: async (_system, user) => { log.chats.push(user); return answers[Math.min(log.chats.length - 1, answers.length - 1)]; },
    image: async () => { throw new Error("no image"); }, check: async () => { throw new Error("no check"); }, still: async () => { throw new Error("no still"); },
    speech: async (text) => { log.hu.push(text); return Object.assign(mp3("HU"), { tts: "openrouter-elevenlabs" }); },
    foreignSpeech: async (text) => { log.foreign.push(text); return Object.assign(mp3("EN"), { tts: "openrouter-elevenlabs-native" }); },
    concat: async () => mp3("MX"),
    audioMs: () => 6000,
  };
}
const SOURCE = `Present Simple: mindennapi szokások. I play football. She plays tennis.
Egyes szám harmadik személyben (he, she, it) az ige -s végződést kap: play → plays.
Kérdés: Do you play? Does she play? Tagadás: I don't play. She doesn't play.
Gyakori hiba: She play tennis. Helyesen: She plays tennis.`;
const DRAFT = {
  title: "Present Simple",
  steps: [
    { role: "hook", say: "Mit csinálsz minden nap? Erre való a [en]Present Simple[/en] igeidő.", visual: { kind: "title", text: "Present Simple", kicker: "Mindennapi szokások" } },
    { role: "terms", say: "A szokásokat így mondjuk: [en]I play football[/en]. Ez azt jelenti: focizom.", visual: { kind: "statement", text: "I play football." } },
    { role: "rule", say: "Harmadik személyben az ige végére s kerül: [en]she plays[/en].", visual: { kind: "compare", left: "I play", right: "she plays" } },
    { role: "why", say: "Ilyenkor az ige mindig jelzi a személyt egy s betűvel.", visual: { kind: "steps", items: ["he / she / it", "ige + s"] } },
    { role: "example", say: "Például: [en]She plays tennis[/en].", visual: { kind: "formula", parts: [{ t: "She" }, { t: "plays" }, { t: "tennis." }] } },
    { role: "mistake", say: "Gyakori hiba: she play. Helyesen: [en]She plays tennis[/en].", visual: { kind: "mistake", wrong: "She play tennis.", right: "She plays tennis." } },
    { role: "recap", say: "Szokásra [en]Present Simple[/en], harmadik személyben s a végén.", visual: { kind: "recap", bullets: ["Szokás: Present Simple", "he / she / it: ige + s"] } },
  ],
} satisfies CodeClipDraft;
const input = { title: "Present Simple", subject: "Angol nyelv", classroom: 6, heading: "Present Simple", source: SOURCE, animateIndexes: [], lessonId: "x", sectionIndex: 0 };
const put = async (_k: string, _m: string, b: Buffer) => createHash("md5").update(b).digest("hex");

test("production: a gate error gets ONE re-marking call naming the step; the fixed marks are spoken natively", async () => {
  const log: Log = { hu: [], foreign: [], chats: [] };
  const remark = JSON.stringify({ say: ["Gyakori hiba: [en]she play[/en]. Helyesen: [en]She plays tennis[/en]."] });
  const r = await makeChapterCodeClip(input, clipBandFor(6), deps(log, [JSON.stringify(DRAFT), remark]), put);
  assert.ok("clip" in r, JSON.stringify("problems" in r ? r.problems : null));
  assert.equal(log.chats.length, 2, "script + one re-marking call");
  assert.match(log.chats[1], /6\. lépés|she play/);
  assert.ok(log.hu.every((t) => !/\bshe\b/i.test(t)), log.hu.join(" | "));
  assert.ok(log.foreign.includes("she play."), log.foreign.join(" | "));
  if ("clip" in r) assert.deepEqual(r.clip.steps[5].langSpans?.map((s) => r.clip.steps[5].say.slice(s.from, s.to)), ["she play", "She plays tennis"]);
});

test("production: still wrong after the re-marking → the clip fails with the nyelvkapu reason, no voice at all", async () => {
  const log: Log = { hu: [], foreign: [], chats: [] };
  const r = await makeChapterCodeClip(input, clipBandFor(6), deps(log, [JSON.stringify(DRAFT), JSON.stringify({ say: ["Gyakori hiba: she play. Helyesen: [en]She plays tennis[/en]."] })]), put);
  assert.ok("problems" in r);
  if ("problems" in r) assert.ok(r.problems.some((p) => p.startsWith(`${LANG_GATE}:`) && /6\. lépés/.test(p) && /„she”/.test(p)), r.problems.join(" | "));
  assert.equal(log.hu.length + log.foreign.length, 0, "no synthesis with the wrong voice");
  assert.equal(log.chats.length, 2, "exactly one retry");
});

test("production: a re-marking that changes the text is rejected (only tags may change)", async () => {
  const log: Log = { hu: [], foreign: [], chats: [] };
  const r = await makeChapterCodeClip(input, clipBandFor(6), deps(log, [JSON.stringify(DRAFT), JSON.stringify({ say: ["Gyakori hiba: [en]she play[/en]."] })]), put);
  assert.ok("problems" in r && r.problems.some((p) => p.startsWith(LANG_GATE)));
});

test("voice chain: the last line — a gate error is never sent to any voice", async () => {
  const log: Log = { hu: [], foreign: [], chats: [] };
  const d = deps(log, []);
  const speech = nativeSegmentSpeech(d.speech!, d, CLIP_FOREIGN_LANGS.angol!);
  await assert.rejects(() => speech("Az alma: [en]az apple[/en].", { id: "v", name: "Csaba" } as never), new RegExp(`^Error: ${LANG_GATE}`));
  await assert.rejects(() => speech("Mondd: I am happy.", { id: "v", name: "Csaba" } as never), new RegExp(LANG_GATE));
  assert.equal(log.hu.length + log.foreign.length, 0);
  await speech("Az alma: [en]apple[/en].", { id: "v", name: "Csaba" } as never);
  assert.deepEqual([log.hu, log.foreign], [["Az alma:"], ["apple."]]);
});

const auditClip = (extra: Partial<AuditClip> = {}): AuditClip => ({
  key: "l1:0", lessonId: "l1", sectionIndex: 0, lessonTitle: "Present Simple", subject: "Angol nyelv", classroom: 6, heading: "H", kind: "code",
  texts: ["Az alma angolul apple.", "Gyakori hiba: she play."], marked: ["Az alma angolul [en]apple[/en].", null], foreignUnits: 1, issues: [], markProblems: [], usd: 0, model: "m", ...extra,
});

test("re-voice + audit: the same gate — a violating clip is not re-voiced and the report counts it", () => {
  assert.ok(revoiceLangGate(auditClip(), { fixes: true }).some((x) => /2\. egység/.test(x) && /„she”/.test(x)));
  assert.equal(planRevoice(auditClip(), { fixes: true }), null, "never re-voiced with the Hungarian voice on „she play”");
  const ok = auditClip({ marked: ["Az alma angolul [en]apple[/en].", "Gyakori hiba: [en]she play[/en]."] });
  assert.deepEqual(revoiceLangGate(ok, { fixes: true }), []);
  assert.ok(planRevoice(ok, { fixes: true }));
  const md = auditReport({ updatedAt: "t", totalUsd: 0, clips: { a: auditClip(), b: { ...ok, key: "l1:1", sectionIndex: 1 } } });
  assert.match(md, /Nyelvkapu \(akcentus-tilalom\): \*\*1\*\* kisfilm, 1 egység/);
  assert.match(md, /nyelvkapu: 2\. egység/);
  const checked = checkAudit({ units: [{ i: 0, marked: "Az alma angolul [en]apple[/en]." }, { i: 1, marked: "Gyakori hiba: she play." }] }, [{ say: "Az alma angolul apple." }, { say: "Gyakori hiba: she play." }], "en");
  assert.ok(checked.problems.some((p) => p.startsWith(`1: ${LANG_GATE}:`)), checked.problems.join(" | "));
});

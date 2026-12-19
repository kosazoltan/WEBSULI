import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { CLIP_FOREIGN_LANGS, clipForeignLang, langSegments, markLangSpans, parseLangMarks, stripLangMarks, type ClipForeignLang } from "../shared/clip-lang";
import { spokenHu } from "../shared/hu-numbers";
import { CLIP_VOICE_CSABA, CLIP_VOICE_VERA, clipBandFor } from "../shared/clip-style";
import type { CodeClipDraft } from "../shared/clip-scene";
import { codeClipSystemPrompt, makeChapterCodeClip } from "../server/lesson-clips-code";
import { heardDistance, speakChecked, unifyVoice, type ClipDeps } from "../server/lesson-clips";
import { clipKeys, clipProviders, type ClipKeys } from "../server/lesson-clips-providers";
import { GEMINI_TTS_URL, MP3_CONCAT_ARGS, OPENAI_TTS_URL, OPENROUTER_TTS_URL } from "../server/lesson-clips-tts";
import { articulated } from "../server/lesson-clips-lang";

// Spec: docs/specs/2026-12-03-kisfilm-nyelvi-nativ-hang.md (KISFILM-NYELVI-NATIV-HANG) — owner bug report 2026-12-03: in the
// language-lesson clips the English phrases were read by the Hungarian narrator. Only language lessons: the foreign segments
// are marked in the script ([en]…[/en]), read by a NATIVE voice (en-US), slower, with a pause; never by a Hungarian voice.

const EN = CLIP_FOREIGN_LANGS.angol!;
const HU_VOICE_IDS = new Set([CLIP_VOICE_CSABA.id, CLIP_VOICE_VERA.id]);

function mp3(tag: string, frames = 40): Buffer {
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0x64]);
  frame.write(tag, 8, "latin1");
  return Buffer.concat(Array.from({ length: frames }, () => frame));
}

type Call = { url: string; body: Record<string, unknown> | null };
async function withFetch<T>(reply: (call: Call) => Response, run: (calls: Call[]) => Promise<T>): Promise<T> {
  const realFetch = globalThis.fetch;
  const calls: Call[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    let body: Record<string, unknown> | null = null;
    if (typeof init?.body === "string") { try { body = JSON.parse(init.body); } catch { body = null; } }
    const call = { url, body };
    calls.push(call);
    return reply(call);
  }) as typeof fetch;
  try { return await run(calls); } finally { globalThis.fetch = realFetch; }
}

test("language config: only foreign-language subjects; English is a native American (en-US) voice, not a Hungarian narrator", () => {
  const en = clipForeignLang("Angol nyelv");
  assert.equal(en?.code, "en");
  assert.equal(en?.locale, "en-US");
  assert.ok(en?.nativeVoice && !HU_VOICE_IDS.has(en.nativeVoice.id), "native English voice id");
  assert.equal(clipForeignLang("angol")?.code, "en");
  assert.equal(clipForeignLang("Német nyelv")?.locale, "de-DE");
  for (const s of ["Matematika", "Magyar nyelv és irodalom", "magyar nyelvtan", "Történelem", "", undefined]) assert.equal(clipForeignLang(s as string), null, String(s));
  assert.ok(EN.tempo < 1 && EN.gapMs >= 200, "articulated: slower and paused");
});

test("marks: a strict parser — the stored say is plain text, the segments are character spans", () => {
  const r = parseLangMarks("Az alma angolul [en]apple[/en], a ház [en]house[/en].", "en");
  assert.ok("say" in r, JSON.stringify(r));
  if (!("say" in r)) return;
  assert.equal(r.say, "Az alma angolul apple, a ház house.");
  assert.deepEqual(r.spans, [{ from: 16, to: 21, lang: "en" }, { from: 29, to: 34, lang: "en" }]);
  assert.equal(markLangSpans(r.say, r.spans), "Az alma angolul [en]apple[/en], a ház [en]house[/en].");
  assert.deepEqual(langSegments("Az alma angolul [en]apple[/en]."), [{ lang: null, text: "Az alma angolul " }, { lang: "en", text: "apple" }, { lang: null, text: "." }]);
  assert.equal(stripLangMarks("A [en]cat[/en] macska."), "A cat macska.");
  // leading whitespace trimmed with the offsets moved
  const t = parseLangMarks("  [en]Hello[/en], szia!", "en");
  assert.ok("say" in t && t.say === "Hello, szia!" && t.spans[0].from === 0 && t.spans[0].to === 5, JSON.stringify(t));
  // no marks: no spans
  const plain = parseLangMarks("Csak magyar mondat.", "en");
  assert.ok("say" in plain && plain.spans.length === 0);
  for (const bad of ["Nyitott [en]apple", "Fordított [/en]apple", "Egymásba [en]a [en]b[/en][/en]", "Üres [en] [/en] címke", "Más nyelv [de]Apfel[/de]"]) {
    assert.ok("error" in parseLangMarks(bad, "en"), bad);
  }
});

test("spokenHu: the Hungarian pronunciation converter does NOT touch a marked foreign segment", () => {
  assert.equal(spokenHu("Angolul [en]3 apples, 40 km/h[/en], magyarul 3 alma."), "Angolul [en]3 apples, 40 km/h[/en], magyarul három alma.");
  assert.equal(spokenHu("3 alma"), "három alma");
});

test("prompt: unchanged for every non-language lesson (fingerprint), the marking block only for language lessons", () => {
  const sha = (s: string) => createHash("sha256").update(s).digest("hex");
  assert.equal(sha(codeClipSystemPrompt("play")), "cb4d0199d15201c6d1df8ecd0f4d192391482eae66194f1786d59bbfc2d8cc66");
  assert.equal(sha(codeClipSystemPrompt("studio")), "d7ac8217b98cd2be2b03e2dfe312fd8efe0dd0f3a8a52bb083502e49874d5b47");
  assert.equal(sha(codeClipSystemPrompt("cinema")), "bdc0cd6187cc6cd97cb6a314ff7144595cb4b4092d1d9b6f8b3d04369bd09302");
  assert.equal(codeClipSystemPrompt("studio", null), codeClipSystemPrompt("studio"));
  const lang = codeClipSystemPrompt("studio", EN);
  assert.ok(lang.startsWith(codeClipSystemPrompt("studio")), "the base prompt is kept");
  assert.match(lang, /\[en\]/);
  assert.match(lang, /\[\/en\]/);
});

const EN_SOURCE = `Present Simple: mindennapi szokások. I play football. She plays tennis.
Egyes szám harmadik személyben (he, she, it) az ige -s végződést kap: play → plays.
Kérdés: Do you play? Does she play? Tagadás: I don't play. She doesn't play.
Gyakori hiba: She play tennis. Helyesen: She plays tennis.`;
// nyelvkapu (owner rule 2026-12-05): every English word of the narration is marked — an unmarked "she" would be read by the
// Hungarian narrator (accent), so the gate rejects it.
const EN_DRAFT = {
  title: "Present Simple",
  steps: [
    { role: "hook", say: "Mit csinálsz minden nap? Erre való a [en]Present Simple[/en] igeidő.", visual: { kind: "title", text: "Present Simple", kicker: "Mindennapi szokások" } },
    { role: "terms", say: "A szokásokat így mondjuk: [en]I play football[/en]. Ez azt jelenti: focizom.", visual: { kind: "statement", text: "I play football." } },
    { role: "rule", say: "Harmadik személyben az ige végére s kerül: [en]she plays[/en].", visual: { kind: "compare", left: "I play", right: "she plays" } },
    { role: "why", say: "A [en]he[/en], [en]she[/en] és [en]it[/en] után az ige mindig jelzi a személyt egy s betűvel.", visual: { kind: "steps", items: ["he / she / it", "ige + s"] } },
    { role: "example", say: "Például: [en]She plays tennis[/en]. Kérdésben: [en]Does she play?[/en]", visual: { kind: "compare", left: "She plays tennis.", right: "Does she play?" } },
    { role: "mistake", say: "Gyakori hiba: [en]she play[/en]. Helyesen: [en]She plays tennis[/en].", visual: { kind: "mistake", wrong: "She play tennis.", right: "She plays tennis." } },
    { role: "recap", say: "Szokásra [en]Present Simple[/en], harmadik személyben s a végén.", visual: { kind: "recap", bullets: ["Szokás: Present Simple", "he / she / it: ige + s"] } },
  ],
} satisfies CodeClipDraft;

function langDeps(log: { hu: string[]; huVoices: string[]; foreign: Array<{ text: string; locale: string }>; concat: Array<Array<{ tag: string; tempo?: number; padMs?: number; trim?: boolean }>>; system: string[] }, draft: unknown = EN_DRAFT): ClipDeps {
  return {
    chat: async (system) => { log.system.push(system); return JSON.stringify(draft); },
    image: async () => { throw new Error("no image"); }, check: async () => { throw new Error("no check"); }, still: async () => { throw new Error("no still"); },
    speech: async (text, voice) => { log.hu.push(text); log.huVoices.push(voice.id); return Object.assign(mp3("HU"), { tts: "openrouter-elevenlabs", usd: text.length * 40 / 1e6 }); },
    foreignSpeech: async (text, lang) => { log.foreign.push({ text, locale: lang.locale }); return Object.assign(mp3("EN"), { tts: "openrouter-elevenlabs-native", usd: text.length * 40 / 1e6 }); },
    concat: async (parts) => { log.concat.push(parts.map((p) => ({ tag: p.bytes.toString("latin1", 8, 10), tempo: p.tempo, padMs: p.padMs, trim: p.trim }))); return mp3("MX", 80); },
    audioMs: () => 6200,
  };
}
const input = (subject: string) => ({ title: "Present Simple", subject, classroom: 6, heading: "Present Simple", source: EN_SOURCE, animateIndexes: [], lessonId: "x", sectionIndex: 0 });

test("language lesson: Hungarian segments → Hungarian narrator (with spokenHu), English segments → native en-US voice, articulated and joined", async () => {
  const log = { hu: [] as string[], huVoices: [] as string[], foreign: [] as Array<{ text: string; locale: string }>, concat: [] as Array<Array<{ tag: string; tempo?: number; padMs?: number; trim?: boolean }>>, system: [] as string[] };
  const r = await makeChapterCodeClip(input("Angol nyelv"), clipBandFor(6), langDeps(log), async (_k, _m, b) => createHash("md5").update(b).digest("hex"));
  assert.ok("clip" in r, JSON.stringify("problems" in r ? r.problems : null));
  if (!("clip" in r)) return;
  assert.match(log.system[0], /\[en\]/, "the language prompt block");
  // the Hungarian narrator never gets an English segment or a mark
  for (const t of log.hu) { assert.doesNotMatch(t, /\[\/?en\]|apple|plays|football|Present Simple/i, t); }
  assert.ok(log.huVoices.every((id) => id === CLIP_VOICE_CSABA.id), "grade 6 → Csaba for Hungarian");
  // KISFILM-NYELVI-SZEGMENS-OSSZEVONAS: "[en]he[/en], [en]she[/en]" (only punctuation between) is ONE native call
  assert.deepEqual(log.foreign.map((f) => f.text).sort(), ["Present Simple.", "I play football.", "she plays.", "he, she.", "it.", "She plays tennis.", "Does she play?", "she play.", "She plays tennis.", "Present Simple."].sort());
  assert.ok(log.foreign.every((f) => f.locale === "en-US"));
  // joined: foreign parts slower and padded
  const firstJoin = log.concat[0];
  assert.ok(firstJoin.some((p) => p.tag === "EN" && p.tempo === EN.tempo && p.padMs === EN.gapMs), JSON.stringify(firstJoin));
  assert.ok(firstJoin.some((p) => p.tag === "HU" && p.tempo === undefined), JSON.stringify(firstJoin));
  // KISFILM-NYELVI-SZEGMENS-OSSZEVONAS: every joined part loses its own leading/trailing TTS silence
  assert.ok(log.concat.every((join) => join.every((p) => p.trim === true)), JSON.stringify(log.concat[0]));
  // the stored step: plain say (subtitle), spans kept
  const hook = r.clip.steps[0];
  assert.equal(hook.say, "Mit csinálsz minden nap? Erre való a Present Simple igeidő.");
  assert.deepEqual(hook.langSpans, [{ from: 37, to: 51, lang: "en" }]);
  const why = r.clip.steps[3];
  assert.deepEqual(why.langSpans?.map((x) => why.say.slice(x.from, x.to)), ["he", "she", "it"], "each marked pronoun is its own span");
  assert.ok(r.clip.steps.every((s) => !/\[\/?en\]/.test(s.say)));
});

test("language lesson cost (PR #882): the fee of the Hungarian AND the native calls is in ttsUsd, each call once", async () => {
  const log = { hu: [] as string[], huVoices: [] as string[], foreign: [] as Array<{ text: string; locale: string }>, concat: [] as Array<Array<{ tag: string; tempo?: number; padMs?: number; trim?: boolean }>>, system: [] as string[] };
  const r = await makeChapterCodeClip(input("Angol nyelv"), clipBandFor(6), langDeps(log), async (_k, _m, b) => createHash("md5").update(b).digest("hex"));
  assert.ok("clip" in r);
  const expected = [...log.hu, ...log.foreign.map((f) => f.text)].reduce((n, t) => n + t.length * 40 / 1e6, 0);
  assert.ok(log.foreign.length > 0 && log.hu.length > 0);
  assert.ok(Math.abs((r.stats.ttsUsd ?? 0) - expected) < 1e-9, `${r.stats.ttsUsd} vs ${expected}`);
});

test("non-language lesson: no change — the plain base prompt, one Hungarian request per step, no native voice", async () => {
  const log = { hu: [] as string[], huVoices: [] as string[], foreign: [] as Array<{ text: string; locale: string }>, concat: [] as Array<Array<{ tag: string; tempo?: number; padMs?: number; trim?: boolean }>>, system: [] as string[] };
  const plain = { ...EN_DRAFT, steps: EN_DRAFT.steps.map((s) => ({ ...s, say: stripLangMarks(s.say) })) };
  const r = await makeChapterCodeClip(input("Informatika"), clipBandFor(6), langDeps(log, plain), async (_k, _m, b) => createHash("md5").update(b).digest("hex"));
  assert.ok("clip" in r, JSON.stringify("problems" in r ? r.problems : null));
  assert.equal(log.system[0], codeClipSystemPrompt("studio"));
  assert.equal(log.foreign.length, 0);
  assert.equal(log.concat.length, 0);
  assert.equal(log.hu.length, EN_DRAFT.steps.length);
  if ("clip" in r) assert.ok(r.clip.steps.every((s) => s.langSpans === undefined));
});

test("a broken mark in a language lesson is a repair-round problem, not a guess", async () => {
  const log = { hu: [] as string[], huVoices: [] as string[], foreign: [] as Array<{ text: string; locale: string }>, concat: [] as Array<Array<{ tag: string; tempo?: number; padMs?: number; trim?: boolean }>>, system: [] as string[] };
  const broken = { ...EN_DRAFT, steps: EN_DRAFT.steps.map((s, i) => (i === 1 ? { ...s, say: "A szokásokat így mondjuk: [en]I play football. Ez azt jelenti: focizom." } : s)) };
  const r = await makeChapterCodeClip(input("Angol nyelv"), clipBandFor(6), langDeps(log, broken), async () => "0".repeat(32));
  assert.ok("problems" in r);
  if ("problems" in r) assert.ok(r.problems.some((p) => /\[en\]/.test(p) && /2\./.test(p)), r.problems.join(" | "));
});

test("hearing gate: the English words in the Hungarian recognizer's transcript do not count as a Hungarian error", async () => {
  let calls = 0;
  const said = await speakChecked("Az alma angolul [en]apple[/en].", CLIP_VOICE_CSABA, {
    speech: async () => { calls++; return mp3("X"); },
    hear: async () => "Az alma angolul eppl.",
  });
  assert.equal(said.attempts, 1);
  assert.equal(said.distance, 0);
  assert.equal(calls, 1);
  // a real Hungarian error is still seen
  const bad = await speakChecked("Az alma angolul [en]apple[/en].", CLIP_VOICE_CSABA, { speech: async () => mp3("X"), hear: async () => "A palma angolul apple." });
  assert.ok((bad.distance ?? 0) > 0);
  // an added Hungarian word outside the foreign slot is NOT absorbed (the meaning would flip)
  assert.ok(heardDistance("Az alma angolul [en]apple[/en].", "Az alma nem angolul apple.") > 0);
  assert.ok(heardDistance("Az alma angolul [en]apple[/en].", "Az alma angolul egyáltalán nem apple.") > 0);
});

test("unifyVoice re-records a language step with its marks (the foreign segment stays native)", async () => {
  const texts: string[] = [];
  const scenes = [{ say: "Ez [en]cat[/en].", tts: "gemini" }, { say: "Magyar mondat.", tts: "openai" }];
  await unifyVoice(scenes, CLIP_VOICE_CSABA, { speech: async (t) => { texts.push(t); return Object.assign(mp3("U"), { tts: "openai" }); }, audioMs: () => 1000, ttsOrder: ["gemini", "openai"] }, async () => "0".repeat(32), { speeches: 0, audioRetries: 0 }, { tempo: false });
  assert.deepEqual(texts, ["Ez [en]cat[/en]."]);
});

test("providers: the foreign chain is native-only — OpenRouter native voice → OpenAI English voice → (ElevenLabs key) — never Csaba / Vera / Gemini", async () => {
  const keys: ClipKeys = { openRouter: "or-key", gemini: "gk", openAi: "ok", tts: { primary: "openrouter-elevenlabs", geminiVoice: "Aoede", openAiVoice: "nova" } };
  // 1) the native voice answers
  await withFetch(() => new Response(new Uint8Array(mp3("N"))), async (calls) => {
    const deps = clipProviders(keys);
    const bytes = await deps.foreignSpeech!("apple.", EN);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, OPENROUTER_TTS_URL);
    assert.equal(calls[0].body?.voice, EN.nativeVoice!.id);
    assert.equal(calls[0].body?.input, "apple.");
    assert.ok(bytes.length > 0 && typeof bytes.usd === "number");
  });
  // 2) the native voice fails → OpenAI with the English voice and English instructions
  await withFetch((c) => (c.url === OPENROUTER_TTS_URL ? new Response("x", { status: 500 }) : new Response(new Uint8Array(mp3("O")))), async (calls) => {
    const deps = clipProviders(keys, {}, { retryWaitMs: 0 });
    await deps.foreignSpeech!("Good morning.", EN);
    const openAi = calls.filter((c) => c.url === OPENAI_TTS_URL);
    assert.equal(openAi.length, 1);
    assert.equal(openAi[0].body?.voice, EN.openAiVoice);
    assert.doesNotMatch(String(openAi[0].body?.instructions), /magyar/i);
    assert.match(String(openAi[0].body?.instructions), /English/);
  });
  // 3) everything fails → an error, never a Hungarian voice and never Gemini
  await withFetch(() => new Response("x", { status: 500 }), async (calls) => {
    const deps = clipProviders(keys, {}, { retryWaitMs: 0 });
    await assert.rejects(() => deps.foreignSpeech!("Good morning.", EN));
    assert.ok(calls.every((c) => c.url !== GEMINI_TTS_URL), "no Gemini");
    assert.ok(calls.every((c) => !HU_VOICE_IDS.has(String(c.body?.voice))), "no Hungarian voice");
    assert.ok(calls.every((c) => c.body?.voice !== "nova"), "not the Hungarian-instructed nova");
  });
});

test("providers: the direct ElevenLabs native fallback returns its credits and USD fee (character-cost header × unit price)", async () => {
  const keys: ClipKeys = { openRouter: "or-key", elevenLabs: "ek", tts: { primary: "openrouter-elevenlabs", geminiVoice: "Aoede", openAiVoice: "nova", elevenLabsUsdPerCredit: 0.0003 } };
  await withFetch((c) => (c.url.includes("elevenlabs.io") ? new Response(new Uint8Array(mp3("E")), { headers: { "character-cost": "100" } }) : new Response("x", { status: 500 })), async () => {
    const deps = clipProviders(keys, {}, { retryWaitMs: 0 });
    const bytes = await deps.foreignSpeech!("Good morning.", EN) as Buffer & { credits?: number; usd?: number; tts?: string };
    assert.equal(bytes.tts, "elevenlabs-native");
    assert.equal(bytes.credits, 100);
    assert.ok(Math.abs((bytes.usd ?? 0) - 0.03) < 1e-12);
  });
});

test("native voice override from env, per language", () => {
  const k = clipKeys({ OPENROUTER_API_KEY: "x", LESSON_CLIP_NATIVE_VOICE_EN: "customUsVoice123", LESSON_CLIP_NATIVE_VOICE_DE: "germanVoice456" });
  assert.equal(k?.nativeVoices?.en, "customUsVoice123");
  assert.equal(k?.nativeVoices?.de, "germanVoice456");
});

test("mp3 join: a trim part loses its leading AND trailing silence before tempo/pad (KISFILM-NYELVI-SZEGMENS-OSSZEVONAS)", () => {
  const args = MP3_CONCAT_ARGS(["a.mp3", "b.mp3"], "ki.mp3", [{ trim: true }, { trim: true, tempo: 0.9, padMs: 300 }]);
  const filter = args[args.indexOf("-filter_complex") + 1];
  assert.match(filter, /\[0:a\][^;]*silenceremove=[^;]*areverse[^;]*silenceremove=[^;]*areverse/);
  assert.match(filter, /\[1:a\][^;]*silenceremove[^;]*areverse[^;]*atempo=0\.900[^;]*adelay=300/);
  const plain = MP3_CONCAT_ARGS(["a.mp3"], "ki.mp3", [{}]);
  assert.doesNotMatch(plain[plain.indexOf("-filter_complex") + 1], /silenceremove/);
});

test("mp3 join: foreign parts get atempo + pause before/after, everything resampled to one mono stream", () => {
  const args = MP3_CONCAT_ARGS(["a.mp3", "b.mp3", "c.mp3"], "ki.mp3", [{}, { tempo: 0.9, padMs: 300 }, {}]);
  const filter = args[args.indexOf("-filter_complex") + 1];
  assert.match(filter, /\[1:a\][^;]*atempo=0\.900/);
  assert.match(filter, /\[1:a\][^;]*adelay=300/);
  assert.match(filter, /\[1:a\][^;]*apad=pad_dur=0\.300/);
  assert.doesNotMatch(filter, /\[0:a\][^;]*atempo/);
  assert.match(filter, /concat=n=3:v=0:a=1/);
  assert.equal(args.at(-1), "ki.mp3");
});

test("type: ClipForeignLang is exported for the providers", () => {
  const l: ClipForeignLang = EN;
  assert.ok(l.openAiInstructions.length > 20);
});

test("articulated: a closing mark; a lone English \"I\" is sent as \"i.\" (measured: \"I.\" was read as the numeral one)", () => {
  assert.equal(articulated("apple", "en"), "apple.");
  assert.equal(articulated(" Does she play? ", "en"), "Does she play?");
  assert.equal(articulated("I", "en"), "i.");
  assert.equal(articulated("I am", "en"), "I am.");
  assert.equal(articulated("I", "de"), "I.");
});

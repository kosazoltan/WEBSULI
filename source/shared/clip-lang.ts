import { subjectKeyOf } from "./subject-key";

/**
 * KISFILM-NYELVI-NATIV-HANG (owner bug report 2026-12-03, spec docs/specs/2026-12-03-kisfilm-nyelvi-nativ-hang.md): in a
 * foreign-language lesson clip the foreign phrases are read by a NATIVE voice of that language (English: American en-US, German de-DE, French fr-FR),
 * articulated (slower, with a short pause around), while the Hungarian narration stays with the Hungarian narrator.
 * Only foreign-language subjects have an entry — every other lesson is unchanged.
 */
export type ClipForeignLangCode = "en" | "de" | "fr";
export type ClipForeignLang = {
  code: ClipForeignLangCode;
  locale: string;
  /** Hungarian adjective for the prompt ("angol"). */
  nameHu: string;
  /** Prompt examples of a marked word and phrase. */
  sample: string;
  greeting: string;
  /** Native ElevenLabs voice (OpenRouter `elevenlabs/eleven-v4-turbo`); null: only the env override / the OpenAI fallback. */
  nativeVoice: { id: string; name: string } | null;
  /** OpenAI `gpt-4o-mini-tts` fallback voice — with native-language instructions, never the Hungarian narrator instruction. */
  openAiVoice: string;
  openAiInstructions: string;
  /** Articulated: the foreign segment is slowed by this atempo factor (the whole clip's ×1.05 narrator tempo comes on top). */
  tempo: number;
  /** Pause before and after a foreign segment, milliseconds. */
  gapMs: number;
};

const instructions = (language: string, locale: string) =>
  `You are a native ${language} speaker (${locale}) reading a word or phrase for children who are learning ${language}. ` +
  `Say it slowly and clearly, articulating every word, with natural native pronunciation. Do not add anything.`;

export const CLIP_FOREIGN_LANGS: Readonly<Partial<Record<string, ClipForeignLang>>> = {
  // Jessica: ElevenLabs premade American English voice (young, warm, clear) — child-friendly, native en-US.
  angol: { code: "en", locale: "en-US", nameHu: "angol", sample: "apple", greeting: "Good morning!", nativeVoice: { id: "cgSgspJ2msm6clMCkdW9", name: "Jessica" }, openAiVoice: "coral", openAiInstructions: instructions("American English", "en-US"), tempo: 0.9, gapMs: 300 },
  // KISFILM-NYELVI-DE-FR (owner form 2026-12-04 09:40): the account has no native German / French voice (measured: 11 Hungarian +
  // 21 English premade); public ElevenLabs library voices work via OpenRouter and directly without adding them to the account.
  // Lea: native de-DE (young, warm) — Anaïs: native fr-FR standard (instructor). Probe: D:/tmp/kisfilm-nyelvi/proba-defr/.
  nemet: { code: "de", locale: "de-DE", nameHu: "német", sample: "Apfel", greeting: "Guten Morgen!", nativeVoice: { id: "pMrwpTuGOma7Nubxs5jo", name: "Lea" }, openAiVoice: "coral", openAiInstructions: instructions("German", "de-DE"), tempo: 0.9, gapMs: 300 },
  francia: { code: "fr", locale: "fr-FR", nameHu: "francia", sample: "pomme", greeting: "Bonjour !", nativeVoice: { id: "5OnMHwgTFgvPVwE8jP6B", name: "Anaïs" }, openAiVoice: "coral", openAiInstructions: instructions("French", "fr-FR"), tempo: 0.9, gapMs: 300 },
};

/** The foreign language of a lesson subject (catalog key by `subjectKeyOf`, deterministic), or null for every other subject. */
export function clipForeignLang(subject: string | null | undefined): ClipForeignLang | null {
  const key = subjectKeyOf(subject ?? "");
  return (key && CLIP_FOREIGN_LANGS[key]) || null;
}

export type LangSpan = { from: number; to: number; lang: string };
/** One mark: `[en]…[/en]` (two lowercase letters, the same code closes it). */
export const LANG_MARK = /\[([a-z]{2})\]([\s\S]*?)\[\/\1\]/g;
const ANY_TAG = /\[\/?[a-z]{2}\]/;

/**
 * Strict parser of the script marks: `[en]apple[/en]` → plain text + character spans. Unclosed, stray, nested, empty or
 * other-language marks are an error (the script goes back to the repair round) — no guessing.
 */
export function parseLangMarks(text: string, code: string): { say: string; spans: LangSpan[] } | { error: string } {
  const spans: LangSpan[] = [];
  let say = "", last = 0;
  for (const m of text.matchAll(LANG_MARK)) {
    const before = text.slice(last, m.index);
    if (ANY_TAG.test(before)) return { error: `hibás nyelvi címke a(z) „${before.slice(0, 40)}” részben` };
    if (m[1] !== code) return { error: `csak [${code}]…[/${code}] címke lehet (kapott: [${m[1]}])` };
    if (ANY_TAG.test(m[2])) return { error: `a [${code}] címkék nem ágyazhatók egymásba` };
    if (!m[2].trim()) return { error: `üres [${code}] címke` };
    say += before;
    // whitespace inside the mark stays outside the span
    const inner = m[2], lead = inner.length - inner.trimStart().length, core = inner.trim();
    say += inner.slice(0, lead);
    spans.push({ from: say.length, to: say.length + core.length, lang: code });
    say += core + inner.slice(lead + core.length);
    last = m.index + m[0].length;
  }
  const rest = text.slice(last);
  if (ANY_TAG.test(rest)) return { error: `hibás nyelvi címke a(z) „${rest.slice(0, 40)}” részben` };
  say += rest;
  const trimmedStart = say.length - say.trimStart().length;
  const trimmed = say.trim();
  return { say: trimmed, spans: spans.map((s) => ({ ...s, from: s.from - trimmedStart, to: s.to - trimmedStart })) };
}

/** The plain `say` with its spans back as marks (the text sent to the voice chain). */
export function markLangSpans(say: string, spans: readonly LangSpan[] | undefined): string {
  if (!spans?.length) return say;
  let out = "", at = 0;
  for (const s of [...spans].sort((a, b) => a.from - b.from)) {
    out += say.slice(at, s.from) + `[${s.lang}]${say.slice(s.from, s.to)}[/${s.lang}]`;
    at = s.to;
  }
  return out + say.slice(at);
}

/** Marked text → segments in order; `lang: null` = Hungarian. */
export function langSegments(text: string): Array<{ lang: string | null; text: string }> {
  const out: Array<{ lang: string | null; text: string }> = [];
  let last = 0;
  for (const m of text.matchAll(LANG_MARK)) {
    if (m.index > last) out.push({ lang: null, text: text.slice(last, m.index) });
    out.push({ lang: m[1], text: m[2] });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ lang: null, text: text.slice(last) });
  return out;
}

export const hasLangMarks = (text: string): boolean => new RegExp(LANG_MARK.source).test(text);
export const stripLangMarks = (text: string): string => text.replace(LANG_MARK, "$2");

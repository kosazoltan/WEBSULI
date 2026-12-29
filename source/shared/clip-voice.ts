/**
 * KISFILM-KLIP-HANG-TAROLAS (docs/specs/2026-12-06-kisfilm-klip-hang-tarolas.md): the stored narrating voice of a clip row
 * (`lesson_clips.voice`). Format: `<provider>/<voice>` (e.g. `elevenlabs/Vera`, `gemini/Aoede`, `openai/nova`); a mixed narration
 * (failed voice unification) joins the labels with `+`; native foreign-language segments follow as `|<lang>=<provider>/<voice>`.
 * NULL / unparsable = unknown (written before the column existed, or not determinable) — a re-voicer treats it as "re-voice".
 */

/**
 * Owner decision 2026-12-02 (KISFILM-AOEDE-UJRAHANG event): the narrators are ElevenLabs Vera (grades 1–4) and Csaba; on 12-05 the
 * owner ruled the finished clips stay as they are (the narrator swap — the language re-voice of KISFILM-NYELVI-NATIV-HANG is a
 * separate owner decision, 12-03 / 12-05). A narrator re-voicer never replaces these voices; `openrouter-elevenlabs/…` is the same
 * ElevenLabs voice through OpenRouter (KISFILM-HANG-TERMESZETES).
 */
export const OWNER_CHOSEN_VOICES: readonly string[] = ["elevenlabs/Vera", "elevenlabs/Csaba", "openrouter-elevenlabs/Vera", "openrouter-elevenlabs/Csaba", "openrouter-mai/Bence", "openrouter-mai/Lilla"];

/** Column width of `lesson_clips.voice` (migrations/0052). */
export const CLIP_VOICE_MAX = 160;

export type ClipVoice = { narrator: string[]; native?: Record<string, string> };

// The voice name may carry a diacritic (the French native voice Anaïs).
const LABEL = /^[a-z0-9-]{2,40}\/[\p{L}\p{N} _.-]{1,60}$/u;
const LANG = /^[a-z]{2}$/;

/** `provider/voice` label, or null when either part is missing. */
export function clipVoiceLabel(provider: string | undefined, voice: string | undefined): string | null {
  const label = provider && voice ? `${provider.trim()}/${voice.trim()}` : "";
  return LABEL.test(label) ? label : null;
}

/** The stored text of a voice; null when there is no narrator label or the result would not fit the column. */
export function formatClipVoice(voice: ClipVoice): string | null {
  const narrator = [...new Set(voice.narrator)].filter((l) => LABEL.test(l));
  const native = Object.entries(voice.native ?? {}).filter(([lang, label]) => LANG.test(lang) && LABEL.test(label)).sort(([a], [b]) => a.localeCompare(b));
  // A clip whose narration is entirely foreign has no narrator — the native marks alone are stored (`|<lang>=…`), so it stays recognizable.
  if (!narrator.length && !native.length) return null;
  const text = [narrator.join("+"), ...native.map(([lang, label]) => `${lang}=${label}`)].join("|");
  return text.length <= CLIP_VOICE_MAX ? text : null;
}

export function parseClipVoice(stored: string | null | undefined): ClipVoice | null {
  if (typeof stored !== "string" || !stored.trim()) return null;
  const [head, ...rest] = stored.trim().split("|");
  const narrator = head ? head.split("+") : [];
  if (!narrator.every((l) => LABEL.test(l))) return null;
  if (!narrator.length && !rest.length) return null;
  const native: Record<string, string> = {};
  for (const part of rest) {
    const [lang, label] = part.split("=");
    if (!LANG.test(lang ?? "") || !LABEL.test(label ?? "")) return null;
    native[lang] = label;
  }
  return Object.keys(native).length ? { narrator, native } : { narrator };
}

/** Does the stored label carry native foreign-language segments (`|<lang>=…`)? Such a clip is a language re-voice — kept. */
export function clipVoiceHasNative(stored: string | null | undefined): boolean {
  return Object.keys(parseClipVoice(stored)?.native ?? {}).length > 0;
}

const same = (a: string, b: string) => {
  const [pa, va] = a.split("/"), [pb, vb] = b.split("/");
  return pa === pb && va.toLowerCase() === vb.toLowerCase();
};

/**
 * Is the stored clip already on the target voice? True only for a SINGLE narrator equal to the target (and every native language
 * of the target present with the same voice). Unknown / mixed / other → false (the re-voicer may re-voice it).
 */
export function clipVoiceSatisfies(stored: string | null | undefined, target: string | { narrator: string; native?: Record<string, string> }): boolean {
  const want = typeof target === "string" ? { narrator: target } : target;
  const have = parseClipVoice(stored);
  if (!have || have.narrator.length !== 1 || !same(have.narrator[0], want.narrator)) return false;
  return Object.entries(want.native ?? {}).every(([lang, label]) => !!have.native?.[lang] && same(have.native[lang], label));
}

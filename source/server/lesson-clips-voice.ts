import { clipVoiceHasNative, clipVoiceLabel, clipVoiceSatisfies, formatClipVoice } from "../shared/clip-voice";
import type { ClipDeps } from "./lesson-clips";

/**
 * KISFILM-KLIP-HANG-TAROLAS: which voice narrated a chapter. The provider chain tags every audio with its provider (`tts`) and voice
 * name (`ttsVoice`); the recorder remembers provider → voice for the chapter, and the finished (unified) scenes' `tts` give the label.
 */
export type ChapterVoiceRecorder = { deps: ClipDeps; label: (scenes: ReadonlyArray<{ tts?: string }>) => string | null };

export function recordChapterVoice(deps: ClipDeps): ChapterVoiceRecorder {
  const names = new Map<string, string>();
  // KISFILM-NYELVI-NATIV-HANG: the native chain's provider tags and, per language, how often each native label spoke.
  const nativeTags = new Set<string>();
  const native = new Map<string, Map<string, number>>();
  const speech = deps.speech, foreignSpeech = deps.foreignSpeech;
  let wrapped: ClipDeps = speech ? { ...deps, speech: async (text, voice, opts) => {
    const bytes = await speech(text, voice, opts);
    if (bytes.tts && bytes.ttsVoice) names.set(bytes.tts, bytes.ttsVoice);
    return bytes;
  } } : deps;
  if (foreignSpeech) wrapped = { ...wrapped, foreignSpeech: async (text, lang) => {
    const bytes = await foreignSpeech(text, lang);
    if (bytes.tts) nativeTags.add(bytes.tts);
    const label = clipVoiceLabel(bytes.tts, bytes.ttsVoice);
    if (label) { const m = native.get(lang.code) ?? new Map<string, number>(); m.set(label, (m.get(label) ?? 0) + 1); native.set(lang.code, m); }
    return bytes;
  } };
  const byUse = (counts: Map<string, number>) => [...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)! || a.localeCompare(b));
  return {
    deps: wrapped,
    label: (scenes) => {
      if (!scenes.length) return null;
      const labels: string[] = [];
      for (const scene of scenes) {
        // A step spoken only by the native chain (all of its text foreign) has no narrator — it does not count as one.
        if (scene.tts && nativeTags.has(scene.tts) && !names.has(scene.tts)) continue;
        // A scene without a provider tag or a provider without a voice name → unknown, no guess.
        const label = clipVoiceLabel(scene.tts, scene.tts ? names.get(scene.tts) : undefined);
        if (!label) return null;
        labels.push(label);
      }
      // Most used first (a mixed clip after a failed unification lists the majority voice first).
      const counts = new Map<string, number>();
      for (const l of labels) counts.set(l, (counts.get(l) ?? 0) + 1);
      return formatClipVoice({ narrator: byUse(counts), native: Object.fromEntries([...native].map(([lang, m]) => [lang, byUse(m)[0]])) });
    },
  };
}

/** #395: never infer a missing label or replace a native-language segment. */
export function isAccentedHungarianClip(voice: string | null | undefined, native: boolean): boolean {
  return !native && (voice === "gemini/Aoede" || voice === "openai/nova");
}

/**
 * Re-voicer work list: the clips not done yet and NOT already on one of the `keep` voices (the target, plus e.g. the owner-chosen
 * narrators); `skipped` = already on a kept voice. Unknown (NULL) / mixed / other voices are re-voiced.
 * KISFILM-NYELVI-NATIV-HANG: a clip with native foreign segments (`|<lang>=` in the label, or `native` — the code clip has
 * `langSpans`) is never handed to a narrator re-voicer: it would overwrite the native voice.
 */
export function revoiceTodo(rows: ReadonlyArray<{ lessonId: string; sectionIndex: number; voice: string | null; native?: boolean }>, keep: string | readonly string[], done: readonly string[] = []): { todo: Array<{ id: string; idx: number }>; skipped: number } {
  const targets = typeof keep === "string" ? [keep] : keep;
  const finished = new Set(done);
  let skipped = 0;
  const todo: Array<{ id: string; idx: number }> = [];
  for (const r of rows) {
    if (finished.has(`${r.lessonId}:${r.sectionIndex}`)) continue;
    if (r.native || clipVoiceHasNative(r.voice) || targets.some((t) => clipVoiceSatisfies(r.voice, t))) { skipped++; continue; }
    todo.push({ id: r.lessonId, idx: r.sectionIndex });
  }
  return { todo, skipped };
}

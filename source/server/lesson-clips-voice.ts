import { clipVoiceLabel, clipVoiceSatisfies, formatClipVoice } from "../shared/clip-voice";
import type { ClipDeps } from "./lesson-clips";

/**
 * KISFILM-KLIP-HANG-TAROLAS: which voice narrated a chapter. The provider chain tags every audio with its provider (`tts`) and voice
 * name (`ttsVoice`); the recorder remembers provider → voice for the chapter, and the finished (unified) scenes' `tts` give the label.
 */
export type ChapterVoiceRecorder = { deps: ClipDeps; label: (scenes: ReadonlyArray<{ tts?: string }>) => string | null };

export function recordChapterVoice(deps: ClipDeps): ChapterVoiceRecorder {
  const names = new Map<string, string>();
  const speech = deps.speech;
  const wrapped: ClipDeps = speech ? { ...deps, speech: async (text, voice, opts) => {
    const bytes = await speech(text, voice, opts);
    if (bytes.tts && bytes.ttsVoice) names.set(bytes.tts, bytes.ttsVoice);
    return bytes;
  } } : deps;
  return {
    deps: wrapped,
    label: (scenes) => {
      if (!scenes.length) return null;
      const labels: string[] = [];
      for (const scene of scenes) {
        // A scene without a provider tag or a provider without a voice name → unknown, no guess.
        const label = clipVoiceLabel(scene.tts, scene.tts ? names.get(scene.tts) : undefined);
        if (!label) return null;
        labels.push(label);
      }
      // Most used first (a mixed clip after a failed unification lists the majority voice first).
      const counts = new Map<string, number>();
      for (const l of labels) counts.set(l, (counts.get(l) ?? 0) + 1);
      return formatClipVoice({ narrator: [...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)! || a.localeCompare(b)) });
    },
  };
}

/**
 * Re-voicer work list: the clips not done yet and NOT already on one of the `keep` voices (the target, plus e.g. the owner-chosen
 * narrators); `skipped` = already on a kept voice. Unknown (NULL) / mixed / other voices are re-voiced.
 */
export function revoiceTodo(rows: ReadonlyArray<{ lessonId: string; sectionIndex: number; voice: string | null }>, keep: string | readonly string[], done: readonly string[] = []): { todo: Array<{ id: string; idx: number }>; skipped: number } {
  const targets = typeof keep === "string" ? [keep] : keep;
  const finished = new Set(done);
  let skipped = 0;
  const todo: Array<{ id: string; idx: number }> = [];
  for (const r of rows) {
    if (finished.has(`${r.lessonId}:${r.sectionIndex}`)) continue;
    if (targets.some((t) => clipVoiceSatisfies(r.voice, t))) { skipped++; continue; }
    todo.push({ id: r.lessonId, idx: r.sectionIndex });
  }
  return { todo, skipped };
}

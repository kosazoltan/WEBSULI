import { hasLangMarks, langSegments, stripLangMarks, type ClipForeignLang } from "../shared/clip-lang";
import { LANG_GATE, langGateProblems } from "../shared/clip-lang-gate";
import { clip2Schema, type Clip2 } from "../shared/lesson-clip";
import type { ClipBandStyle } from "../shared/clip-style";
import { CLIP_UNIT_USD, narrationTempo, speakChecked, unifyVoice, type ClipDeps, type PutMedia } from "./lesson-clips";
import { recordChapterVoice } from "./lesson-clips-voice";

/**
 * KISFILM-NYELVI-NATIV-HANG (spec docs/specs/2026-12-03-kisfilm-nyelvi-nativ-hang.md): the narration of a language-lesson step
 * with marked foreign segments ([en]…[/en]). Hungarian segments → the Hungarian narrator chain (`base`, with its `only` for
 * KISFILM-HANG-EGYSEG), foreign segments → the NATIVE voice chain (`foreignSpeech`) — articulated: a closing mark, slowed and
 * padded in the join. Unmarked text goes to `base` unchanged. A foreign segment is never sent to the Hungarian chain: without a
 * native chain the step fails.
 */
export function nativeSegmentSpeech(base: NonNullable<ClipDeps["speech"]>, deps: Pick<ClipDeps, "foreignSpeech" | "concat" | "ttsOrder">, lang: ClipForeignLang): NonNullable<ClipDeps["speech"]> {
  return async (text, voice, opts) => {
    // nyelvkapu (owner rule 2026-12-05) — the last line: a text failing the language gate reaches no voice (no accented audio).
    const gate = langGateProblems(text, lang.code);
    if (gate.length) throw new Error(`${LANG_GATE}: ${gate.join("; ")} — a szöveg nem szintetizálódik (akcentus-tilalom)`);
    if (!hasLangMarks(text)) return base(text, voice, opts);
    const { foreignSpeech, concat } = deps;
    if (!foreignSpeech || !concat) throw new Error(`natív hang (${lang.locale}): nincs natív hangszolgáltató — idegen szöveget magyar hang nem olvashat`);
    // KISFILM-NYELVI-SZEGMENS-OSSZEVONAS: two foreign segments of one language with only punctuation / spaces between them
    // ("[en]he[/en], [en]she[/en]") are ONE native call ("he, she.") — one articulation pause instead of two.
    const merged: Array<{ lang: string | null; text: string }> = [];
    for (const s of langSegments(text)) {
      const prev = merged[merged.length - 1], gap = merged[merged.length - 2];
      if (s.lang && prev && !prev.lang && gap?.lang === s.lang && !/[\p{L}\p{N}]/u.test(prev.text) && s.text.trim()) {
        merged.pop();
        gap.text = `${gap.text.trimEnd()}${prev.text.trim() ? prev.text.trim() + " " : " "}${s.text.trim()}`;
        continue;
      }
      merged.push({ ...s });
    }
    const segments = merged.flatMap((s): Array<{ lang: string | null; text: string }> => {
      if (s.lang) return s.text.trim() ? [{ lang: s.lang, text: articulated(s.text, lang.code) }] : [];
      // A Hungarian rest without letters / digits (a lone "." after the foreign phrase) is not spoken.
      const hu = s.text.replace(/^[\s,;:.!?…–-]+/u, "").trim();
      return /[\p{L}\p{N}]/u.test(hu) ? [{ lang: null, text: hu }] : [];
    });
    const parts: Array<{ bytes: Buffer & { tts?: string; usd?: number }; foreign: boolean; text: string }> = [];
    for (const seg of segments) {
      parts.push(seg.lang ? { bytes: await foreignSpeech(seg.text, lang), foreign: true, text: seg.text } : { bytes: await base(seg.text, voice, opts), foreign: false, text: seg.text });
    }
    // KISFILM-HANG-EGYSEG inside one step: Hungarian parts from different providers are re-spoken on the one later in the chain.
    const order = deps.ttsOrder ?? [];
    const huTags = [...new Set(parts.flatMap((p) => (!p.foreign && p.bytes.tts ? [p.bytes.tts] : [])))];
    let usd = parts.reduce((sum, p) => sum + (typeof p.bytes.usd === "number" ? p.bytes.usd : CLIP_UNIT_USD.speech), 0);
    let huTag = huTags[0];
    if (huTags.length > 1) {
      huTag = [...huTags].sort((a, b) => order.indexOf(b) - order.indexOf(a))[0];
      for (const p of parts) {
        if (p.foreign || p.bytes.tts === huTag) continue;
        p.bytes = await base(p.text, voice, { ...opts, only: huTag });
        usd += typeof p.bytes.usd === "number" ? p.bytes.usd : CLIP_UNIT_USD.speech;
      }
    }
    // KISFILM-NYELVI-SZEGMENS-OSSZEVONAS: every part loses its own TTS silence; the foreign parts keep the 0.3 s pause (gapMs).
    const joined = await concat(parts.map((p) => (p.foreign ? { bytes: p.bytes, tempo: lang.tempo, padMs: lang.gapMs, trim: true } : { bytes: p.bytes, trim: true })));
    return Object.assign(joined, { tts: huTag ?? parts.find((p) => p.foreign)?.bytes.tts, usd });
  };
}

/** "Tagolva": the foreign phrase ends with a closing mark, so the native voice reads it as a complete, clearly ended unit. */
export function articulated(text: string, code = ""): string {
  let t = text.trim();
  // Measured (probe 2026-12-03): the English voice reads a lone "I." / "I" as the Roman numeral ("one"); "i." is the pronoun.
  if (code === "en" && t === "I") t = "i";
  return /[.!?…]$/u.test(t) ? t : `${t}.`;
}

/**
 * KISFILM-NYELVI-NATIV-HANG re-voice of a stored VIDEO (v2) language clip: the shots / videos / overlays stay, every scene gets a
 * new narration from `texts` (the marked say — foreign segments native, the rest the Hungarian narrator), the narrator tempo,
 * and one voice for the whole clip (KISFILM-HANG-EGYSEG). The stored `say` is the plain text (subtitle). `voice`: the stored label
 * (narrator + `|<lang>=` native, KISFILM-KLIP-HANG-TAROLAS).
 */
export async function revoiceVideoClipNative(clip: Clip2, texts: readonly string[], voice: ClipBandStyle["voice"], lang: ClipForeignLang, deps: ClipDeps, putMedia: PutMedia, only?: string): Promise<{ clip: Clip2; stats: { speeches: number; audioRetries: number; ttsUsd: number; bytes: number }; voice: string | null } | { problems: string[]; stats: { speeches: number; audioRetries: number; ttsUsd: number; bytes: number } }> {
  const stats = { speeches: 0, audioRetries: 0, ttsUsd: 0, bytes: 0 };
  const voices = recordChapterVoice(deps);
  deps = voices.deps;
  if (!deps.speech) return { problems: ["hang: nincs hangszolgáltató"], stats };
  if (texts.length !== clip.scenes.length) return { problems: ["a jelenetszám eltér"], stats };
  const base = deps.speech, foreign = deps.foreignSpeech;
  // Every provider call that completed is paid, even when the scene fails later: meter at the leaf (Codex review #882).
  const paid = { usd: 0 };
  const meter = (bytes: Buffer & { usd?: number }) => { paid.usd += typeof bytes.usd === "number" ? bytes.usd : CLIP_UNIT_USD.speech; return bytes; };
  const pinned: NonNullable<ClipDeps["speech"]> = async (text, v, opts) => meter(await base(text, v, { ...opts, only: opts?.only ?? only }));
  const speech = nativeSegmentSpeech(pinned, foreign ? { ...deps, foreignSpeech: async (text, l) => meter(await foreign(text, l)) } : deps, lang);
  const put: PutMedia = async (kind, mime, bytes) => { stats.bytes += bytes.length; return putMedia(kind, mime, bytes); };
  const scenes: Array<Clip2["scenes"][number] & { tts?: string; marked: string }> = [];
  try {
    for (const [i, scene] of clip.scenes.entries()) {
      const spoken = await speakChecked(texts[i], voice, { speech, hear: deps.hear });
      stats.speeches += spoken.attempts; stats.audioRetries += spoken.attempts - 1; stats.ttsUsd += spoken.usd;
      const bytes = await narrationTempo(spoken.bytes, deps);
      const ms = deps.audioMs(bytes);
      scenes.push({ ...scene, say: stripLangMarks(texts[i]).trim(), audio: await put("audio", "audio/mpeg", bytes), ms: ms >= 500 ? Math.min(60_000, ms) : undefined, tts: (spoken.bytes as Buffer & { tts?: string }).tts, marked: texts[i] });
    }
    await unifyVoice(scenes, voice, { ...deps, speech }, put, stats, { text: (s) => (s as { say: string; marked?: string }).marked ?? s.say });
  } catch (error) {
    return { problems: [`hang: ${error instanceof Error ? error.message : String(error)}`], stats };
  } finally {
    stats.ttsUsd = Math.max(stats.ttsUsd, paid.usd);
  }
  const parsed = clip2Schema.safeParse({ ...clip, scenes: scenes.map(({ tts: _tts, marked: _marked, ...s }) => s) });
  if (!parsed.success) return { problems: parsed.error.issues.slice(0, 6).map((x) => `${x.path.join(".")}: ${x.message}`), stats };
  return { clip: parsed.data, stats, voice: voices.label(scenes) };
}

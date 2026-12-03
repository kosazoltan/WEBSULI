import { hasLangMarks, langSegments, type ClipForeignLang } from "../shared/clip-lang";
import { CLIP_UNIT_USD, type ClipDeps } from "./lesson-clips";

/**
 * KISFILM-NYELVI-NATIV-HANG (spec docs/specs/2026-12-03-kisfilm-nyelvi-nativ-hang.md): the narration of a language-lesson step
 * with marked foreign segments ([en]…[/en]). Hungarian segments → the Hungarian narrator chain (`base`, with its `only` for
 * KISFILM-HANG-EGYSEG), foreign segments → the NATIVE voice chain (`foreignSpeech`) — articulated: a closing mark, slowed and
 * padded in the join. Unmarked text goes to `base` unchanged. A foreign segment is never sent to the Hungarian chain: without a
 * native chain the step fails.
 */
export function nativeSegmentSpeech(base: NonNullable<ClipDeps["speech"]>, deps: Pick<ClipDeps, "foreignSpeech" | "concat" | "ttsOrder">, lang: ClipForeignLang): NonNullable<ClipDeps["speech"]> {
  return async (text, voice, opts) => {
    if (!hasLangMarks(text)) return base(text, voice, opts);
    const { foreignSpeech, concat } = deps;
    if (!foreignSpeech || !concat) throw new Error(`natív hang (${lang.locale}): nincs natív hangszolgáltató — idegen szöveget magyar hang nem olvashat`);
    const segments = langSegments(text).flatMap((s): Array<{ lang: string | null; text: string }> => {
      if (s.lang) return s.text.trim() ? [{ lang: s.lang, text: articulated(s.text) }] : [];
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
    const joined = await concat(parts.map((p) => (p.foreign ? { bytes: p.bytes, tempo: lang.tempo, padMs: lang.gapMs } : { bytes: p.bytes })));
    return Object.assign(joined, { tts: huTag ?? parts.find((p) => p.foreign)?.bytes.tts, usd });
  };
}

/** "Tagolva": the foreign phrase ends with a closing mark, so the native voice reads it as a complete, clearly ended unit. */
export function articulated(text: string): string {
  const t = text.trim();
  return /[.!?…]$/u.test(t) ? t : `${t}.`;
}

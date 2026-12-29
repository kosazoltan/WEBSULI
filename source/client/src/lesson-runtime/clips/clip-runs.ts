import type { Clip2 } from "@shared/lesson-clip";
import { isCodeClip, type CodeClip } from "@shared/clip-scene";
import { isMovieClip, type MovieClip } from "@shared/lesson-movie";
import type { Section } from "@shared/lesson-schema";

/** KISFILM-KODBOL K2: a lejátszási lista egymás utáni, azonos fajtájú szakaszai (vegyes leckében videós, kódos és vegyes videófilmek). */
export type ClipItem = { sectionIndex: number; heading: string; clip: Clip2 | CodeClip | MovieClip; section?: Section };
type Entry<C> = { sectionIndex: number; heading: string; clip: C };
export type ClipRun = { kind: "v2"; items: Array<ClipItem & { clip: Clip2 }> } | { kind: "code"; items: Array<Entry<CodeClip>> } | { kind: "movie"; items: Array<Entry<MovieClip>> };

export function clipRuns(items: readonly ClipItem[]): ClipRun[] {
  const runs: ClipRun[] = [];
  for (const it of items) {
    const last = runs[runs.length - 1], place = { sectionIndex: it.sectionIndex, heading: it.heading };
    if (isMovieClip(it.clip)) {
      const entry = { ...place, clip: it.clip };
      if (last?.kind === "movie") last.items.push(entry); else runs.push({ kind: "movie", items: [entry] });
    } else if (isCodeClip(it.clip)) {
      const entry = { ...place, clip: it.clip };
      if (last?.kind === "code") last.items.push(entry); else runs.push({ kind: "code", items: [entry] });
    } else {
      const entry = { ...it, clip: it.clip };
      if (last?.kind === "v2") last.items.push(entry); else runs.push({ kind: "v2", items: [entry] });
    }
  }
  return runs;
}

/** A lista első elmondott sora (a hangelem a gombnyomásban indul — iOS). */
export const firstLine = (clip: ClipItem["clip"]) => (isMovieClip(clip) || isCodeClip(clip) ? clip.steps[0] : clip.scenes[0]);

import type { Clip2 } from "@shared/lesson-clip";
import { isCodeClip, type CodeClip } from "@shared/clip-scene";
import type { Section } from "@shared/lesson-schema";

/** KISFILM-KODBOL K2: a lejátszási lista egymás utáni, azonos fajtájú szakaszai (vegyes leckében videós és kódos kisfilmek). */
export type ClipItem = { sectionIndex: number; heading: string; clip: Clip2 | CodeClip; section?: Section };
export type ClipRun = { kind: "v2"; items: Array<ClipItem & { clip: Clip2 }> } | { kind: "code"; items: Array<{ sectionIndex: number; heading: string; clip: CodeClip }> };

export function clipRuns(items: readonly ClipItem[]): ClipRun[] {
  const runs: ClipRun[] = [];
  for (const it of items) {
    const last = runs[runs.length - 1];
    if (isCodeClip(it.clip)) {
      const entry = { sectionIndex: it.sectionIndex, heading: it.heading, clip: it.clip };
      if (last?.kind === "code") last.items.push(entry); else runs.push({ kind: "code", items: [entry] });
    } else {
      const entry = { ...it, clip: it.clip };
      if (last?.kind === "v2") last.items.push(entry); else runs.push({ kind: "v2", items: [entry] });
    }
  }
  return runs;
}

/** A lista első elmondott sora (a hangelem a gombnyomásban indul — iOS). */
export const firstLine = (clip: Clip2 | CodeClip) => (isCodeClip(clip) ? clip.steps[0] : clip.scenes[0]);

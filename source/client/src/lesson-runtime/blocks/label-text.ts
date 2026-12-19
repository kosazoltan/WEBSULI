/**
 * HALMAZ-ABRA-FELIRAT-ATFEDES (docs/specs/2026-12-07-halmaz-abra-felirat.md): text measuring for SVG figure labels, which cannot
 * wrap by themselves. Shared by the set (venn-layout.ts) and bar chart (bar-layout.ts) layouts.
 */

/** Conservative advance width of one character, in em (bold Lexend measured ≈ 0.6 em on average lowercase text). */
function charEm(ch: string): number {
  if (/[ilj.,:;'’!|()[\]\-–]/.test(ch)) return 0.34;
  if (ch === " ") return 0.3;
  if (/[fIrt]/.test(ch)) return 0.42;
  if (/[mwMW]/.test(ch)) return 0.92;
  if (/[A-ZÁÉÍÓÖŐÚÜŰ]/.test(ch)) return 0.72;
  if (/[0-9]/.test(ch)) return 0.62;
  return 0.6;
}

export function textWidth(text: string, size: number, bold: boolean): number {
  let em = 0;
  for (const ch of text) em += charEm(ch);
  // Never narrower than a uniform 0.62 em per character: a short run of narrow letters is no excuse for a tight box.
  return Math.max(em * (bold ? 1.08 : 1), [...text].length * 0.62) * size;
}

/** Greedy word wrap to `max` units; a single word wider than `max` is split with a hyphen. */
export function wrapText(text: string, max: number, size: number, bold: boolean): string[] {
  const lines: string[] = [];
  let cur = "";
  const pushWord = (word: string) => {
    let rest = word;
    while (rest.length > 1 && textWidth(rest, size, bold) > max) {
      let cut = rest.length - 1;
      while (cut > 1 && textWidth(rest.slice(0, cut) + "-", size, bold) > max) cut--;
      lines.push(rest.slice(0, cut) + "-");
      rest = rest.slice(cut);
    }
    cur = rest;
  };
  for (const word of text.trim().split(/\s+/)) {
    const next = cur ? `${cur} ${word}` : word;
    if (textWidth(next, size, bold) <= max) cur = next;
    else {
      if (cur) lines.push(cur);
      cur = "";
      pushWord(word);
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

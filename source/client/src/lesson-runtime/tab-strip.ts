/**
 * MOBIL-P3-APROSAGOK R4 (docs/specs/2026-12-09-mobil-p3-aprosagok.md): on a narrow phone the six lesson tabs form a
 * sideways-scrolling strip. When a tab is selected from outside the strip (e.g. the lesson body's "Kiejtés" entry), keep the
 * selected tab inside the visible part of the strip; a strip that does not overflow, or an already visible tab, is left alone.
 */
export type StripTab = { offsetLeft: number; offsetWidth: number; parentElement: { scrollLeft: number; scrollWidth: number; clientWidth: number } | null };

export function revealTab(tab: StripTab | null) {
  const strip = tab?.parentElement;
  if (!tab || !strip || strip.scrollWidth <= strip.clientWidth) return;
  const left = tab.offsetLeft, right = left + tab.offsetWidth;
  if (left < strip.scrollLeft || right > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = Math.max(0, left - (strip.clientWidth - tab.offsetWidth) / 2);
}

import { ArrowRight } from "lucide-react";

/**
 * MOBIL-KOZMETIKAI-KOR (docs/specs/2026-12-07-mobil-kozmetikai-kor.md, C2): at the end of a clip the learner gets a clear way
 * forward ("Tovább a leckéhez" closes the player) instead of only "Újra az elejéről" and having to find the small X.
 */
export function ClipEndContinue({ onContinue }: { onContinue: () => void }) {
  return <button type="button" className="clip-continue-btn" onClick={onContinue} data-testid="clip-continue">
    <span>Tovább a leckéhez</span><ArrowRight size={20} aria-hidden />
  </button>;
}

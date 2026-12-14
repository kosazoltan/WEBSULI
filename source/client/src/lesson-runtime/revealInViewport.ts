import { useCallback, useEffect, useRef } from "react";

/**
 * MOBIL-KIERTEKELES-LATOTER (docs/specs/2026-12-09-mobil-kiertekeles-latoter.md): feedback that appears after a tap (the
 * "unfinished round" question, the result) must be on screen. Measured on a 360×640 phone: the confirm buttons appeared at
 * top=724/784 px and the result 6157 px below the viewport — the child saw no change at all.
 */
export type RevealBlock = "nearest" | "center" | "start";

/** Smooth scrolling unless the learner asked the system for reduced motion. */
export function revealBehavior(): ScrollBehavior {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}

function fullyVisible(element: Element): boolean {
  const r = element.getBoundingClientRect();
  return r.height > 0 && r.top >= 0 && r.left >= 0 && r.bottom <= window.innerHeight && r.right <= window.innerWidth;
}

/**
 * Scrolls `scrollTarget` into view (only when it is not already fully visible, so a desktop layout does not jump) and then
 * focuses `focusTarget` without a second, instant scroll that would cut the smooth one short.
 */
export function revealInViewport(scrollTarget: HTMLElement | null | undefined, block: RevealBlock, focusTarget: HTMLElement | null | undefined = scrollTarget): void {
  if (!scrollTarget) return;
  if (!fullyVisible(scrollTarget)) scrollTarget.scrollIntoView?.({ block, inline: "nearest", behavior: revealBehavior() });
  focusTarget?.focus({ preventScroll: true });
}

/**
 * Reveals a result once it is shown after the learner's own finish: call `request()` in the finish handler and put `ref` on
 * the result title (`tabIndex={-1}`). A round that is already finished when the view loads is not scrolled to.
 */
export function useRevealWhenShown<T extends HTMLElement>(shown: boolean) {
  const ref = useRef<T>(null);
  const requested = useRef(false);
  useEffect(() => {
    if (!shown || !requested.current) return;
    requested.current = false;
    revealInViewport(ref.current, "center");
  }, [shown]);
  const request = useCallback(() => { requested.current = true; }, []);
  return { ref, request };
}

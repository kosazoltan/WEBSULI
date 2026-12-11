/**
 * G-15a (PR #834 review): the one-off warm-up draw of the asteroid scene renders a frame and clears the canvas. It belongs to the
 * menu's reading time only — once a run started ("play" / "over") it would blank the live game canvas and push the warm-up work
 * into the first play frames, so it is skipped.
 */
export function warmDrawAllowed(phase: string, sceneDisposed: boolean): boolean {
  return !sceneDisposed && (phase === "intro" || phase === "grade");
}

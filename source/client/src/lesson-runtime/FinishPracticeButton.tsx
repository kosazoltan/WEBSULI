import { useEffect, useRef, useState } from "react";
import { revealInViewport } from "./revealInViewport";

/** An unfinished exercise is not silently turned into a failing grade. */
export function FinishPracticeButton({ unanswered, total, onFinish, onContinue, children, className, disabled }: {
  unanswered: number; total: number; onFinish: () => void; onContinue?: () => void;
  children: string; className?: string; disabled?: boolean;
}) {
  const [confirm, setConfirm] = useState(false);
  const group = useRef<HTMLDivElement>(null);
  const asking = confirm && !disabled;
  // MOBIL-KIERTEKELES-LATOTER: on a phone the question appeared below the screen (tap, no visible change) — bring it into
  // view and focus the safe answer.
  useEffect(() => { if (asking) revealInViewport(group.current, "nearest", group.current?.querySelector("button")); }, [asking]);
  return <div className="practice-finish">
    <p>{total - unanswered} megválaszolt · {unanswered} megválaszolatlan kérdés</p>
    <button className={className} disabled={disabled} onClick={() => unanswered ? setConfirm(true) : onFinish()}>{children}</button>
    {asking && <div ref={group} role="group" aria-label="Hiányos kör lezárása">
      <p>Még {unanswered} kérdésre nem válaszoltál. Lezáráskor ezek nulla pontot érnek. Folytatod a kitöltést?</p>
      <button className={className} onClick={() => { setConfirm(false); onContinue?.(); }}>Folytatom a kitöltést</button>
      <button className={className} onClick={() => { setConfirm(false); onFinish(); }}>Lezárom a kihagyásokkal</button>
    </div>}
  </div>;
}
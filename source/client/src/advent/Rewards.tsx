/**
 * Advent calendar — points and rewards (docs/specs/2026-12-01-advent-pont.md P1–P5): the points bar, the celebration after a right
 * answer, the praise view of an already solved door and the "Adventi csillag" gift. The points always come from the server state
 * (the client never counts them). Animation is CSS only (transform / opacity) and is switched off under `prefers-reduced-motion`.
 */
import type { CSSProperties } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Gift, Printer } from "lucide-react";
import { doorArtId } from "@shared/advent/art";
import { ADVENT_GIFT_POINTS, ADVENT_POINTS_PER_DOOR, adventGiftEarned } from "@shared/advent/points";
import AdventArt from "@/advent/AdventArt";
import { escapeMissedByLayer } from "@/advent/dialog-escape";

const SPARKS = ["✨", "❄️", "⭐", "✨", "❄️", "⭐", "✨", "❄️"];
const PRAISE = ["Ügyes vagy!", "Szuper megfejtés!", "Nagyon ügyes!", "Remek munka!"];
const GIFT_SEEN_KEY = "websuli.advent.star-gift-seen.";

/** Whether the one-time gift surprise already played on this device this season (storage errors: treat as not seen). */
export function starGiftSeen(season: number): boolean {
  try { return window.localStorage.getItem(GIFT_SEEN_KEY + season) === "1"; } catch { return false; }
}
export function markStarGiftSeen(season: number): void {
  try { window.localStorage.setItem(GIFT_SEEN_KEY + season, "1"); } catch { /* private mode: the surprise may play again */ }
}

function Sparkles() {
  return (
    <span className="advent-sparks" aria-hidden="true">
      {SPARKS.map((spark, i) => <span key={i} className="advent-spark" style={{ "--spark-i": i } as CSSProperties}>{spark}</span>)}
    </span>
  );
}

export function PointsBar({ points, onGift }: { points: number; onGift: (opener: HTMLElement) => void }) {
  const earned = adventGiftEarned(points);
  const shown = Math.min(points, ADVENT_GIFT_POINTS);
  return (
    <div className="advent-points" data-testid="advent-points">
      <span className="advent-points__label">⭐ {earned ? `${points} pont` : `${points} / ${ADVENT_GIFT_POINTS} pont az ajándékig`}</span>
      <span className="advent-points__track" role="progressbar" aria-label="Pontok az ajándékig" aria-valuemin={0} aria-valuemax={ADVENT_GIFT_POINTS} aria-valuenow={shown}>
        <span className="advent-points__fill" style={{ transform: `scaleX(${shown / ADVENT_GIFT_POINTS})` }} />
      </span>
      {earned ? (
        <button type="button" className="advent-btn advent-btn--ghost" data-testid="advent-gift-open" onClick={(e) => onGift(e.currentTarget)}>
          <Gift aria-hidden="true" /> Ajándékod
        </button>
      ) : null}
    </div>
  );
}

/** Shown in the answer feedback right after a newly recorded right answer. */
export function Celebrate({ points }: { points: number | undefined }) {
  return (
    <div className="advent-celebrate" data-testid="advent-celebrate">
      <Sparkles />
      <p className="advent-celebrate__text">Szuper megfejtés! <strong>+{ADVENT_POINTS_PER_DOOR} pont</strong></p>
      {typeof points === "number" ? <p className="advent-celebrate__total">Összesen: ⭐ {points} pont</p> : null}
    </div>
  );
}

type Closing = { onClose: () => void; onClosed: () => void };

/** A solved door opens this praise view instead of the question again (P2). */
export function PraiseDialog({ day, points, onClose, onClosed }: { day: number | null; points: number | undefined } & Closing) {
  return (
    <Dialog.Root open={day !== null} onOpenChange={(next) => { if (!next) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="advent-overlay" />
        <Dialog.Content
          className="advent-dialog advent-praise" data-testid="advent-praise" aria-describedby="advent-praise-text"
          onCloseAutoFocus={(event) => { event.preventDefault(); onClosed(); }}
          onKeyDown={(event) => { if (escapeMissedByLayer(event)) onClose(); }}
        >
          {day !== null ? (
            <>
              <Dialog.Title className="advent-dialog__title">{day}. ablak · megfejtve</Dialog.Title>
              <div className="advent-praise__stage">
                <AdventArt id={doorArtId(day)} className="advent-praise__art" />
                <Sparkles />
              </div>
              <p id="advent-praise-text" className="advent-celebrate__text">
                {PRAISE[day % PRAISE.length]} Ezt az ablakot már megfejtetted, ezért világít. <strong>+{ADVENT_POINTS_PER_DOOR} pont</strong>
              </p>
              {typeof points === "number" ? <p className="advent-celebrate__total">Összesen: ⭐ {points} pont</p> : null}
              <Dialog.Close asChild><button type="button" className="advent-btn advent-btn--primary" data-testid="advent-praise-close">Bezárás</button></Dialog.Close>
            </>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function printCertificate(): void {
  // Only the certificate prints, and only while this class is on <body> (advent.css is loaded on the home page too).
  document.body.classList.add("advent-print");
  const done = () => { document.body.classList.remove("advent-print"); window.removeEventListener("afterprint", done); };
  window.addEventListener("afterprint", done);
  window.print();
}

/** The 100-point gift (P5): a gift box that opens once (`surprise`), and the "Adventi csillag" mini certificate that stays available. */
export function StarGiftDialog({ open, surprise, firstName, dateLabel, onClose, onClosed }: { open: boolean; surprise: boolean; firstName: string | null; dateLabel: string } & Closing) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="advent-overlay" />
        <Dialog.Content
          className="advent-dialog advent-star-gift" data-testid="advent-star-gift" data-surprise={surprise ? "true" : "false"} aria-describedby="advent-star-gift-text"
          onCloseAutoFocus={(event) => { event.preventDefault(); onClosed(); }}
          onKeyDown={(event) => { if (escapeMissedByLayer(event)) onClose(); }}
        >
          <Dialog.Title className="advent-dialog__title">{surprise ? "Meglepetés! Megvan a 100 pont!" : "Az ajándékod"}</Dialog.Title>
          {surprise ? (
            <div className="advent-giftbox" aria-hidden="true">
              <span className="advent-giftbox__lid" />
              <span className="advent-giftbox__box" />
              <Sparkles />
            </div>
          ) : null}
          <div className="advent-certificate" data-testid="advent-certificate">
            <p className="advent-certificate__badge" aria-hidden="true">★</p>
            <p className="advent-certificate__title">Adventi csillag</p>
            <p className="advent-certificate__name">{firstName ? `${firstName}, összegyűjtötted` : "Összegyűjtötted"} a {ADVENT_GIFT_POINTS} pontot az adventi naptárban!</p>
            <p className="advent-certificate__date">{dateLabel}</p>
          </div>
          <p id="advent-star-gift-text" className="advent-celebrate__text">Gratulálunk! Az Adventi csillag a tiéd — kinyomtathatod, és megmutathatod otthon.</p>
          <button type="button" className="advent-btn advent-btn--ghost" data-testid="advent-star-gift-print" onClick={printCertificate}><Printer aria-hidden="true" /> Kinyomtatom</button>
          <Dialog.Close asChild><button type="button" className="advent-btn advent-btn--primary" data-testid="advent-star-gift-close">Bezárás</button></Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

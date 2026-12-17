import { useEffect, useState, type CSSProperties, type ReactNode } from "react";

import { JoystickSideContext } from "../handedness";
import { useAutoPause } from "./autoPause";
import { useOrientation } from "./orientation";
import RotateHint from "./RotateHint";
import { useTouchCapable } from "./touch";
import type { GameOrientationPreference, GameScreenState } from "./types";

/**
 * S2 / terv 4.5 — a játék gyökere. A meglévő `index.css` `.game-shell-fixed` szabályai (100dvh, görgetés
 * nélküli játéktér, biztonsági sáv a `main`-en) erre az osztályra és a `data-playing` /
 * `data-fixed-screen` attribútumokra épülnek, ezért ezek kötelezők.
 */

export type GameShellProps = {
  /** A gyökér `data-game` értéke: a játék MEGLÉVŐ értékét kell átadni (pl. "TornadoHunter200"). */
  gameId: string;
  joystickSide?: "left" | "right";
  state: GameScreenState;
  /** `data-fixed-screen`; alap: `state !== "start"`. */
  fixedScreen?: boolean;
  /** Alap "any"; ha mást kér, játék közben eltérő tájolásnál forgatási kérés jelenik meg. */
  orientation?: GameOrientationPreference;
  /** Lap háttérbe kerülése / elfordítás játék közben. */
  onAutoPause?: () => void;
  className?: string;
  /** A játék saját háttere ide kerül; alap a `--game-surface`. */
  style?: CSSProperties;
  children: ReactNode;
};

const noop = () => {};

export default function GameShell({
  gameId,
  joystickSide,
  state,
  fixedScreen,
  orientation = "any",
  onAutoPause,
  className = "",
  style,
  children,
}: GameShellProps) {
  const touch = useTouchCapable();
  const current = useOrientation();
  const [rotateDismissed, setRotateDismissed] = useState(false);
  const playing = state === "playing";
  const fixed = fixedScreen ?? state !== "start";

  useAutoPause(playing, onAutoPause ?? noop);

  // Új futásnál (vissza a kezdőképernyőre) a kérés újra megjelenhet.
  useEffect(() => {
    if (state === "start") setRotateDismissed(false);
  }, [state]);

  const wantRotate =
    orientation !== "any" && playing && current !== orientation && !rotateDismissed ? orientation : null;

  return (
    <div
      data-game={gameId}
      data-joystick-side={joystickSide}
      data-playing={playing || state === "paused" ? "true" : "false"}
      data-fixed-screen={fixed ? "true" : "false"}
      data-game-state={state}
      data-touch={touch ? "true" : "false"}
      className={`game-shell-fixed min-h-screen relative overflow-hidden text-white ${className}`}
      style={{ background: "var(--game-surface)", ...style }}
    >
      <JoystickSideContext.Provider value={joystickSide}>{children}</JoystickSideContext.Provider>
      {wantRotate && <RotateHint want={wantRotate} onContinue={() => setRotateDismissed(true)} />}
    </div>
  );
}

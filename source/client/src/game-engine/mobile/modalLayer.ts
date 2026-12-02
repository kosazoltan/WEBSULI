import { useEffect, useSyncExternalStore, type RefObject } from "react";

/**
 * S13 / átfogó review K1 + K3 — a portálos játék-fedőrétegek (szünet menü, eredményképernyő) közös modális
 * viselkedése, a kupon-lejárati párbeszéd (`CouponHud.tsx` `CouponExpiredOverlay`) mintájára:
 *  - nyitva a `body` többi gyereke `inert` (a játék, a kvíz-réteg, a magyarázókártya, egy késve érkező réteg is):
 *    se mutató, se fókusz, se képernyőolvasó nem éri el a háttér gombjait;
 *  - a fókusz a párbeszédben marad (Tab / Shift+Tab körbe jár, a kiszökő fókusz visszajön);
 *  - bezáráskor a fókusz visszakerül oda, ahol a megnyitás előtt volt.
 * A kupon-lejárat (`--game-z-coupon-expired`) mindenek fölött marad: azt nem tesszük inertté, és ha az már nyitva
 * van, ez a réteg nem nyúl a többi elemhez (a kupon-réteg kezeli őket).
 */

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function isCouponLayer(el: Element): boolean {
  return el.classList.contains("game-coupon-expired") || el.querySelector(".game-coupon-expired") !== null;
}

/** A nyitott réteg modális viselkedése. `layerRef` a `body` közvetlen gyereke (a portál gyökere). */
export function useModalLayer(open: boolean, layerRef: RefObject<HTMLElement | null>, dialogRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    if (!open || typeof document === "undefined") return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const inerted = new Set<HTMLElement>();

    const inertSiblings = () => {
      if (document.documentElement.dataset.gameCouponExpired === "true") return;
      const layer = layerRef.current;
      for (const el of Array.from(document.body.children)) {
        if (!(el instanceof HTMLElement) || el === layer || (layer && el.contains(layer))) continue;
        if (el.hasAttribute("inert") || isCouponLayer(el) || el.tagName === "SCRIPT") continue;
        el.setAttribute("inert", "");
        inerted.add(el);
      }
    };
    inertSiblings();
    // A megnyitás pillanatában a portál gyökere még nem biztos, hogy a DOM-ban van (animált belépés): a később
    // érkező testvérek (és a saját gyökér megjelenése) után újra lefut.
    const observer = new MutationObserver(inertSiblings);
    observer.observe(document.body, { childList: true });

    const keepFocus = (e: FocusEvent) => {
      const dialog = dialogRef.current;
      if (!dialog || document.documentElement.dataset.gameCouponExpired === "true") return;
      // A kupon-lejárati párbeszéd a jelzője beállítása ELŐTT már fókuszt kér: azt nem húzzuk vissza.
      if (e.target instanceof Element && e.target.closest(".game-coupon-expired")) return;
      if (e.target instanceof Node && !dialog.contains(e.target)) dialog.focus({ preventScroll: true });
    };
    document.addEventListener("focusin", keepFocus, true);

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || document.documentElement.dataset.gameCouponExpired === "true") return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const items = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (items.length === 0) {
        e.preventDefault();
        dialog.focus({ preventScroll: true });
        return;
      }
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === dialog || !dialog.contains(active))) {
        e.preventDefault();
        last.focus({ preventScroll: true });
      } else if (!e.shiftKey && (active === last || !dialog.contains(active))) {
        e.preventDefault();
        first.focus({ preventScroll: true });
      }
    };
    window.addEventListener("keydown", onKey);

    return () => {
      observer.disconnect();
      document.removeEventListener("focusin", keepFocus, true);
      window.removeEventListener("keydown", onKey);
      for (const el of inerted) el.removeAttribute("inert");
      if (opener && opener.isConnected && !opener.closest("[inert]")) opener.focus({ preventScroll: true });
    };
  }, [open, layerRef, dialogRef]);
}

/* ---------------- a szünet menü nyitott állapota (a magyarázókártya ehhez igazodik, K3) ---------------- */

let pauseOpenCount = 0;
let resultOpenCount = 0;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

/** A `ResultScreen` jelzi a nyitott állapotát (S13 / B6: a jelvény-toast ilyenkor nem jelenik meg). */
export function setResultScreenOpen(open: boolean): void {
  resultOpenCount = Math.max(0, resultOpenCount + (open ? 1 : -1));
  emit();
}

export function isResultScreenOpen(): boolean {
  return resultOpenCount > 0;
}

/**
 * Igaz, amíg az eredményképernyő nyitva van. S13 / B6: a futás új jelvényei az eredménykártya közös sorában
 * (`ResultScreen` `badges`) jelennek meg, ezért a jobb felső `AchievementToast` ilyenkor nem rajzol (korábban mobilon
 * az eredménykártya gombjaira lógott).
 */
export function useResultScreenOpen(): boolean {
  return useSyncExternalStore(subscribe, isResultScreenOpen, () => false);
}

/** A `PauseMenu` jelzi a nyitott állapotát (több példány esetén számlálóval). */
export function setPauseMenuOpen(open: boolean): void {
  pauseOpenCount = Math.max(0, pauseOpenCount + (open ? 1 : -1));
  if (typeof document !== "undefined") {
    if (pauseOpenCount > 0) document.documentElement.dataset.gamePaused = "true";
    else delete document.documentElement.dataset.gamePaused;
  }
  emit();
}

export function isPauseMenuOpen(): boolean {
  return pauseOpenCount > 0;
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/* ---------------- a lejárt kupon (#58): a játék megáll, a szünet menü nem rajzol ---------------- */

/**
 * #58 (docs/specs/2026-11-16-e2e-ingadozok-2.md): a lejárt kupon a játékot a SAJÁT szünet-útján állítja meg (a
 * `GameShell` automatikus szünete, `GAME_HALT_EVENT`) — így minden játék hurka, órája és bemenete áll, hét külön
 * folt nélkül. A szünet menü ilyenkor nem rajzol: a lejárati párbeszéd az egyetlen réteg („Vissza a leckéhez”).
 */
export const GAME_HALT_EVENT = "websuli:game-halt";

let couponExpired = false;

export function setCouponExpired(expired: boolean): void {
  if (couponExpired === expired) return;
  couponExpired = expired;
  emit();
}

export function isCouponExpired(): boolean {
  return couponExpired;
}

export function useCouponExpired(): boolean {
  return useSyncExternalStore(subscribe, isCouponExpired, () => false);
}

/*
 * A lejárt kupon alatt (#58) és a nyitott szünet menü alatt (G-7, #74, D-10 (a)) a játékok képkocka-hurka is áll:
 * `requestGameFrame` a `requestAnimationFrame` helyett. Szünetben az utolsó képkocka álló (CSS-sel elmosott) kép marad.
 */
const framesHeld = () => couponExpired || pauseOpenCount > 0;

const parkedFrames = new Map<number, FrameRequestCallback>();
let nextParkedId = -1;

/*
 * Review G-7: the game loops compute their frame step from the frame timestamp, so a held stretch (pause / expired
 * coupon) would count as play time on the first resumed frame (measured: Brain Rot clock 16 → 266 ms after a 5 s pause).
 * The timestamps handed to the games therefore exclude every held stretch: game time is continuous across a pause.
 */
let heldSinceMs: number | null = null;
let heldTotalMs = 0;
const frameClockNow = () => (typeof performance === "undefined" ? 0 : performance.now());
let lastGameTimeMs = -Infinity;
/**
 * The game-facing timestamp of a frame. Review G-7 (2): a frame queued before the pause may still fire while held (e.g. a
 * background tab returning) — game time is frozen at the hold start then, so the next resumed frame never steps backwards.
 * Monotonic across all game loops.
 */
function gameTime(t: number): number {
  const g = (heldSinceMs !== null ? Math.min(t, heldSinceMs) : t) - heldTotalMs;
  lastGameTimeMs = Math.max(lastGameTimeMs, g);
  return lastGameTimeMs;
}

/** Work (e.g. a canvas resize, which clears the frozen frame) postponed until the frames flow again. */
const deferredUntilFlow = new Set<() => void>();

/**
 * Runs `fn` now, or — while the game frames are held — once, right before the frames flow again (deduplicated per
 * function). Review G-7: `renderer.setSize` during the pause cleared the blurred still frame until "Folytatás".
 */
export function runWhenFramesFlow(fn: () => void): void {
  if (!framesHeld()) {
    fn();
    return;
  }
  deferredUntilFlow.add(fn);
}

/** Drops a postponed `runWhenFramesFlow` call (unmount: the renderer it would resize is already disposed). */
export function cancelWhenFramesFlow(fn: () => void): void {
  deferredUntilFlow.delete(fn);
}

/**
 * Mint a `requestAnimationFrame`, de a lejárt kupon alatt a kérést félreteszi (nincs képkocka, nincs GPU-munka); ha a
 * kupon újra érvényes lenne, a félretett kérések a következő képkockában futnak. A hívó a visszakapott azonosítót a
 * `cancelGameFrame`-mel törli (a félretett kérésé negatív).
 */
export function requestGameFrame(cb: FrameRequestCallback): number {
  if (!framesHeld()) return requestAnimationFrame((t) => cb(gameTime(t)));
  const id = nextParkedId--;
  parkedFrames.set(id, cb);
  return id;
}

export function cancelGameFrame(id: number): void {
  if (id < 0) parkedFrames.delete(id);
  else cancelAnimationFrame(id);
}

subscribe(() => {
  if (framesHeld()) {
    if (heldSinceMs === null) heldSinceMs = frameClockNow();
    return;
  }
  if (heldSinceMs !== null) {
    heldTotalMs += Math.max(0, frameClockNow() - heldSinceMs);
    heldSinceMs = null;
  }
  if (deferredUntilFlow.size > 0) {
    const pending = Array.from(deferredUntilFlow);
    deferredUntilFlow.clear();
    for (const fn of pending) fn();
  }
  if (parkedFrames.size === 0 || typeof requestAnimationFrame === "undefined") return;
  for (const [id, cb] of Array.from(parkedFrames)) {
    requestAnimationFrame((t) => {
      // A közben lecsatolt hívó (`cancelGameFrame`) kérése nem fut le.
      if (!parkedFrames.has(id)) return;
      // Ha közben újra szünet / lejárt kupon lett, a kérés félretéve marad.
      if (framesHeld()) return;
      parkedFrames.delete(id);
      cb(gameTime(t));
    });
  }
});

/**
 * Igaz, amíg a szünet menü nyitva van. A `QuizFeedbackCard` ezzel rejti el magát szünetben (K3): a kártya (z 90)
 * különben a szünet menü (z 80) fölé kerülne, a menü gombjai elérhetetlenek lennének, az Esc pedig a láthatatlan
 * menüt „folytatná”. A Tornado lapszintű `feedback && !paused` megoldásának közös változata, mind a 7 játékra.
 */
export function usePauseMenuOpen(): boolean {
  return useSyncExternalStore(subscribe, isPauseMenuOpen, () => false);
}

/**
 * Közös audio-engine — Web Audio API-val procedurálisan generált SFX-ek.
 *
 * Minden játék közösen használja: nincs assetek, nincs HTTP-load, nincs license.
 * A hangerő és mute state localStorage-ben perzisztens, custom event ("websuli:audio-
 * changed") értesíti az UI-toggle-gombokat.
 *
 * Használat:
 *   import { sfxSuccess, sfxError } from "@/lib/audioEngine";
 *   onCorrectAnswer = () => sfxSuccess();
 *
 *   import { useAudioSettings } from "@/lib/audioEngine";
 *   const { muted, toggleMuted } = useAudioSettings();
 *   <button onClick={toggleMuted}>{muted ? "🔇" : "🔊"}</button>
 */

import { useEffect, useState } from "react";

type AudioSettings = {
  muted: boolean;
  /** Master volume 0..1 — minden SFX vol-szorzója. */
  volume: number;
};

const STORAGE_KEY = "websuli.audio";
const CHANGE_EVENT = "websuli:audio-changed";
const DEFAULTS: AudioSettings = { muted: false, volume: 0.55 };

let ctx: AudioContext | null = null;
let settings: AudioSettings = { ...DEFAULTS };
let initialized = false;

function loadSettings(): void {
  if (initialized || typeof window === "undefined") return;
  initialized = true;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (typeof parsed === "object" && parsed) {
        settings = {
          muted: typeof parsed.muted === "boolean" ? parsed.muted : DEFAULTS.muted,
          volume: typeof parsed.volume === "number" ? Math.max(0, Math.min(1, parsed.volume)) : DEFAULTS.volume,
        };
      }
    }
  } catch {
    settings = { ...DEFAULTS };
  }
}

function persist(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
  } catch {
    /* no-op */
  }
}

function getOrCreateAudioContext(): AudioContext | null {
  loadSettings();
  if (typeof window === "undefined") return null;
  if (!ctx) {
    try {
      const Ctor = (window.AudioContext ||
        (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext) as
        | typeof AudioContext
        | undefined;
      if (!Ctor) return null;
      ctx = new Ctor();
    } catch {
      ctx = null;
    }
  }
  if (ctx && ctx.state === "suspended") {
    void ctx.resume().catch(() => {});
  }
  return ctx;
}

/**
 * A hangkontextus létrehozása ELŐRE, tétlen időben (pl. a játék menüjében). Mérve (2026-11-18, Windows, Chrome): az első
 * `new AudioContext()` a főszálon 380–2000 ms (a hangeszköz megnyitása). Lusta létrehozásnál ez az első hangra esik — a
 * kérdés-director `onShow` suhogására, azaz a menet közepére (2 s-os megakadás a kérdés megjelenésekor). Többszöri hívás
 * ártalmatlan; a kontextus gesztus nélkül felfüggesztve jöhet létre, az első hang folytatja (`resume`, aszinkron).
 */
export function prewarmAudio(): void {
  getOrCreateAudioContext();
}

export function isMuted(): boolean {
  loadSettings();
  return settings.muted;
}

export function getVolume(): number {
  loadSettings();
  return settings.volume;
}

export function setMuted(m: boolean): void {
  loadSettings();
  settings.muted = m;
  persist();
}

export function setVolume(v: number): void {
  loadSettings();
  settings.volume = Math.max(0, Math.min(1, v));
  persist();
}

export function toggleMuted(): boolean {
  loadSettings();
  settings.muted = !settings.muted;
  persist();
  return settings.muted;
}

/**
 * Egy szintetizált beep / hang, opcionális frekvencia-glissando-val.
 * Mute esetén no-op. Hibák csendben elnyelve (audio sosem szakíthatja meg a játékot).
 */
export function beep(
  freq: number,
  durationSec: number,
  type: OscillatorType = "square",
  vol: number = 0.05,
  freqEnd?: number,
): void {
  loadSettings();
  if (settings.muted) return;
  withAudioContext((ac) => playTone(ac, freq, durationSec, type, vol, freqEnd));
}

/** Pending sound requests waiting for the deferred (post-handler) context construction. */
let pendingPlays: Array<(ac: AudioContext) => void> | null = null;

/**
 * Runs `play` with the audio context. When no context exists yet and the browser reports transient activation
 * (`navigator.userActivation.isActive`), the expensive constructor (88–495 ms, measured) is NOT run inside the caller (e.g. a
 * Start button's click handler calling `sfxClick()`), but right after it, still within the activation window; the queued sounds
 * play then. Without the `userActivation` API (old Safari) the context must be created synchronously inside the gesture.
 */
function withAudioContext(play: (ac: AudioContext) => void): void {
  const ua = userActivation();
  if (ctx || typeof window === "undefined" || !ua || typeof ua.isActive !== "boolean") {
    const ac = getOrCreateAudioContext();
    if (ac) play(ac);
    return;
  }
  if (pendingPlays === null) {
    pendingPlays = [];
    window.setTimeout(() => {
      const queued = pendingPlays ?? [];
      pendingPlays = null;
      loadSettings();
      if (settings.muted) return;
      const ac = getOrCreateAudioContext();
      if (ac) queued.forEach((f) => f(ac));
    }, 0);
  }
  pendingPlays.push(play);
}

function playTone(
  ac: AudioContext,
  freq: number,
  durationSec: number,
  type: OscillatorType,
  vol: number,
  freqEnd?: number,
): void {
  try {
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, ac.currentTime);
    if (freqEnd != null) {
      o.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), ac.currentTime + durationSec);
    }
    const masterVol = vol * settings.volume;
    g.gain.setValueAtTime(masterVol, ac.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + durationSec);
    o.connect(g);
    g.connect(ac.destination);
    o.start();
    o.stop(ac.currentTime + durationSec);
  } catch {
    /* no-op */
  }
}

/* ===================== Preset SFX ===================== */

/** Lézer / lövés — magas, gyorsan lecsökkenő frekvencia. */
export function sfxShoot(): void {
  beep(900, 0.06, "square", 0.035, 600);
}

/** Találat egy ellenfélen — durván lecsökkenő alacsony hang. */
export function sfxHit(): void {
  beep(260, 0.10, "sawtooth", 0.05, 100);
}

/** Robbanás / mob-megsemmisülés — két rövid, alacsony hang egymás után. */
export function sfxExplode(): void {
  beep(120, 0.30, "sawtooth", 0.07, 40);
  setTimeout(() => beep(60, 0.20, "square", 0.04, 30), 0);
}

/** Pickup — rövid, magas, kétszintű "ding". */
export function sfxPickup(): void {
  beep(660, 0.08, "sine", 0.07);
  setTimeout(() => beep(990, 0.10, "sine", 0.06), 70);
}

/** Helyes válasz — két emelkedő tone (C5 → E5). */
export function sfxSuccess(): void {
  beep(523, 0.10, "sine", 0.06);
  setTimeout(() => beep(659, 0.14, "sine", 0.055), 80);
}

/** Hibás válasz — egy lecsökkenő, sötét hang. */
export function sfxError(): void {
  beep(220, 0.20, "sawtooth", 0.06, 100);
}

/** Szint / hullám átmenet — felfelé játszott akkord (C-E-G). */
export function sfxLevelUp(): void {
  beep(523, 0.10, "triangle", 0.06);
  setTimeout(() => beep(659, 0.10, "triangle", 0.06), 90);
  setTimeout(() => beep(784, 0.18, "triangle", 0.06), 180);
}

/** UI klikk / gomb-feedback. */
export function sfxClick(): void {
  beep(550, 0.04, "square", 0.03);
}

/** Streak-protector aktiválás — figyelmeztető wobble. */
export function sfxWarning(): void {
  beep(440, 0.12, "triangle", 0.05);
  setTimeout(() => beep(330, 0.16, "triangle", 0.05), 80);
}

/* ===================== J0c — játékélmény-receptek (terv D3: szintetizált, fájl nélkül) =====================
 * Mind a `beep`-en át szól, így a némítást (`isMuted`) és a hangerőt a meglévő minta szerint tiszteli. Szándékosan
 * barátságos hangszín (szinusz / háromszög): a hiba hangja sem büntető (terv 4.2: a hibás válasz nem megalázó). */

/** Kapun / célon áthaladás — felfelé csúszó két hang. */
export function sfxGate(): void {
  beep(440, 0.09, "triangle", 0.05, 660);
  setTimeout(() => beep(660, 0.12, "triangle", 0.05, 990), 70);
}

/** Kombó-szint (1–5): a hangmagasság a szinttel nő (dúr skála lépcsői). */
export function sfxCombo(level: 1 | 2 | 3 | 4 | 5): void {
  const steps = [523, 587, 659, 784, 880];
  const lv = Math.min(5, Math.max(1, Math.round(level))) as 1 | 2 | 3 | 4 | 5;
  const f = steps[lv - 1]!;
  beep(f, 0.08, "sine", 0.05);
  setTimeout(() => beep(f * 1.5, 0.1, "sine", 0.045), 60);
}

/** Találat a főellenfélen — tömör, mély ütés. */
export function sfxBossHit(): void {
  beep(180, 0.14, "triangle", 0.07, 90);
  setTimeout(() => beep(360, 0.06, "square", 0.025, 240), 20);
}

/** A főellenfél legyőzése — ünneplő, felfelé futó négyes. */
export function sfxBossDefeat(): void {
  beep(392, 0.12, "triangle", 0.06);
  setTimeout(() => beep(523, 0.12, "triangle", 0.06), 110);
  setTimeout(() => beep(659, 0.12, "triangle", 0.06), 220);
  setTimeout(() => beep(1047, 0.32, "sine", 0.06), 330);
}

/** Suhanás (kérdés / kapu érkezése, kitérés) — halk, lefelé csúszó szinusz. */
export function sfxWhoosh(): void {
  beep(900, 0.16, "sine", 0.025, 300);
}

/** Megbotlás / hibás válasz — lágy, lefelé lépő két hang (nem bántó). */
export function sfxStumble(): void {
  beep(392, 0.1, "triangle", 0.045);
  setTimeout(() => beep(311, 0.16, "triangle", 0.04), 90);
}

/** Mentés (mentőöv, mentő-pajzs) — fényes, felfelé ívelő hármas. */
export function sfxRescue(): void {
  beep(587, 0.08, "sine", 0.05);
  setTimeout(() => beep(784, 0.08, "sine", 0.05), 80);
  setTimeout(() => beep(1175, 0.18, "sine", 0.05, 1320), 160);
}

/* ===================== React hook ===================== */

export function useAudioSettings(): {
  muted: boolean;
  volume: number;
  setMuted: (m: boolean) => void;
  setVolume: (v: number) => void;
  toggleMuted: () => void;
} {
  const [muted, setMutedState] = useState<boolean>(() => isMuted());
  const [volume, setVolumeState] = useState<number>(() => getVolume());

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handler = () => {
      setMutedState(isMuted());
      setVolumeState(getVolume());
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) handler();
    };
    window.addEventListener(CHANGE_EVENT, handler);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(CHANGE_EVENT, handler);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  return {
    muted,
    volume,
    setMuted: (m: boolean) => {
      setMuted(m);
      setMutedState(m);
    },
    setVolume: (v: number) => {
      setVolume(v);
      setVolumeState(v);
    },
    toggleMuted: () => {
      const next = toggleMuted();
      setMutedState(next);
    },
  };
}

/**
 * A játék menüjében / betöltésekor: a hangkontextus tétlen időben, előre jöjjön létre (terv:
 * docs/specs/2026-11-19-hang-elomelegites.md). Mérve: az első `new AudioContext()` a főszálon 0,8–2 s — lusta
 * létrehozásnál ez a menet közepére (az első kérdés suhogására / az első hangra) vagy az indító koppintásra esett.
 *
 * Autoplay-szabály (tulajdonosi döntés 2026-11-19, „A”): mozdulat nélkül NEM hozzuk létre (a böngésző minden betöltéskor
 * konzol-figyelmeztetést adott). Tétlen időben csak már aktivált lapon (`navigator.userActivation.hasBeenActive` — a
 * játéklistáról érkezve igaz) jön létre előre; különben az első VALÓDI aktiváló mozdulat (`touchend`, `click`, `keydown`; ahol a
 * böngésző megmondja, `navigator.userActivation.isActive`) hozza létre. Érintésnél a `pointerdown` NEM aktiváló, ezért nem
 * figyeljük. Némított felhasználónál semmit nem hoz létre (a `beep()` is így tesz). Több horog egy lapon ugyanazt az egy
 * kontextust használja.
 */
type UserActivationLike = { hasBeenActive?: boolean; isActive?: boolean };
function userActivation(): UserActivationLike | undefined {
  if (typeof navigator === "undefined") return undefined;
  return (navigator as Navigator & { userActivation?: UserActivationLike }).userActivation;
}

/** A lap kapott-e már felhasználói mozdulatot (ha a böngésző nem tudja megmondani: nem). */
function pageActivated(): boolean {
  return userActivation()?.hasBeenActive === true;
}

export function useAudioPrewarm(): void {
  useEffect(() => {
    if (typeof window === "undefined") return;
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const events = ["touchend", "click", "keydown"] as const;
    let deferred: number | null = null;
    const detach = () => events.forEach((e) => window.removeEventListener(e, onGesture, true));
    const detachIfRunning = () => {
      if (ctx && ctx.state === "running") detach();
    };
    function onGesture() {
      if (isMuted()) return;
      const ua = userActivation();
      // Ahol a böngésző megmondja, csak valódi (átmeneti) aktiválásnál (pl. az Escape-billentyű nem ad aktiválást).
      if (ua && typeof ua.isActive === "boolean" && !ua.isActive) return;
      if (ctx) {
        // Meglévő, felfüggesztett kontextus folytatása: olcsó, a mozdulaton belül kell.
        prewarmAudio();
        detachIfRunning();
        return;
      }
      if (ua && typeof ua.isActive === "boolean") {
        // A drága konstruktor (88–495 ms, mérve) NEM a figyelőben, hanem utána, az átmeneti aktiválás ablakán belül: a játék saját
        // bemenet-kezelője nem vár rá.
        if (deferred === null) {
          deferred = window.setTimeout(() => {
            deferred = null;
            if (!isMuted()) prewarmAudio();
            detachIfRunning();
          }, 0);
        }
        return;
      }
      // `userActivation` API nélkül (régi Safari) csak a mozdulaton belül indul a kontextus.
      prewarmAudio();
      detachIfRunning();
    }
    events.forEach((e) => window.addEventListener(e, onGesture, { capture: true, passive: true }));
    let idle: number | null = null;
    let timer: number | null = null;
    if (pageActivated() && !isMuted()) {
      const warm = () => {
        if (!isMuted()) prewarmAudio();
      };
      if (w.requestIdleCallback) idle = w.requestIdleCallback(warm, { timeout: 2500 });
      else timer = window.setTimeout(warm, 1200);
    }
    return () => {
      detach();
      if (idle !== null) w.cancelIdleCallback?.(idle);
      if (timer !== null) window.clearTimeout(timer);
      if (deferred !== null) window.clearTimeout(deferred);
    };
  }, []);
}

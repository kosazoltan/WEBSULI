import type { FilmEvent } from "@shared/film-scene";

/**
 * F21: halk, helyben számolt hangeffektek a mozdulatokhoz (nincs letöltés, nincs díj). A mesélő mindig hangosabb; ha a böngésző nem
 * enged hangot, a film némán effekt nélkül megy tovább.
 */
const GAP: Partial<Record<FilmEvent["type"], number>> = { pop: 70, tick: 250 };
export type FilmSounds = { play(events: readonly FilmEvent[], from: number, to: number): void; close(): void };
export function filmSounds(): FilmSounds {
  let ctx: AudioContext | null = null, broken = false, noise: AudioBuffer | null = null, count = 0;
  const last = new Map<string, number>();
  const context = () => {
    if (ctx || broken) return ctx;
    try { ctx = new AudioContext(); void ctx.resume().catch(() => undefined); } catch { broken = true; }
    return ctx;
  };
  const tone = (c: AudioContext, f0: number, f1: number, sec: number, gain: number, delay = 0, type: OscillatorType = "sine") => {
    const o = c.createOscillator(), g = c.createGain(), at = c.currentTime + delay;
    o.type = type; o.frequency.setValueAtTime(f0, at); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), at + sec);
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(gain, at + Math.min(0.02, sec / 4)); g.gain.exponentialRampToValueAtTime(0.0001, at + sec);
    o.connect(g).connect(c.destination); o.start(at); o.stop(at + sec + 0.02);
  };
  const air = (c: AudioContext, sec: number, gain: number, freq: number) => {
    if (!noise) { noise = c.createBuffer(1, c.sampleRate, c.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), at = c.currentTime;
    s.buffer = noise; f.type = "bandpass"; f.frequency.value = freq; f.Q.value = 0.7;
    g.gain.setValueAtTime(0.0001, at); g.gain.linearRampToValueAtTime(gain, at + sec / 2); g.gain.linearRampToValueAtTime(0.0001, at + sec);
    s.connect(f).connect(g).connect(c.destination); s.start(at); s.stop(at + sec);
  };
  const one = (c: AudioContext, e: FilmEvent) => {
    switch (e.type) {
      case "pop": tone(c, 520 + 45 * (count++ % 6), 700, 0.11, 0.07); break;
      case "tick": tone(c, 1500, 1400, 0.05, 0.04); break;
      case "click": tone(c, 900, 500, 0.06, 0.08, 0, "triangle"); break;
      case "shake": tone(c, 190, 70, 0.32, 0.08); break;
      case "whoosh": air(c, Math.min(0.9, Math.max(0.25, e.dur / 1000)), 0.035, 700); break;
      case "splash": air(c, 0.7, 0.1, 1400); break;
      case "burst": [784, 988, 1175, 1568].forEach((f, i) => tone(c, f, f, 0.9, 0.035, i * 0.07)); break;
      case "bell": tone(c, 1320, 1318, 1.1, 0.08); tone(c, 2640, 2636, 0.7, 0.03); break;
      case "horn": [147, 185, 220].forEach((f) => tone(c, f, f, 1.2, 0.05, 0, "triangle")); break;
    }
  };
  return {
    play(events, from, to) {
      if (to <= from || to - from > 400) return;
      for (const e of events) {
        if (e.T <= from) continue;
        if (e.T > to) break;
        if (e.T - (last.get(e.type) ?? -9999) < (GAP[e.type] ?? 450) && e.T >= (last.get(e.type) ?? 0)) continue;
        last.set(e.type, e.T);
        const c = context();
        if (c?.state === "running") one(c, e);
      }
    },
    close() { void ctx?.close().catch(() => undefined); ctx = null; broken = true; },
  };
}

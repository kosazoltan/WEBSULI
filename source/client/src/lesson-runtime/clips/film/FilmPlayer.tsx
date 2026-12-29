import { useCallback, useEffect, useRef, useState } from "react";
import { Captions, CaptionsOff, ChevronLeft, ChevronRight, Pause, Play, RotateCcw, X } from "lucide-react";
import { silentFilmMs, type FilmClip } from "@shared/film-scene";
import { huOutOf } from "@shared/hu-number";
import { clipMediaUrl } from "@shared/lesson-clip";
import { ttsAudioUrl } from "@shared/speech-fallback";
import { narrate, type ClipAudioMode } from "../narrate";
import { ClipEndContinue } from "../ClipEndContinue";
import { filmSounds, type FilmSounds } from "./sounds";
import { createFilmStage, type FilmStage } from "./stage";
import "../lesson-clips.css";
import "./film.css";

/**
 * F21 (docs/specs/2026-12-29-f21-jelenet-film.md): a jelenet-film lejátszója. A mondatok hangja egymás után szól, a színpad a hang saját
 * órájához igazodik, így a mozdulat a kimondott szóra esik; hang nélkül a felolvasás, végül a néma időzítő viszi tovább.
 */
export type FilmPlaylistItem = { sectionIndex: number; heading: string; clip: FilmClip };
type Place = { chapter: number; step: number; run: number };

export default function FilmPlayer({ playlist, audio, onClose, onDone }: { playlist: FilmPlaylistItem[]; audio: HTMLAudioElement; onClose: () => void; onDone?: () => void }) {
  const [place, setPlace] = useState<Place>({ chapter: 0, step: 0, run: 0 });
  const [playing, setPlaying] = useState(true);
  const [finished, setFinished] = useState(false);
  const [mode, setMode] = useState<ClipAudioMode>("mp3");
  const [captions, setCaptions] = useState(true);
  const dialog = useRef<HTMLDivElement>(null), svg = useRef<SVGSVGElement>(null), stage = useRef<FilmStage | null>(null), sounds = useRef<FilmSounds | null>(null);
  const clock = useRef({ start: 0, held: 0 }), resume = useRef(false);
  const { chapter, step, run } = place, item = playlist[chapter], { clip } = item, line = clip.steps[step];
  const lineMs = line.ms ?? silentFilmMs(line.say), lastStep = step === clip.steps.length - 1, lastChapter = chapter === playlist.length - 1;

  const goTo = useCallback((c: number, s: number) => { resume.current = false; clock.current = { start: performance.now(), held: 0 }; setFinished(false); setPlace((p) => ({ chapter: c, step: s, run: p.run + 1 })); }, []);
  const next = useCallback(() => {
    if (!lastStep) goTo(chapter, step + 1);
    else if (!lastChapter) goTo(chapter + 1, 0);
    else if (onDone) onDone();
    else { clock.current.held = lineMs; setPlaying(false); setFinished(true); }
  }, [chapter, step, lastStep, lastChapter, goTo, onDone, lineMs]);
  const prev = () => { if (step > 0) goTo(chapter, step - 1); else if (chapter > 0) goTo(chapter - 1, 0); else goTo(0, 0); };

  // A színpad fejezetenként épül; a böngésző „kevesebb mozgás” beállításánál a kamera nem leng.
  useEffect(() => {
    if (!svg.current) return;
    const calm = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    stage.current = createFilmStage(svg.current, clip, calm);
    return () => { stage.current?.dispose(); stage.current = null; };
  }, [clip]);
  useEffect(() => { const s = filmSounds(); sounds.current = s; return () => { s.close(); sounds.current = null; }; }, []);

  useEffect(() => {
    if (!playing) return;
    clock.current.start = performance.now() - (resume.current ? clock.current.held : 0);
    const cancel = narrate(audio, line.audio ? clipMediaUrl(line.audio) : ttsAudioUrl(line.say, "hu"), line.say, 1, (m) => { if (m === "silent") clock.current.start = performance.now(); setMode(m); }, next, resume.current, lineMs);
    resume.current = false;
    const upcoming = lastStep ? playlist[chapter + 1]?.clip.steps[0] : clip.steps[step + 1];
    if (upcoming?.audio) { const warm = new Audio(); warm.preload = "auto"; warm.src = clipMediaUrl(upcoming.audio); }
    return cancel;
  // A `run` jelzi a mondat újraindítását; a mondat és a `next` vele együtt változik.
  }, [playing, run, audio]);

  useEffect(() => {
    let raf = 0, before = -1;
    const frame = () => {
      const s = stage.current;
      if (s) {
        const t = !playing ? clock.current.held : mode === "mp3" ? audio.currentTime * 1000 : performance.now() - clock.current.start;
        s.render(step, t);
        const now = s.film.starts[step] + Math.min(t, s.film.lengths[step]);
        if (playing && before >= 0) sounds.current?.play(s.film.events, before, now);
        before = now;
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [clip, step, run, playing, mode, audio]);

  useEffect(() => {
    dialog.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = overflow; };
  }, [onClose]);

  const toggle = () => {
    if (finished) { goTo(0, 0); setPlaying(true); return; }
    if (playing) { clock.current.held = mode === "mp3" ? audio.currentTime * 1000 : performance.now() - clock.current.start; resume.current = mode === "mp3"; }
    setPlaying((p) => !p);
  };
  return <div className="clip-overlay" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={dialog} className="clip-player clip-film" role="dialog" aria-modal="true" aria-label={`Kisfilm: ${item.heading}`} tabIndex={-1}
      data-testid="clip-player" data-clip-kind="film" data-chapter={item.sectionIndex} data-step={step} data-audio={mode} data-state={finished ? "finished" : playing ? "playing" : "paused"}>
      <div className="clip-head">
        <h2><small>{playlist.length > 1 ? `${chapter + 1}. kisfilm ${huOutOf(playlist.length)} · ` : ""}{item.sectionIndex + 1}. fejezet</small>{clip.title}</h2>
        <button type="button" className="clip-icon-btn" onClick={onClose} aria-label="Kisfilm bezárása" data-testid="clip-close"><X size={22} /></button>
      </div>
      <div className="film-stage" data-testid="clip-stage" onClick={toggle}><svg ref={svg} aria-hidden data-testid="film-svg" /></div>
      <p className="film-caption" data-testid="clip-caption" aria-live="polite" hidden={!captions && mode !== "silent"}><span>{line.say}</span></p>
      <div className="clip-controls">
        <button type="button" className="clip-icon-btn" onClick={prev} aria-label="Előző mondat" data-testid="clip-prev"><ChevronLeft size={24} /></button>
        <button type="button" className="clip-icon-btn" data-main onClick={toggle} aria-label={finished ? "Újra az elejéről" : playing ? "Szünet" : "Lejátszás"} data-testid="clip-toggle">
          {finished ? <RotateCcw size={24} /> : playing ? <Pause size={24} /> : <Play size={24} />}
        </button>
        <button type="button" className="clip-icon-btn" onClick={next} disabled={lastStep && lastChapter && !onDone} aria-label="Következő mondat" data-testid="clip-next"><ChevronRight size={24} /></button>
        <div className="clip-dots" aria-hidden>{clip.steps.map((_, i) => <span key={i} data-testid="clip-scene-dot" data-state={i < step ? "done" : i === step ? "now" : "todo"} />)}</div>
        <button type="button" className="clip-icon-btn" onClick={() => setCaptions((c) => !c)} aria-pressed={captions} aria-label={captions ? "Felirat kikapcsolása" : "Felirat bekapcsolása"} data-testid="clip-cc">{captions ? <Captions size={22} /> : <CaptionsOff size={22} />}</button>
        {mode === "silent" && <p className="clip-note" role="status">A hang most nem érhető el — a kisfilm felirattal megy tovább.</p>}
        {finished && <ClipEndContinue onContinue={onClose} />}
      </div>
    </div>
  </div>;
}

import { useCallback, useEffect, useRef, useState } from "react";
import { Captions, CaptionsOff, ChevronLeft, ChevronRight, Pause, Play, RotateCcw, X } from "lucide-react";
import { huOutOf } from "@shared/hu-number";
import { clipMediaUrl } from "@shared/lesson-clip";
import { movieRate, silentMovieMs, type MovieClip } from "@shared/lesson-movie";
import { ttsAudioUrl } from "@shared/speech-fallback";
import { narrate, type ClipAudioMode } from "../narrate";
import { ClipEndContinue } from "../ClipEndContinue";
import "../lesson-clips.css";
import "./movie.css";

/**
 * F24 (docs/specs/2026-12-29-f24-videofilm.md): a vegyes videófilm lejátszója. A mesélő hangja viszi a filmet: a mozgókép a mondat
 * hosszához lassul, a végén az utolsó kocka áll; mozgókép nélkül a kezdőkép lassú kameramozgással megy. A pontos feliratot a program
 * írja ki a képre.
 */
export type MoviePlaylistItem = { sectionIndex: number; heading: string; clip: MovieClip };
type Place = { chapter: number; step: number; run: number };
/** Szünet két mondat között, hogy a jelenet ne vágódjon el a szó végén. */
const BREATH_MS = 550;

export default function MoviePlayer({ playlist, audio, onClose, onDone }: { playlist: MoviePlaylistItem[]; audio: HTMLAudioElement; onClose: () => void; onDone?: () => void }) {
  const [place, setPlace] = useState<Place>({ chapter: 0, step: 0, run: 0 });
  const [playing, setPlaying] = useState(true);
  const [finished, setFinished] = useState(false);
  const [mode, setMode] = useState<ClipAudioMode>("mp3");
  const [captions, setCaptions] = useState(true);
  const [broken, setBroken] = useState<ReadonlySet<string>>(new Set());
  const dialog = useRef<HTMLDivElement>(null), film = useRef<HTMLVideoElement>(null), resume = useRef(false);
  const { chapter, step, run } = place, item = playlist[chapter], { clip } = item, line = clip.steps[step];
  const lineMs = line.ms ?? silentMovieMs(line.say), lastStep = step === clip.steps.length - 1, lastChapter = chapter === playlist.length - 1;
  const upcoming = lastStep ? playlist[chapter + 1]?.clip.steps[0] : clip.steps[step + 1];
  const video = line.video && !broken.has(line.video) ? line.video : undefined;

  const goTo = useCallback((c: number, s: number) => { resume.current = false; setFinished(false); setPlace((p) => ({ chapter: c, step: s, run: p.run + 1 })); }, []);
  const next = useCallback(() => {
    if (!lastStep) goTo(chapter, step + 1);
    else if (!lastChapter) goTo(chapter + 1, 0);
    else if (onDone) onDone();
    else { setPlaying(false); setFinished(true); }
  }, [chapter, step, lastStep, lastChapter, goTo, onDone]);
  const prev = () => { if (step > 0) goTo(chapter, step - 1); else if (chapter > 0) goTo(chapter - 1, 0); else goTo(0, 0); };

  useEffect(() => {
    if (!playing) return;
    let breath: ReturnType<typeof setTimeout> | undefined;
    const cancel = narrate(audio, line.audio ? clipMediaUrl(line.audio) : ttsAudioUrl(line.say, "hu"), line.say, 1, setMode, () => { breath = setTimeout(next, BREATH_MS); }, resume.current, lineMs);
    resume.current = false;
    if (upcoming?.audio) { const warm = new Audio(); warm.preload = "auto"; warm.src = clipMediaUrl(upcoming.audio); }
    return () => { cancel(); clearTimeout(breath); };
  // A `run` jelzi a jelenet újraindítását; a mondat és a `next` vele együtt változik.
  }, [playing, run, audio]);

  useEffect(() => {
    const v = film.current;
    if (!v) return;
    if (playing) { if (!v.ended) void v.play().catch(() => undefined); } else v.pause();
  }, [playing, run]);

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
    if (playing) resume.current = mode === "mp3" && !audio.ended;
    setPlaying((p) => !p);
  };
  return <div className="clip-overlay" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={dialog} className="clip-player clip-movie" role="dialog" aria-modal="true" aria-label={`Kisfilm: ${item.heading}`} tabIndex={-1}
      data-testid="clip-player" data-clip-kind="movie" data-chapter={item.sectionIndex} data-step={step} data-audio={mode} data-state={finished ? "finished" : playing ? "playing" : "paused"}>
      <div className="clip-head">
        <h2><small>{playlist.length > 1 ? `${chapter + 1}. kisfilm ${huOutOf(playlist.length)} · ` : ""}{item.sectionIndex + 1}. fejezet</small>{clip.title}</h2>
        <button type="button" className="clip-icon-btn" onClick={onClose} aria-label="Kisfilm bezárása" data-testid="clip-close"><X size={22} /></button>
      </div>
      <div className="movie-stage" data-testid="clip-stage" data-paused={!playing && !finished} onClick={toggle}>
        <div key={`${chapter}:${step}:${run}`} className="movie-scene">
          <img className="movie-shot" src={clipMediaUrl(line.image)} alt={line.alt} data-still={!video} data-camera={step % 2 ? "out" : "in"} style={{ animationDuration: `${lineMs + 1200}ms` }} decoding="async" />
          {video && <video ref={film} className="movie-film" src={clipMediaUrl(video)} poster={clipMediaUrl(line.image)} muted playsInline autoPlay={playing} preload="auto" aria-hidden data-testid="clip-film"
            onLoadedMetadata={(event) => { const v = event.currentTarget; if (Number.isFinite(v.duration) && v.duration > 0) v.playbackRate = movieRate(v.duration, lineMs); }}
            onError={() => setBroken((old) => new Set([...old, video]))} />}
          {line.label && <p className="movie-label" data-testid="movie-label">{line.label}</p>}
        </div>
        {/* A következő jelenet előre betöltődik, így a vágásnál nincs fekete kép. */}
        {upcoming && <div hidden aria-hidden><img src={clipMediaUrl(upcoming.image)} alt="" />{upcoming.video && <video key={upcoming.video} src={clipMediaUrl(upcoming.video)} muted playsInline preload="auto" />}</div>}
      </div>
      <p className="movie-caption" data-testid="clip-caption" aria-live="polite" hidden={!captions && mode !== "silent"}>{line.say}</p>
      <div className="clip-controls">
        <button type="button" className="clip-icon-btn" onClick={prev} aria-label="Előző jelenet" data-testid="clip-prev"><ChevronLeft size={24} /></button>
        <button type="button" className="clip-icon-btn" data-main onClick={toggle} aria-label={finished ? "Újra az elejéről" : playing ? "Szünet" : "Lejátszás"} data-testid="clip-toggle">
          {finished ? <RotateCcw size={24} /> : playing ? <Pause size={24} /> : <Play size={24} />}
        </button>
        <button type="button" className="clip-icon-btn" onClick={next} disabled={lastStep && lastChapter && !onDone} aria-label="Következő jelenet" data-testid="clip-next"><ChevronRight size={24} /></button>
        <div className="clip-dots" aria-hidden>{clip.steps.map((_, i) => <span key={i} data-testid="clip-scene-dot" data-state={i < step ? "done" : i === step ? "now" : "todo"} />)}</div>
        <button type="button" className="clip-icon-btn" onClick={() => setCaptions((c) => !c)} aria-pressed={captions} aria-label={captions ? "Felirat kikapcsolása" : "Felirat bekapcsolása"} data-testid="clip-cc">{captions ? <Captions size={22} /> : <CaptionsOff size={22} />}</button>
        {mode === "silent" && <p className="clip-note" role="status">A hang most nem érhető el — a kisfilm felirattal megy tovább.</p>}
        {finished && <ClipEndContinue onContinue={onClose} />}
      </div>
    </div>
  </div>;
}

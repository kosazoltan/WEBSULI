import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { Captions, CaptionsOff, ChevronLeft, ChevronRight, Pause, Play, RotateCcw, X } from "lucide-react";
import { silentStepMs, visualItems, type CodeClip } from "@shared/clip-scene";
import { clipVariantById, CLIP_TYPOGRAPHY } from "@shared/clip-variants";
import { huOutOf } from "@shared/hu-number";
import { clipMediaUrl } from "@shared/lesson-clip";
import { ttsAudioUrl } from "@shared/speech-fallback";
import { narrate, type ClipAudioMode } from "../narrate";
import { ClipEndContinue } from "../ClipEndContinue";
import { createCodeClipStage, type CodeClipStage } from "./engine";
import { ROLE_LABEL } from "./fx";
import { expansionCaption, expansionPair, fractionStage, isExpansionFilm } from "./fraction-stage";
import { loadClipFonts } from "./fonts";
import "../lesson-clips.css";
import "./code-clip.css";

/**
 * KISFILM-KODBOL K2: a kódos (Three.js) kisfilm lejátszója — külön, lustán betöltött csomagrész (a `three` csak itt töltődik).
 * Lépésenként: narráció (tárolt Aoede-hang → böngésző-felolvasás → néma időzítő, a v2-vel közös `narrate`), felirat, és a
 * színpad, amely a hang SAJÁT órájához (currentTime) igazítja az ábrát. WebGL nélkül szöveges tartalék-ábra.
 */
export type CodeClipPlaylistItem = { sectionIndex: number; heading: string; clip: CodeClip };

export default function CodeClipPlayer({ playlist, audio, onClose, onDone }: { playlist: CodeClipPlaylistItem[]; audio: HTMLAudioElement; onClose: () => void; onDone?: () => void }) {
  const [chapter, setChapter] = useState(0);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [finished, setFinished] = useState(false);
  const [mode, setMode] = useState<ClipAudioMode>("mp3");
  const [captions, setCaptions] = useState(true);
  const [run, setRun] = useState(0);
  const [render, setRender] = useState<"loading" | "webgl" | "diagram" | "fallback">("loading");
  const [quality, setQuality] = useState("");
  const dialog = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<CodeClipStage | null>(null);
  const clock = useRef({ start: 0, pausedAt: 0 });
  const item = playlist[chapter];
  const { clip } = item;
  const current = clip.steps[step];
  const approved = isExpansionFilm(clip);
  const pair = expansionPair(current);
  const diagram = approved || !!pair;
  const sceneKey = approved ? "expansion" : pair ? "pair-" + step : "webgl";
  const caption = useRef<HTMLParagraphElement>(null);
  const resume = useRef(false);
  const stepMs = current.ms ?? silentStepMs(current.say);
  const variant = clipVariantById(clip.variant);
  const lastStep = step === clip.steps.length - 1;
  const lastChapter = chapter === playlist.length - 1;

  const goTo = useCallback((c: number, s: number) => { resume.current = false; clock.current.pausedAt = 0; setChapter(c); setStep(s); setFinished(false); setRun((r) => r + 1); }, []);
  const next = useCallback(() => {
    if (!lastStep) goTo(chapter, step + 1);
    else if (!lastChapter) goTo(chapter + 1, 0);
    else if (onDone) onDone();
    // Review #724: a befejezéskor az utolsó képkocka ideje marad (az összefoglaló nem tűnik el, a kamera nem ugrik vissza).
    else { clock.current.pausedAt = Math.max(stepMs, performance.now() - clock.current.start); setPlaying(false); setFinished(true); }
  }, [chapter, step, lastStep, lastChapter, goTo, onDone, stepMs]);
  const prev = () => { if (step > 0) goTo(chapter, step - 1); else if (chapter > 0) goTo(chapter - 1, 0); else goTo(0, 0); };

  // A színpad fejezetenként épül (a változat, a világ és a táblák a fejezeté); a betűk előbb töltődnek (a vászon-szöveghez).
  useEffect(() => {
    let alive = true;
    setRender("loading");
    const el = canvas.current;
    if (!el) return;
    const setup = () => {
      if (!alive) return;
      const s = diagram ? fractionStage(el, clip, approved, pair, (line) => {
        if (caption.current && caption.current.textContent !== line) caption.current.textContent = line;
      }) : createCodeClipStage(el, clip);
      if (!s) { setRender("fallback"); return; }
      stage.current = s;
      const box = el.getBoundingClientRect();
      s.resize(Math.max(1, box.width), Math.max(1, box.height));
      setQuality(s.info().tier);
      setRender(diagram ? "diagram" : "webgl");
    };
    if (diagram) setup();
    else void (variant ? loadClipFonts(variant) : Promise.resolve()).then(setup);
    const onResize = () => { const box = el.getBoundingClientRect(); stage.current?.resize(Math.max(1, box.width), Math.max(1, box.height)); };
    const observer = diagram && typeof ResizeObserver !== "undefined" ? new ResizeObserver(onResize) : null;
    observer?.observe(el);
    window.addEventListener("resize", onResize);
    return () => { alive = false; observer?.disconnect(); window.removeEventListener("resize", onResize); stage.current?.dispose(); stage.current = null; };
  // A fejezet váltása építi újra a színpadot; a klip a fejezettel együtt változik.
  }, [chapter, sceneKey, clip]);

  // Narráció lépésenként; a lépés órája a hangé (mp3), különben a falióra.
  useEffect(() => {
    if (!playing) return;
    clock.current = { start: performance.now(), pausedAt: 0 };
    const url = current.audio ? clipMediaUrl(current.audio) : ttsAudioUrl(current.say, "hu");
    const cancel = narrate(audio, url, current.say, 1, (nextMode) => {
      if (diagram && nextMode === "silent") clock.current.start = performance.now();
      setMode(nextMode);
    }, next, resume.current, diagram ? stepMs : 0);
    resume.current = false;
    const upcoming = lastStep ? playlist[chapter + 1]?.clip.steps[0] : clip.steps[step + 1];
    if (upcoming?.audio) { const warm = new Audio(); warm.preload = "auto"; warm.src = clipMediaUrl(upcoming.audio); }
    return cancel;
  // A `run` jelzi a lépés újraindítását; a lépés és a `next` vele együtt változik.
  }, [playing, run, audio]);

  // Képkocka-hurok: a lépés ideje → színpad.
  useEffect(() => {
    if (render !== "webgl" && render !== "diagram") return;
    let raf = 0;
    const frame = () => {
      const s = stage.current;
      if (s) {
        // Review #724: ha a lépés hangfájlból szól (mp3 mód), az óra MINDIG a hangé — késve induló betöltésnél az ábra a 0. ms-on vár,
        // nem fut előre a falióra szerint (különben a hang indulásakor visszaugrana). Felolvasás / néma módban a falióra.
        const fromAudio = mode === "mp3" && !finished && (playing || render !== "diagram");
        const t = fromAudio ? audio.currentTime * 1000 : playing ? performance.now() - clock.current.start : clock.current.pausedAt;
        s.render(step, Math.min(t, stepMs + 2000), stepMs);
        if (s.info().downgraded && quality !== "low*") setQuality("low*");
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [render, step, run, playing, mode, stepMs, audio, quality, finished, captions]);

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
    if (playing) {
      clock.current.pausedAt = diagram && mode === "mp3" ? audio.currentTime * 1000 : performance.now() - clock.current.start;
      if (diagram && mode === "mp3") resume.current = true;
    }
    setPlaying((p) => !p);
  };
  const pal = variant?.palette;
  const typo = variant ? CLIP_TYPOGRAPHY[variant.typography] : undefined;
  const look = (pal ? { "--cc-ink": pal.ink, "--cc-accent": pal.accent, "--cc-accent2": pal.accent2, "--cc-bg": pal.sky[1], "--cc-panel": pal.panel, "--cc-display": `"${typo?.family ?? "Inter"}", "Inter", system-ui, sans-serif` } : {}) as CSSProperties;
  const many = playlist.length > 1;
  const coins = clip.steps.slice(0, step + 1).length * 10;
  return <div className="clip-overlay" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={dialog} className="clip-player clip-code" role="dialog" aria-modal="true" aria-label={`Kisfilm: ${item.heading}`} tabIndex={-1} style={look}
      data-testid="clip-player" data-clip-kind="code" data-clip-band={clip.band} data-family={clip.family} data-variant={clip.variant} data-chapter={item.sectionIndex} data-step={step} data-role={current.role}
      data-audio={mode} data-render={render} data-quality={quality} data-state={finished ? "finished" : playing ? "playing" : "paused"}>
      <div className="clip-head">
        <h2><small>{many ? `${chapter + 1}. kisfilm ${huOutOf(playlist.length)} · ` : ""}{item.sectionIndex + 1}. fejezet</small>{clip.title}</h2>
        <button type="button" className="clip-icon-btn" onClick={onClose} aria-label="Kisfilm bezárása" data-testid="clip-close"><X size={22} /></button>
      </div>
      <div className="cc-stage" data-testid="clip-stage" data-paused={!playing}>
        <canvas key={sceneKey} ref={canvas} className="cc-canvas" data-testid="cc-canvas" aria-hidden />
        {render === "fallback" && <div className="cc-fallback" data-testid="cc-fallback"><ul>{visualItems(current.visual).map((t, i) => <li key={`${step}:${i}`}>{t}</li>)}</ul></div>}
        <div className={`cc-hud cc-hud-${clip.family}`} aria-hidden>
          {clip.family === "play" && <span className="cc-coins" key={`c${step}`}>🪙 {coins}</span>}
          <span className="cc-role" key={`r${run}`}>{ROLE_LABEL[current.role]}</span>
          <span className="cc-dots">{clip.steps.map((_, i) => <i key={i} data-state={i < step ? "done" : i === step ? "now" : "todo"} />)}</span>
          {clip.family === "play" && current.role === "recap" && <span className="cc-levelup" key={`l${run}`}>SZINT TELJESÍTVE! <b>★ ★ ★</b></span>}
        </div>
        {captions && !diagram && <p className="cc-caption" data-testid="clip-caption" aria-live="polite" key={`s${run}`}>{current.say}</p>}
      </div>
      {diagram && (captions || mode === "silent") && <p key={step} ref={mode === "mp3" ? caption : null} className="cc-diagram-caption" data-testid="clip-caption" aria-live="polite">
        {approved && mode === "mp3" && render !== "fallback" ? expansionCaption(step, 0) : current.say}
      </p>}
      <div className="clip-controls">
        <button type="button" className="clip-icon-btn" onClick={prev} aria-label="Előző lépés" data-testid="clip-prev"><ChevronLeft size={24} /></button>
        <button type="button" className="clip-icon-btn" data-main onClick={toggle} aria-label={finished ? "Újra az elejéről" : playing ? "Szünet" : "Lejátszás"} data-testid="clip-toggle">
          {finished ? <RotateCcw size={24} /> : playing ? <Pause size={24} /> : <Play size={24} />}
        </button>
        <button type="button" className="clip-icon-btn" onClick={next} disabled={lastStep && lastChapter && !onDone} aria-label="Következő lépés" data-testid="clip-next"><ChevronRight size={24} /></button>
        <div className="clip-dots" aria-hidden>{clip.steps.map((_, i) => <span key={i} data-testid="clip-scene-dot" data-state={i < step ? "done" : i === step ? "now" : "todo"} />)}</div>
        <button type="button" className="clip-icon-btn" onClick={() => setCaptions((c) => !c)} aria-pressed={captions} aria-label={captions ? "Felirat kikapcsolása" : "Felirat bekapcsolása"} data-testid="clip-cc">{captions ? <Captions size={22} /> : <CaptionsOff size={22} />}</button>
        {mode === "silent" && <p className="clip-note" role="status">A hang most nem érhető el — a kisfilm felirattal megy tovább.</p>}
        {finished && <ClipEndContinue onContinue={onClose} />}
      </div>
    </div>
  </div>;
}

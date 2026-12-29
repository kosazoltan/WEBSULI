import { createContext, lazy, Suspense, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { Clapperboard, Play } from "lucide-react";
import { clipMediaUrl, type LessonClipsResponse } from "@shared/lesson-clip";
import { isCodeClip } from "@shared/clip-scene";
import { isFilmClip } from "@shared/film-scene";
import { clipVariantById } from "@shared/clip-variants";
import type { Section } from "@shared/lesson-schema";
import { ttsAudioUrl } from "@shared/speech-fallback";
import { stopSpeech } from "../ExperienceSpeech";
import { Clip2Player } from "./Clip2Player";
import { useLessonClips, type LessonClipsState } from "./useLessonClips";
import { clipRuns, firstLine, type ClipRun } from "./clip-runs";
import "./lesson-clips.css";

/** KISFILM-KODBOL K2: a kódos kisfilm lejátszója (és vele a `three`) külön csomagrész — a leckeoldal nem nő tőle. */
const CodeClipPlayer = lazy(() => import("./code/CodeClipPlayer"));
/** F21: a jelenet-film lejátszója külön csomagrész, a `three` nélkül. */
const FilmPlayer = lazy(() => import("./film/FilmPlayer"));

/**
 * A lecke kisfilmjeinek közös állapota: a fejezetcím melletti gomb és a „Kisfilmek lejátszása” gomb ugyanazt a lejátszót nyitja.
 * Kisfilm nélkül a gombok nem jelennek meg (régi anyag, előnézet, próba) — a lecke változatlan.
 */
type ClipContextValue = LessonClipsState & { open(sectionIndexes: number[]): void };
const ClipContext = createContext<ClipContextValue | null>(null);

export function ClipProvider({ lessonId, headings, sections, preset, children }: { lessonId?: string; headings: readonly string[]; sections?: readonly Section[]; preset?: LessonClipsResponse; children: ReactNode }) {
  const state = useLessonClips(lessonId, preset);
  const [session, setSession] = useState<{ runs: ClipRun[]; run: number; audio: HTMLAudioElement } | null>(null);
  const open = useCallback((sectionIndexes: number[]) => {
    const playlist = sectionIndexes.flatMap((sectionIndex) => {
      const clip = state.clips.get(sectionIndex);
      return clip ? [{ sectionIndex, heading: headings[sectionIndex] ?? clip.title, clip, section: sections?.[sectionIndex] }] : [];
    });
    if (!playlist.length) return;
    stopSpeech();
    // iOS Safari: a hangelemnek a gombnyomás kezelőjében kell elindulnia, különben a későbbi jelenetek hangja némán elbukik.
    const audio = new Audio();
    const opening = firstLine(playlist[0].clip);
    const first = opening.audio ? clipMediaUrl(opening.audio) : ttsAudioUrl(opening.say, "hu");
    if (first) { audio.src = first; void audio.play().catch(() => undefined); }
    setSession({ runs: clipRuns(playlist), run: 0, audio });
  }, [state.clips, headings, sections]);
  const close = useCallback(() => setSession((old) => { old?.audio.pause(); return null; }), []);
  const advance = useCallback(() => setSession((old) => (old && old.run < old.runs.length - 1 ? { ...old, run: old.run + 1 } : old)), []);
  const value = useMemo(() => ({ ...state, open }), [state, open]);
  const current = session?.runs[session.run];
  const more = !!session && session.run < session.runs.length - 1;
  return <ClipContext.Provider value={value}>
    {children}
    {session && current?.kind === "v2" && <Clip2Player key={session.run} playlist={current.items} audio={session.audio} onClose={close} onDone={more ? advance : undefined} />}
    {session && current?.kind === "code" && <Suspense fallback={<div className="clip-overlay" data-testid="clip-loading" role="status"><span className="clip-pending">Kisfilm betöltése…</span></div>}>
      <CodeClipPlayer key={session.run} playlist={current.items} audio={session.audio} onClose={close} onDone={more ? advance : undefined} />
    </Suspense>}
    {session && current?.kind === "film" && <Suspense fallback={<div className="clip-overlay" data-testid="clip-loading" role="status"><span className="clip-pending">Kisfilm betöltése…</span></div>}>
      <FilmPlayer key={session.run} playlist={current.items} audio={session.audio} onClose={close} onDone={more ? advance : undefined} />
    </Suspense>}
  </ClipContext.Provider>;
}

/** A fejezetcím melletti lejátszógomb — csak ha a fejezethez van kész kisfilm. */
export function ClipChapterButton({ sectionIndex }: { sectionIndex: number }) {
  const clips = useContext(ClipContext);
  if (!clips?.clips.has(sectionIndex)) return null;
  return <button type="button" className="clip-btn" data-testid={`clip-play-${sectionIndex}`} aria-label={`A(z) ${sectionIndex + 1}. fejezet kisfilmjének lejátszása`} onClick={() => clips.open([sectionIndex])}>
    <Clapperboard size={17} aria-hidden /><span>Kisfilm</span>
  </button>;
}

/** A tananyag tetején: az összes kész kisfilm egymás után; amíg készülnek, jelzés. */
export function ClipPlayAllButton() {
  const clips = useContext(ClipContext);
  if (!clips || (!clips.clips.size && !clips.pending)) return null;
  const indexes = [...clips.clips.keys()].sort((a, b) => a - b);
  return <div className="clip-all" data-testid="clip-all">
    {indexes.length > 0 && <button type="button" className="clip-btn" data-testid="clip-play-all" onClick={() => clips.open(indexes)}>
      <Clapperboard size={17} aria-hidden /><span>Kisfilmek lejátszása ({indexes.length})</span>
    </button>}
    {clips.pending && <span className="clip-pending" role="status" data-testid="clip-pending">Készülnek a kisfilmek…</span>}
  </div>;
}

/** Feltűnő banner a fejezet elején: előnézeti kép + „Nézd meg a fejezet kisfilmjét!" — csak kész kisfilmnél. */
export function ClipChapterBanner({ sectionIndex }: { sectionIndex: number }) {
  const clips = useContext(ClipContext);
  const clip = clips?.clips.get(sectionIndex);
  if (!clip) return null;
  const first = isCodeClip(clip) || isFilmClip(clip) ? undefined : clip.shots[0]?.image;
  // A kódos kisfilm előnézete a változat színeiből (kép nincs).
  const pal = isCodeClip(clip) ? clipVariantById(clip.variant)?.palette : undefined;
  return <button type="button" className="clip-chapter-banner" data-testid={`clip-banner-${sectionIndex}`} aria-label={`Kisfilm a fejezethez: ${clip.title}`} onClick={() => clips!.open([sectionIndex])}>
    {first && <img className="clip-banner-thumb" src={clipMediaUrl(first)} alt="" aria-hidden loading="lazy" decoding="async" />}
    {pal && <span className="clip-banner-thumb" aria-hidden data-testid="clip-banner-code" style={{ background: `linear-gradient(135deg, ${pal.sky[0]}, ${pal.sky[1]} 60%, ${pal.accent})` }} />}
    {isFilmClip(clip) && <span className="clip-banner-thumb clip-banner-film" aria-hidden data-testid="clip-banner-film"><Clapperboard size={30} /></span>}
    <span className="clip-banner-text">
      <strong>🎬 Nézd meg a fejezet kisfilmjét!</strong>
      <span className="clip-banner-title">{clip.title}</span>
    </span>
    <Play size={28} className="clip-banner-play" aria-hidden />
  </button>;
}

/** Feltűnő hős-gomb a lecke fejlécében: „Kisfilmek megnézése (N)" — csak ha van kész kisfilm. */
export function ClipHeroButton() {
  const clips = useContext(ClipContext);
  if (!clips?.clips.size) return null;
  const indexes = [...clips.clips.keys()].sort((a, b) => a - b);
  return <button type="button" className="clip-hero-btn" data-testid="clip-hero-play" aria-label="Az összes kisfilm lejátszása" onClick={() => clips.open(indexes)}>
    <Clapperboard size={20} aria-hidden />
    <span>Kisfilmek megnézése ({indexes.length})</span>
  </button>;
}

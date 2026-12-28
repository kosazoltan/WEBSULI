/** Koppintós lecke az 1–2. osztálynak (docs/specs/2026-12-28-tananyag-f18-kezdo-kor.md): egyszerre egy feladat, nagy gombok, felolvasás. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Star, Volume2, VolumeX } from "lucide-react";
import { parseTapLesson, type TapLesson, type TapRound } from "@shared/tap-lesson";
import { answerTask, nextTask, parentSentence, resultText, shuffledOptions, startRound, type RoundResult } from "@shared/tap-round";
import { getLearnerToken } from "@/lib/learnerProfile";
import { speakText, stopSpeech } from "@/lesson-runtime/ExperienceSpeech";
import { TapPicture } from "./TapPicture";
import "./tap-lesson.css";

const RATE = 0.85;
const PRAISE = ["Ügyes!", "Így van!", "Remek!", "Nagyon jó!", "Eltaláltad!"];
type Saved = { stars: string[]; quiet: boolean };
const keyOf = (id: string) => `websuli.lesson.tap.${id}`;
function readSaved(id: string): Saved {
  try {
    const raw = JSON.parse(window.localStorage.getItem(keyOf(id)) ?? "{}") as Partial<Saved>;
    return { stars: Array.isArray(raw.stars) ? raw.stars.filter((s) => typeof s === "string") : [], quiet: raw.quiet === true };
  } catch { return { stars: [], quiet: false }; }
}
function writeSaved(id: string, saved: Saved): void {
  try { window.localStorage.setItem(keyOf(id), JSON.stringify(saved)); } catch { /* tiltott tárhely: a csillag erre a megnyitásra szól */ }
}

export function TapLessonView({ material }: { material: { id: string; content?: string | null } }) {
  const lesson = useMemo(() => parseTapLesson(material.content), [material.content]);
  if (!lesson) return <div className="tap-lesson"><p className="tap-card" role="alert" data-testid="tap-broken">Ez a lecke most nem nyitható meg. Próbáld újra később!</p></div>;
  return <TapLessonPlayer key={material.id} id={material.id} lesson={lesson} />;
}

export function TapLessonPlayer({ id, lesson, report = true }: { id: string; lesson: TapLesson; report?: boolean }) {
  const [saved, setSaved] = useState(() => readSaved(id));
  const [open, setOpen] = useState<{ round: TapRound; run: number } | null>(null);
  const [silent, setSilent] = useState(false);
  const results = useRef<RoundResult[]>([]);
  const clientId = useRef<string>(typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `tap-${Date.now()}`);
  const save = (next: Saved) => { setSaved(next); writeSaved(id, next); };
  const quiet = saved.quiet;
  const say = useCallback((text: string) => { if (!quiet) speakText(text, "hu", RATE, () => setSilent(true)); }, [quiet]);
  useEffect(() => stopSpeech, []);

  const finish = (round: TapRound, missed: string[]) => {
    results.current = [...results.current.filter((r) => r.roundId !== round.id), { roundId: round.id, missed }];
    if (!saved.stars.includes(round.id)) save({ ...saved, stars: [...saved.stars, round.id] });
    if (!report) return;
    // A meglévő eredményküldés; `auto`: a szerver a körök leveleit összevárja, és a legutolsó állapotot küldi.
    void fetch("/api/material-result", {
      method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", keepalive: true,
      body: JSON.stringify({ materialId: id, subject: lesson.title, body: resultText(lesson.rounds, results.current), auto: true, clientId: clientId.current, learner: getLearnerToken() ?? undefined }),
    }).catch(() => undefined);
  };
  const start = (round: TapRound) => { stopSpeech(); setOpen({ round, run: Date.now() }); say(round.say); };
  const close = () => { stopSpeech(); setOpen(null); };
  const after = open ? lesson.rounds[lesson.rounds.indexOf(open.round) + 1] : undefined;

  return (
    <div className="tap-lesson" data-testid="tap-lesson">
      <div className="tap-bar">
        {open ? <button type="button" className="tap-round-button" onClick={close} aria-label="Vissza a körökhöz" data-testid="tap-back"><ArrowLeft aria-hidden="true" /></button> : <span />}
        <button type="button" className="tap-round-button" aria-pressed={!quiet} aria-label={quiet ? "Hang bekapcsolása" : "Hang kikapcsolása"} onClick={() => { stopSpeech(); save({ ...saved, quiet: !quiet }); }} data-testid="tap-sound">{quiet ? <VolumeX aria-hidden="true" /> : <Volume2 aria-hidden="true" />}</button>
      </div>
      {open
        ? <Round key={`${open.round.id}-${open.run}`} round={open.round} say={say} quiet={quiet} silent={silent} onFinish={(missed) => finish(open.round, missed)} onClose={close} onAgain={() => start(open.round)} next={after ? () => start(after) : undefined} />
        : <Menu lesson={lesson} stars={saved.stars} onStart={start} />}
    </div>
  );
}

function Menu({ lesson, stars, onStart }: { lesson: TapLesson; stars: string[]; onStart: (round: TapRound) => void }) {
  const current = lesson.rounds.find((r) => !stars.includes(r.id));
  return (
    <div className="tap-card">
      <h1>{lesson.title}</h1>
      {current ? <button type="button" className="tap-go" onClick={() => onStart(current)} data-testid="tap-start">{stars.length ? "Folytassuk!" : "Kezdjük!"} <ArrowRight aria-hidden="true" /></button>
        : <p className="tap-praise" data-testid="tap-all-done">Minden csillag a tiéd!</p>}
      <ol className="tap-rounds">
        {lesson.rounds.map((round, i) => {
          const done = stars.includes(round.id);
          return <li key={round.id}><button type="button" data-done={done || undefined} onClick={() => onStart(round)} data-testid={`tap-round-${round.id}`}>
            <span className="tap-number">{i + 1}</span><span>{round.title}</span><Star aria-label={done ? "Megvan a csillag" : "Még nincs csillag"} className="tap-star" />
          </button></li>;
        })}
      </ol>
      <details className="tap-parent"><summary>Szülőknek</summary>{lesson.parentGuide.map((p) => <p key={p}>{p}</p>)}</details>
    </div>
  );
}

function Round({ round, say, quiet, silent, onFinish, onClose, onAgain, next }: { round: TapRound; say: (text: string) => void; quiet: boolean; silent: boolean; onFinish: (missed: string[]) => void; onClose: () => void; onAgain: () => void; next?: () => void }) {
  const [intro, setIntro] = useState(true);
  const [state, setState] = useState(startRound);
  const orders = useMemo(() => round.tasks.map((t) => shuffledOptions(t.options.length)), [round]);
  const heading = useRef<HTMLHeadingElement>(null);
  const task = round.tasks[state.index]!;
  const praise = PRAISE[state.index % PRAISE.length]!;
  useEffect(() => { if (!intro) heading.current?.focus({ preventScroll: true }); }, [intro, state.index, state.phase === "vege"]);

  if (intro) return (
    <div className="tap-card">
      <h1>{round.title}</h1>
      {round.picture ? <TapPicture picture={round.picture} count="darab" /> : null}
      <p className="tap-prompt">{round.intro}</p>
      <button type="button" className="tap-go" onClick={() => { setIntro(false); say(task.say); }} data-testid="tap-begin">Mehet! <ArrowRight aria-hidden="true" /></button>
    </div>
  );
  if (state.phase === "vege") return (
    <div className="tap-card" data-testid="tap-end">
      <h1 ref={heading} tabIndex={-1}>Kész a kör, tiéd a csillag!</h1>
      <Star className="tap-big-star" aria-hidden="true" />
      {next ? <button type="button" className="tap-go" onClick={next} data-testid="tap-next-round">Következő kör <ArrowRight aria-hidden="true" /></button> : null}
      <div className="tap-row"><button type="button" className="tap-plain" onClick={onAgain} data-testid="tap-again">Még egyszer</button><button type="button" className="tap-plain" onClick={onClose}>Körök</button></div>
      <p className="tap-parent" data-testid="tap-parent-sentence"><strong>Szülőnek:</strong> {parentSentence(round, state.missed)}</p>
    </div>
  );

  const answer = (option: number) => {
    const after = answerTask(state, task, option);
    if (after === state) return;
    setState(after);
    say(after.phase === "jo" ? praise : after.phase === "segit" ? task.hint.say : `Nézd, ez a jó válasz. ${task.hint.say}`);
  };
  const go = () => {
    const after = nextTask(state, round);
    setState(after);
    if (after.phase === "vege") { onFinish(after.missed); say("Kész a kör, tiéd a csillag!"); } else say(round.tasks[after.index]!.say);
  };
  const helping = state.phase === "segit" || state.phase === "mutat", closed = state.phase === "jo" || state.phase === "mutat";
  const picture = helping ? task.hint.picture ?? task.picture : task.picture;
  return (
    <div className="tap-card tap-task" data-phase={state.phase} data-testid="tap-task">
      <div className="tap-progress" role="progressbar" aria-label="Haladás a körben" aria-valuemin={0} aria-valuemax={round.tasks.length} aria-valuenow={state.index + (closed ? 1 : 0)}>
        {round.tasks.map((t, i) => <span key={t.id} data-on={i < state.index + (closed ? 1 : 0) || undefined} />)}
      </div>
      <div className="tap-ask">
        <h1 ref={heading} tabIndex={-1} className="tap-prompt">{task.prompt}</h1>
        {quiet ? null : <button type="button" className="tap-round-button" onClick={() => say(helping ? task.hint.say : task.say)} aria-label="Felolvasás újra" data-testid="tap-replay"><Volume2 aria-hidden="true" /></button>}
      </div>
      {silent && !quiet && state.index === 0 ? <p className="tap-note">Ezen az eszközön most nincs hang. Olvasd el a feladatot!</p> : null}
      {picture ? <TapPicture key={`${task.id}-${helping}`} picture={picture} count={helping ? task.hint.count ?? "darab" : undefined} /> : null}
      <p className="tap-feedback" role="status">{state.phase === "jo" ? praise : helping ? task.hint.text : ""}</p>
      <div className="tap-options" data-pictures={task.options.some((o) => o.picture) || undefined} data-count={task.options.length}>
        {orders[state.index]!.map((option) => {
          const o = task.options[option]!, right = option === task.correct;
          return <button key={option} type="button" className="tap-option" disabled={state.wrong.includes(option) || (closed && !right)} data-right={(closed && right) || undefined} onClick={() => answer(option)} data-testid={right ? "tap-option-right" : "tap-option"}>
            {o.picture ? <TapPicture picture={o.picture} small /> : null}{o.label ? <span>{o.label}</span> : null}
          </button>;
        })}
      </div>
      {closed ? <button type="button" className="tap-go" onClick={go} data-testid="tap-next">Tovább <ArrowRight aria-hidden="true" /></button> : null}
    </div>
  );
}

import { useEffect, useId, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { BookOpen, Brain, PencilLine, Trophy, Download, RotateCcw, Mic, Leaf, Palette, Layers, Volume2, ArrowRight, ListChecks, LogIn } from "lucide-react";
import { Link } from "wouter";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { experienceRoundSizes, type LessonExperience } from "@shared/lesson-experience";
import { evaluateOpenAnswer, isBlankAnswer, scoreSummary, sampleTaskIds, verdictHeadline } from "@shared/lesson-experience-score";
import { CognitiveMethods } from "./CognitiveMethods";
import { DictationButton, PronounceButton, SpeakButton, prepareLessonSpeech, releaseLessonSpeech, stopSpeech } from "./ExperienceSpeech";
import { ClipPlayAllButton } from "./clips/ClipContext";
import { useExperienceRound } from "./useExperienceRound";
import { useResultReport } from "./resultReport";
import { ResultAwaitingNotice, useResultAwaiting } from "./resultAwaiting";
import { LocalStreak } from "./streakBadge";
import { LearningMode, LearningPager, useLearningPreference } from "./LearningControls";
import "./lesson-experience.css";
import { PracticeAccess } from "./SavedLessonQuiz";
import { GapQuestion, QUIZ_FORMAT_LABEL, type QuizFormatLookup } from "./quizFormat";
import { FinishPracticeButton } from "./FinishPracticeButton";
import { useRevealWhenShown } from "./revealInViewport";
import { bestVerdict, useArbiterVerdicts, type ArbiterSource } from "./arbiter";
import { lessonFlashcards } from "@shared/lesson-flashcards";
import { FlashcardReview } from "./FlashcardReview";
import { VerdictFeedback } from "./VerdictFeedback";
import { displayHeading, stripVerdictPrefix } from "@shared/lesson-ui-text";
import { balancedLayouts, choiceSeed, displayOrder } from "@shared/option-order";
import { summarizeResult, summaryCounts, type ResultSummary } from "./resultSummary";
import { useLessonNext } from "./lessonNext";
import { useLearnerAuthState } from "./learnerAuth";
import { usePlayer } from "@/hooks/usePlayer";
import { LESSON_LIST_HREF } from "@/lib/next-lesson";
import { huOutOf } from "@shared/hu-number";
import { revealTab } from "./tab-strip";

// Websuli Design §3/§6: az ötödik fül a memóriakártya-ismétlés (docs/specs/2026-10-16-websuli-ismetles.md) — csak ha van kártya.
// Spec 2026-10-21-nyelvlecke-kiejtes: nyelvleckén a második fül a kiejtésgyakorló (felolvasás + kimondás) — csak ha van nyelv.
const TABS = [{ id: "teaching", label: "Tananyag", icon: BookOpen }, { id: "pronounce", label: "Kiejtés", icon: Volume2 }, { id: "methods", label: "Módszerek", icon: Brain }, { id: "tasks", label: "Feladatok", icon: PencilLine }, { id: "quiz", label: "Kvíz", icon: Trophy }, { id: "review", label: "Ismétlés", icon: Layers }] as const;
type Tab = typeof TABS[number]["id"];
/** A diktálás nyelvválasztójának felirata (a lecke nyelvének első tagja szerint). */
const LANGUAGE_ADVERB: Record<string, string> = { en: "Angolul", fr: "Franciául", de: "Németül", es: "Spanyolul", it: "Olaszul", la: "Latinul", ru: "Oroszul" };
const languageAdverb = (language: string) => LANGUAGE_ADVERB[language.split("-")[0]] ?? "Idegen nyelven";
// MOBIL-EREDMENY-UTJA (docs/specs/2026-12-06-mobil-eredmeny-utja.md): a readable summary, "Következő lecke" and "Hibáim átnézése"
// instead of the raw JSON download (kept as a small secondary "Részletek letöltése"); guests also get a sign-in line for the parent.
function Result({ title, points, total, seconds, answers, titleRef, summary, headings, onReviewMistakes }: { title: string; points: number; total: number; seconds: number; answers: unknown; titleRef?: Ref<HTMLHeadingElement>; summary: ResultSummary; headings: string[]; onReviewMistakes: () => void }) {
  const score = scoreSummary(points, total);
  const { next } = useLessonNext();
  const { guest, failed: authFailed, retry: retryAuth } = useLearnerAuthState();
  // The /belepes player sign-in sets only the player session (no req.user), so /api/auth/user stays null: a signed-in player is not a guest.
  const { player, isLoading: playerLoading } = usePlayer();
  return <section className="fusion-result" aria-label={`${title} eredmény`}>
    <span className="fusion-eyebrow">{title} · gyakorló eredmény</span><h3 ref={titleRef} tabIndex={-1}>{score.percent}% · {score.label} ({score.grade})</h3>
    <p>{score.points} / {score.total} pont · {Math.floor(seconds / 60)} perc {seconds % 60} másodperc</p>
    <progress max={total} value={points} aria-label="Elért pontok" />
    <p className="fusion-result-counts"><strong>{summaryCounts(summary)}</strong></p>
    {summary.chapters.length > 0 && <p className="fusion-eyebrow">Fejezetenként</p>}
    {summary.chapters.length > 0 && <ul className="fusion-result-chapters" data-testid="result-chapters" aria-label="Fejezetenként">{summary.chapters.map(chapter => <li key={chapter.index}>
      <span>{chapter.index + 1}. {displayHeading(headings[chapter.index] ?? chapter.heading)}</span><strong>{chapter.right} / {chapter.total} jó</strong>
    </li>)}</ul>}
    <div className="fusion-result-actions">
      <Link href={next?.href ?? LESSON_LIST_HREF} className="fusion-primary fusion-result-next" data-testid="result-next-lesson" onClick={() => window.scrollTo({ top: 0 })}>
        <span>Következő lecke <ArrowRight size={18} aria-hidden /></span><small>{next ? next.title ?? "" : "a leckék listájához"}</small>
      </Link>
      {summary.mistakeIds.length > 0 && <button type="button" className="lesson-outline-btn fusion-result-review" onClick={onReviewMistakes}><ListChecks size={18} aria-hidden /> Hibáim átnézése</button>}
    </div>
    {authFailed && <p className="fusion-result-login" role="alert">A belépést nem sikerült ellenőrizni. <button type="button" className="lesson-ghost-btn" onClick={retryAuth}>Újra</button> <Link href="/login"><LogIn size={16} aria-hidden /> Szülő belépése</Link></p>}
    {guest && !player && !playerLoading && <p className="fusion-result-login"><Link href="/belepes"><LogIn size={16} aria-hidden /> Lépj be, hogy a szülőd is lássa</Link></p>}
    <button type="button" className="lesson-ghost-btn fusion-result-details" onClick={() => {
      const url = URL.createObjectURL(new Blob([JSON.stringify({ title, ...score, seconds, answers, measuredAt: new Date().toISOString(), assessment: "Gyakorló önellenőrzés; nem hivatalos jegy." }, null, 2)], { type: "application/json;charset=utf-8" }));
      const a = document.createElement("a"); a.href = url; a.download = "tanulasi-eredmeny.json"; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    }}><Download size={14} aria-hidden /> Részletek letöltése</button>
  </section>;
}


/** V4: a kvíztípusok címkéje (a sima egyválasztósnak nincs). */
/** V4: kiegészítő kérdés — a hiányba a választott opció kerül. */

export function LessonExperienceView({ experience: e, storageKey, reviewKey, headings, lessonId, arbiterSource, children }: { experience: LessonExperience; storageKey: string; reviewKey?: string; headings: string[]; lessonId?: string; arbiterSource?: ArbiterSource; children: (section: number | null) => ReactNode }) {
  const prefix = useId();
  const cards = useMemo(() => lessonFlashcards({ experience: e }), [e]);
  // V4, review #603: a mentett (bejelentkezett) kvíz típusa a lecke azonos kérdéséből.
  const quizFormats = useMemo<QuizFormatLookup>(() => Object.fromEntries(e.quiz.filter(q => q.format && q.format !== "choice").map(q => [q.id, { format: q.format!, question: q.question }])), [e]);
  const tabs = TABS.filter(t => (t.id !== "review" || cards.length > 0) && (t.id !== "pronounce" || !!e.language));
  // Spec 2026-10-21-nyelvlecke-kiejtes: nyelvleckén a feladatok diktálása alapból a lecke nyelvén (az angol válasz magyar felismerővel értelmetlen).
  const [dictationLanguage, setDictationLanguage] = useState(e.language ?? "hu-HU");
  const [tab, setTab] = useState<Tab>("teaching");
  const changeTab = (next: Tab) => { setTab(next); requestAnimationFrame(() => { const tabEl = document.getElementById(`${prefix}-fusion-tab-${next}`); tabEl?.closest(".fusion-view")?.scrollIntoView({ block: "start", behavior: "instant" }); revealTab(tabEl); }); };
  const [resetTarget, setResetTarget] = useState<"tasks" | "quiz" | null>(null);
  // MOBIL-EREDMENY-UTJA: "Hibáim átnézése" shows only the wrong / incomplete answers of the finished round.
  const [mistakesOnly, setMistakesOnly] = useState<"tasks" | "quiz" | null>(null);
  const [samples, setSamples] = useState<string[]>([]);
  const [rate, setRate] = useState(0.85);
  const [teachingSection, setTeachingSection] = useLearningPreference<number>(`${storageKey}:section`, 0, (v): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v < headings.length);
  const [teachingOverview, setTeachingOverview] = useState(true);
  const taskElements = useRef(new Map<string, HTMLElement>());
  const quizElements = useRef(new Map<string, HTMLElement>());
  const [savedFinished, setSavedFinished] = useState<boolean | null>(null);
  // Spec 2026-10-19-evfolyam-arculat-lathato: új kulcs — a régi érték láthatatlanul beragadhatott (a gomb nem mutatta az állapotot),
  // és minden leckét az évfolyam-színek nélkül, egyszínűen mutatott; egyszer elengedjük, mindenki színes nézettel indul.
  const [quiet, setQuiet] = useLearningPreference<boolean>("websuli:learning-quiet-v2", false, (v): v is boolean => typeof v === "boolean");
  const jumpToTeaching = (section: number) => { setTeachingSection(section); setTeachingOverview(false); changeTab("teaching"); };
  // A fejezetlista gombja ugyanazt teszi, mint a legördülő és a lapozó: az adott fejezetet mutatja, a panel tetejére görget.
  const jumpToChapter = (index: number) => { setTeachingSection(index); setTeachingOverview(false); requestAnimationFrame(() => document.getElementById(`${prefix}-fusion-panel-teaching`)?.scrollIntoView({ block: "start" })); };
  const { taskRound, quizRound } = experienceRoundSizes(e);
  const taskState = useExperienceRound(e.tasks, taskRound, `${storageKey}:tasks`, () => sampleTaskIds(e.tasks, taskRound));
  const quizState = useExperienceRound(e.quiz, quizRound, `${storageKey}:quiz`);
  // Tanulói eredmény e-mailben (2026-10-17-eredmeny-email): a kiértékelés után a háttérben, egyszer. A szerveres (bejelentkezett)
  // kvízt a szerver maga küldi; a helyi kvíz csak vendégnél él: a lezárása vagy az utolsó kérdés megválaszolása küld.
  useEffect(() => {
    if (tab === "tasks") taskState.setRound(old => old.startedAt ? old : { ...old, startedAt: Date.now() });
    if (tab === "quiz") quizState.setRound(old => old.startedAt ? old : { ...old, startedAt: Date.now() });
  }, [tab, taskState.round.startedAt, quizState.round.startedAt]);
  const tasks = taskState.round.ids.map(id => e.tasks.find(t => t.id === id)!);
  const quiz = quizState.round.ids.map(id => e.quiz.find(q => q.id === id)!);
  // Spec 2026-11-02-valasz-keveres: one balanced option layout per quiz round (the round ids are stable across reloads).
  const quizRoundIds = quizState.round.ids;
  const quizLayout = useMemo(() => balancedLayouts(quizRoundIds.map(id => e.quiz.find(q => q.id === id)!)), [quizRoundIds, e.quiz]);
  // Tételgyár T7.2: kiértékelés után a nem teljes pontos válaszokat a döntőbíró is átnézi; az ítélet csak emelhet.
  const taskChecks = tasks.map(t => ({ id: t.id, answer: taskState.round.answers[t.id] ?? "", det: evaluateOpenAnswer(taskState.round.answers[t.id] ?? "", t) }));
  const arbiter = useArbiterVerdicts(`${storageKey}:tasks:arbiter:${taskState.round.startedAt}:${taskState.round.finishedAt ?? 0}`, arbiterSource, !!taskState.round.finishedAt, taskChecks);
  const finalVerdict = (id: string) => { const check = taskChecks.find(c => c.id === id)!; return bestVerdict(check.det, arbiter.verdicts[id]); };
  const taskPoints = tasks.reduce((sum, t) => sum + finalVerdict(t.id).score, 0);
  // Tanulói eredmény e-mailben (2026-10-17-eredmeny-email): a kiértékelés után a háttérben, egyszer. Review #280: a feladatok csak akkor,
  // ha minden döntőbíróra jogosult válasz ítéletet kapott (a szerver addigra a gyorsítótárában tartja). A szerveres (bejelentkezett)
  // kvízt a szerver maga küldi; a helyi kvíz csak vendégnél él: a lezárása VAGY az utolsó kérdés megválaszolása küld (spec
  // 2026-11-17-eredmeny-email-kviz — a kvíz azonnal visszajelez, a lezáró gombot sokan meg sem nyomják).
  const arbiterSettled = !arbiterSource || taskChecks.every(c => c.det.state === "ok" || !c.answer.trim() || !!arbiter.verdicts[c.id]);
  useResultReport(lessonId, "tasks", taskState.round, storageKey, arbiterSettled);
  useResultReport(lessonId, "quiz", quizState.round, storageKey);
  const taskReveal = useRevealWhenShown<HTMLHeadingElement>(!!taskState.round.finishedAt);
  const quizReveal = useRevealWhenShown<HTMLHeadingElement>(!!quizState.round.finishedAt);
  // U4d: az összevont eredménylevél a másik részre vár — figyelmeztetés a lecke tetején és a kész rész alatt.
  const awaiting = useResultAwaiting(lessonId);
  const quizPoints = quiz.filter(q => quizState.round.picks[q.id] === q.correctIndex).length;
  // MOBIL-EREDMENY-UTJA: readable summary + the mistakes to review (wrong, incomplete or unanswered).
  const taskSummary = summarizeResult(tasks.map(t => { const state = finalVerdict(t.id).state; return { id: t.id, sectionIndex: t.sectionIndex, state: state === "ok" ? "right" as const : state === "partial" ? "partial" as const : "wrong" as const }; }), headings);
  const quizSummary = summarizeResult(quiz.map(q => ({ id: q.id, sectionIndex: q.sectionIndex, state: quizState.round.picks[q.id] === q.correctIndex ? "right" as const : "wrong" as const })), headings);
  const reviewTasks = mistakesOnly === "tasks" && !!taskState.round.finishedAt;
  const reviewQuiz = mistakesOnly === "quiz" && !!quizState.round.finishedAt;
  const reviewMistakes = (target: "tasks" | "quiz") => {
    const ids = (target === "tasks" ? taskSummary : quizSummary).mistakeIds;
    setMistakesOnly(target);
    // Tasks: the existing sample-answer block opens for every mistake (the model answer is the "correct answer" of a written task).
    if (target === "tasks") { setSamples(old => [...new Set([...old, ...ids])]); taskState.setRound(old => ({ ...old, sampleViewed: [...new Set([...old.sampleViewed, ...ids])] })); }
    requestAnimationFrame(() => {
      const element = (target === "tasks" ? taskElements : quizElements).current.get(ids[0]);
      element?.scrollIntoView({ block: "center" }); element?.focus({ preventScroll: true });
    });
  };
  const showAll = (target: "tasks" | "quiz") => <div className="fusion-review-bar" role="status"><span>Csak a hibás válaszaid látszanak ({(target === "tasks" ? taskSummary : quizSummary).mistakeIds.length}).</span><button type="button" className="lesson-outline-btn" onClick={() => setMistakesOnly(null)}>Minden kérdés mutatása</button></div>;
  // V5c (docs/specs/2026-11-25-v5c-sorozatjelveny.md): sorozatjelvény a kvíz végén — csak kapcsolóval, csak megjelenítés.
  const quizDone = !!quizState.round.finishedAt || (quiz.length > 0 && quiz.every(q => quizState.round.picks[q.id] !== undefined));
  // V5c / review #606: a sorozat a helyi kvíz ágában rögzül (`LocalStreak` a PracticeAccess children-ében) — itt csak a bemenet készül.
  const streakInput = { done: quizDone, lessonKey: lessonId ?? storageKey, roundKey: `${storageKey}|${quizState.round.startedAt}|${quizState.round.ids.join(",")}`, percent: quiz.length ? Math.round((quizPoints / quiz.length) * 100) : 0 };
  // Fülváltáskor és a lecke elhagyásakor minden hang leáll — a tartalék MP3 és az indulási őr is (spec 2026-11-10-hibavadaszat A1).
  useEffect(() => () => { stopSpeech(); }, [tab]);
  // S8d: nyelvleckénél a szószedet hangjai a lecke megnyitásakor a háttérben előtöltődnek (egy jegyzék-kérés, korlátozott párhuzamosság);
  // a lecke elhagyásakor a letöltések megszakadnak és a hangelemek felszabadulnak.
  // Az effekt a lecke TARTALMÁTÓL függ (nyelv + szövegek), nem az objektum azonosságától: a szülő minden újrarenderelése új
  // objektumfát ad — attól a szóló hang nem szakadhat meg, és a pufferek nem dobódhatnak el.
  const speechKey = e.language ? [e.language, ...e.glossary.flatMap(entry => [entry.word, entry.example])].join("\u0001") : "";
  useEffect(() => { if (!speechKey) return; const [language, ...texts] = speechKey.split("\u0001"); prepareLessonSpeech(texts, language); }, [speechKey]);
  useEffect(() => () => releaseLessonSpeech(), []);
  const seconds = (round: typeof taskState.round) => Math.max(0, Math.floor(((round.finishedAt ?? Date.now()) - round.startedAt) / 1000));
  return <div className="fusion-view" data-quiet={quiet} data-quiz-guided={false}>
    <nav className="fusion-tabs" role="tablist" aria-label="A tananyag oldalai" data-tabs={tabs.length}>{tabs.map(({ id, label, icon: Icon }, i) => <button key={id} id={`${prefix}-fusion-tab-${id}`} role="tab" aria-selected={tab === id} aria-controls={`${prefix}-fusion-panel-${id}`} tabIndex={tab === id ? 0 : -1} onClick={() => changeTab(id)} onKeyDown={event => {
      if (["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) {
        event.preventDefault();
        const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (i + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length;
        changeTab(tabs[next].id); document.getElementById(`${prefix}-fusion-tab-${tabs[next].id}`)?.focus();
      }
    }}><Icon size={19} /><span>{label}</span></button>)}</nav>
    <div className="learning-toolbar"><span className="fusion-eyebrow">Egy lépés, egy új felismerés</span><button type="button" className="lesson-ghost-btn learning-quiet" data-on={quiet} onClick={() => setQuiet(!quiet)} title={quiet ? "Most a tompított, egyszínű nézet látszik — vissza az évfolyam színeihez" : "Tompított, egyszínű nézet kevesebb ingerrel"} data-testid="learning-quiet">{quiet ? <><Palette size={16} /> Színes nézet</> : <><Leaf size={16} /> Csendes nézet</>}</button></div>
    {awaiting && <ResultAwaitingNotice awaiting={awaiting} onGo={changeTab} />}
    <div role="tabpanel" id={`${prefix}-fusion-panel-teaching`} aria-labelledby={`${prefix}-fusion-tab-teaching`} hidden={tab !== "teaching"} className="fusion-panel">
      {/* Spec 2026-10-22-lecke-szeles-elrendezes: ≥ 1200 px-en bal oldalon sticky fejezetlista, jobbra a fejezet; alatta a legördülő marad. */}
      <div className="fusion-teaching-layout">
        <nav className="fusion-chapter-nav" aria-label="Fejezetek" data-testid="chapter-nav"><ol>{headings.map((heading, index) => <li key={index}><button type="button" aria-current={index === teachingSection ? "true" : undefined} onClick={() => { jumpToChapter(index); }}><span className="fusion-chapter-no" aria-hidden>{index + 1}</span><span className="fusion-chapter-name">{displayHeading(heading)}</span></button></li>)}</ol></nav>
        <div className="fusion-teaching-main space-y-6">
          {e.language && <button type="button" className="fusion-pronounce-entry" data-testid="pronounce-entry" onClick={() => changeTab("pronounce")}><Volume2 size={22} /><span><strong>Kiejtésgyakorló</strong> · hallgasd meg a szavakat és a mondatokat, majd mondd ki őket — a program meghallgat és visszajelez.</span></button>}
          <div className="learning-book-head"><label className="fusion-label">Fejezet<select aria-label="Fejezet" value={teachingSection} onChange={event => { setTeachingSection(Number(event.target.value)); setTeachingOverview(false); }}>{headings.map((heading, index) => <option key={index} value={index}>{index + 1}. {heading}</option>)}</select></label><LearningMode overview={teachingOverview} onChange={setTeachingOverview} label="tananyag" /><ClipPlayAllButton /></div>
          {children(teachingOverview ? null : teachingSection)}
          {!teachingOverview && <>
            <details className="learning-methods-inline"><summary>Próbáld ki az összefüggést!</summary><CognitiveMethods key={teachingSection} methods={e.methods.filter(m => m.sectionIndex === teachingSection)} /></details>
            <LearningPager index={teachingSection} count={headings.length} label="fejezet" onChange={index => { setTeachingSection(index); requestAnimationFrame(() => document.getElementById(`${prefix}-fusion-panel-teaching`)?.scrollIntoView({ block: "start" })); }} />
          </>}
        </div>
      </div>
    </div>
    {e.language && <div role="tabpanel" id={`${prefix}-fusion-panel-pronounce`} aria-labelledby={`${prefix}-fusion-tab-pronounce`} hidden={tab !== "pronounce"} className="fusion-panel">
      <section className="lesson-block fusion-glossary"><h2>Szószedet · hallgasd és mondd utánam!</h2>
        <p className="fusion-intro">Nyomd meg a <strong>Meghallgatás</strong> gombot, ismételd el hangosan, majd a <strong>Mondd ki!</strong> gombbal ellenőrizd a kiejtésed.</p>
        <label className="fusion-label">Felolvasás sebessége: {rate.toFixed(2)}×<input type="range" min="0.5" max="1.2" step="0.05" value={rate} onChange={ev => setRate(Number(ev.target.value))} /></label>
        {e.glossary.map(entry => <article key={entry.word}><h3 lang={e.language}>{entry.word}</h3><p>{entry.translation} · {entry.partOfSpeech}</p><div className="fusion-say"><SpeakButton text={entry.word} language={e.language!} rate={rate} /><PronounceButton target={entry.word} language={e.language!} active={tab === "pronounce"} /></div><p lang={e.language}>{entry.example}</p><p>{entry.exampleTranslation}</p><div className="fusion-say"><SpeakButton text={entry.example} language={e.language!} rate={rate} /><PronounceButton target={entry.example} language={e.language!} active={tab === "pronounce"} /></div></article>)}
      </section>
    </div>}
    <div role="tabpanel" id={`${prefix}-fusion-panel-methods`} aria-labelledby={`${prefix}-fusion-tab-methods`} hidden={tab !== "methods"} className="fusion-panel"><CognitiveMethods methods={e.methods} /></div>
    <div role="tabpanel" id={`${prefix}-fusion-panel-tasks`} aria-labelledby={`${prefix}-fusion-tab-tasks`} hidden={tab !== "tasks"} className="fusion-panel">
      <div className="fusion-round-head"><div><span className="fusion-eyebrow">Fogalmazd meg a saját szavaiddal</span><h2>Feladatok</h2><p>{taskRound} feladat {huOutOf(e.tasks.length)} · írásban és szóban</p></div><button className="lesson-outline-btn" onClick={() => setResetTarget("tasks")}><RotateCcw size={17} /> Új feladatsor</button></div>
      <p className="fusion-intro">A szóbeli feladatot először mondd el, majd írd vagy diktáld be a válaszod. Az automatikus ellenőrzés fogalmakat keres; a mintaválasz segít megítélni a jelentést.{arbiterSource && " A nem teljesen pontos válaszokat egy mesterséges intelligencia is átnézi."}</p>
      {e.language && <div className="fusion-dictation-language" role="group" aria-label="A diktálás nyelve"><span>A diktálás nyelve:</span>{[e.language, "hu-HU"].map(language => <button key={language} type="button" className="lesson-ghost-btn" aria-pressed={dictationLanguage === language} onClick={() => setDictationLanguage(language)}>{language === "hu-HU" ? "Magyarul" : languageAdverb(language)}</button>)}</div>}
      {reviewTasks && showAll("tasks")}
      <div className="fusion-task-list">{tasks.map((t, index) => {
        if (reviewTasks && !taskSummary.mistakeIds.includes(t.id)) return null;
        const graded = !!taskState.round.finishedAt;
        const verdict = finalVerdict(t.id);
        const answer = taskState.round.answers[t.id] ?? "";
        const blank = verdict.state === "fail" && isBlankAnswer(answer);
        return <section className="lesson-block fusion-task" key={t.id} data-task-id={t.id} tabIndex={-1} ref={element => { if (element) taskElements.current.set(t.id, element); else taskElements.current.delete(t.id); }}>
          <span className="fusion-eyebrow">{index + 1}. feladat {t.mode === "oral" && <><Mic size={14} /> Szóbeli gyakorlás</>}</span><h3>{t.q}</h3>
          <label className="fusion-label">A válaszod<textarea maxLength={4000} value={taskState.round.answers[t.id] ?? ""} disabled={graded} onChange={ev => taskState.setRound(old => ({ ...old, answers: { ...old.answers, [t.id]: ev.target.value } }))} /></label>
          {!graded && <DictationButton active={tab === "tasks" && !resetTarget} language={dictationLanguage} onText={text => taskState.setRound(old => ({ ...old, answers: { ...old.answers, [t.id]: `${old.answers[t.id] ?? ""} ${text}`.trim().slice(0, 4000) } }))} />}
          {graded && <div className="fusion-verdict" data-state={verdict.state}><strong>{verdictHeadline(verdict, answer)} · {verdict.score} pont</strong>{!blank && <p>{verdict.reason}</p>}
            {verdict.arbiter && <p className="fusion-arbiter" data-testid="arbiter-note">A döntőbíró {verdict.state === "ok" ? "elfogadta" : "részben elfogadta"} a saját megfogalmazásodat.</p>}
            {arbiter.pending.has(t.id) && <p className="fusion-arbiter" role="status">A válaszodat egy tanári segéd is átnézi…</p>}</div>}
          {(graded || t.mode === "oral") && <button className="lesson-outline-btn" onClick={() => { setSamples(old => old.includes(t.id) ? old.filter(id => id !== t.id) : [...old, t.id]); taskState.setRound(old => ({ ...old, sampleViewed: [...new Set([...old.sampleViewed, t.id])] })); }}>Mintaválasz {samples.includes(t.id) ? "elrejtése" : "megnézése"}</button>}
          {samples.includes(t.id) && <p className="lesson-answer">{t.sample}</p>}
          <button className="lesson-ghost-btn fusion-source-link" onClick={() => jumpToTeaching(t.sectionIndex)}>Vissza a magyarázathoz</button>
        </section>;
      })}</div>
      {!taskState.round.finishedAt ? <FinishPracticeButton className="fusion-primary" total={tasks.length} unanswered={tasks.filter(t => !taskState.round.answers[t.id]?.trim()).length} onContinue={() => {
        const task = tasks.find(task => !taskState.round.answers[task.id]?.trim());
        const element = task && taskElements.current.get(task.id);
        element?.scrollIntoView({ block: "center" }); element?.querySelector("textarea")?.focus({ preventScroll: true });
      }} onFinish={() => { taskReveal.request(); taskState.setRound(old => ({ ...old, finishedAt: Date.now() })); }}>Feladatok kiértékelése</FinishPracticeButton> : <Result titleRef={taskReveal.ref} title="Feladatok" points={taskPoints} total={tasks.length} seconds={seconds(taskState.round)} answers={tasks.map(t => ({ question: t.q, answer: taskState.round.answers[t.id] ?? "", ...finalVerdict(t.id), sampleViewed: taskState.round.sampleViewed.includes(t.id) }))} summary={taskSummary} headings={headings} onReviewMistakes={() => reviewMistakes("tasks")} />}
      {awaiting === "quiz" && <ResultAwaitingNotice awaiting={awaiting} onGo={changeTab} />}
    </div>
    <div role="tabpanel" id={`${prefix}-fusion-panel-quiz`} aria-labelledby={`${prefix}-fusion-tab-quiz`} hidden={tab !== "quiz"} className="fusion-panel fusion-panel-quiz" data-overview={true} data-finished={savedFinished ?? !!quizState.round.finishedAt}>
      <PracticeAccess lessonId={lessonId} enabled={tab === "quiz"} formats={quizFormats} onFinished={setSavedFinished} onReview={id => jumpToTeaching(e.quiz.find(q => q.id === id)?.sectionIndex ?? 0)}>
      <div className="fusion-round-head"><div><span className="fusion-eyebrow">Helyi önellenőrzés</span><h2>Kvíz</h2><p>{quizRound} kérdés {huOutOf(e.quiz.length)} · {Object.keys(quizState.round.picks).length} megválaszolva · {quizPoints} pont</p></div><div className="learning-round-actions"><button className="lesson-outline-btn" onClick={() => setResetTarget("quiz")}><RotateCcw size={17} /> Új kvíz</button></div></div>
      {reviewQuiz && showAll("quiz")}
      {quiz.map((q, index) => {
        if (reviewQuiz && !quizSummary.mistakeIds.includes(q.id)) return null;
        const pick = quizState.round.picks[q.id];
        // V4: a kvíztípus címkéje és a kiegészítés hiánya (index-alapú; docs/specs/2026-11-24-valtozatossag-12-tengely-vegrehajtas.md).
        const format = q.format ?? "choice";
        return <section className="lesson-block fusion-quiz" key={q.id} data-quiz-id={q.id} data-quiz-format={format} tabIndex={-1} ref={element => { if (element) quizElements.current.set(q.id, element); else quizElements.current.delete(q.id); }}><span className="fusion-eyebrow">{index + 1}. kérdés{QUIZ_FORMAT_LABEL[format] ? ` · ${QUIZ_FORMAT_LABEL[format]}` : ""}</span><h3>{format === "fillGap" ? <GapQuestion text={q.question} fill={pick !== undefined ? q.options[pick] : undefined} /> : q.question}</h3><div className="fusion-choices">{/* Spec 2026-11-02-valasz-keveres: shuffled display order, `i` stays the stored index. */}{(quizLayout.get(choiceSeed(q.question, q.options)) ?? displayOrder(choiceSeed(q.question, q.options), q.options, q.feedbackPerOption)).map((i, position) => <button className="lesson-option" key={i} disabled={pick !== undefined || !!quizState.round.finishedAt} aria-pressed={pick === i} data-state={pick === i ? i === q.correctIndex ? "right" : "wrong" : undefined} onClick={() => quizState.setRound(old => old.picks[q.id] !== undefined ? old : ({ ...old, picks: { ...old.picks, [q.id]: i }, lastAnsweredAt: Date.now() }))}><span className="lesson-option-key">{"ABCD"[position]}</span>{q.options[i]}</button>)}</div>
          {pick !== undefined && <VerdictFeedback right={pick === q.correctIndex} text={q.feedbackPerOption[pick]} question={{ text: q.question, options: q.options }} />}
          {reviewQuiz && pick !== undefined && pick !== q.correctIndex && <p className="fusion-review-answer">Helyes válasz: {q.options[q.correctIndex]}</p>}
          {quizState.round.finishedAt && pick === undefined && <p>Nem válaszoltál · 0 pont. Helyes válasz: {q.options[q.correctIndex]}. {stripVerdictPrefix(q.feedbackPerOption[q.correctIndex], true)}</p>}
        </section>;
      })}
      {!quizState.round.finishedAt ? <FinishPracticeButton className="fusion-primary" total={quiz.length} unanswered={quiz.filter(q => quizState.round.picks[q.id] === undefined).length} onContinue={() => {
        const question = quiz.find(question => quizState.round.picks[question.id] === undefined);
        const element = question && quizElements.current.get(question.id);
        element?.scrollIntoView({ block: "center" }); element?.focus({ preventScroll: true });
      }} onFinish={() => { quizReveal.request(); quizState.setRound(old => ({ ...old, finishedAt: Date.now() })); }}>Kvíz kiértékelése</FinishPracticeButton> : <Result titleRef={quizReveal.ref} title="Kvíz" points={quizPoints} total={quiz.length} seconds={seconds(quizState.round)} answers={quiz.map(q => ({ question: q.question, pickedIndex: quizState.round.picks[q.id] ?? null, correctIndex: q.correctIndex }))} summary={quizSummary} headings={headings} onReviewMistakes={() => reviewMistakes("quiz")} />}
      <LocalStreak {...streakInput} />
      </PracticeAccess>
      {awaiting === "tasks" && <ResultAwaitingNotice awaiting={awaiting} onGo={changeTab} />}
    </div>
    {cards.length > 0 && <div role="tabpanel" id={`${prefix}-fusion-panel-review`} aria-labelledby={`${prefix}-fusion-tab-review`} hidden={tab !== "review"} className="fusion-panel">
      {/* Review #269: a vendégállapot a stabil leckekulcs alatt él (nem a teljes experience-lenyomat alatt), így a lecke javítása után
          a változatlan, tartalomhoz kötött azonosítójú kártyák megtartják az ütemezésüket. */}
      <FlashcardReview cards={cards} lessonId={lessonId} storageKey={reviewKey ?? storageKey} active={tab === "review"} />
    </div>}
    <Dialog open={resetTarget !== null} onOpenChange={open => { if (!open) setResetTarget(null); }}><DialogContent className="fusion-dialog"><DialogTitle>Új gyakorlókör?</DialogTitle><DialogDescription>A mostani válaszokat új feladatsor váltja fel. Ha szeretnéd megőrizni az eredményt, előbb töltsd le.</DialogDescription><div className="flex gap-3 flex-wrap"><button onClick={() => setResetTarget(null)}>Mégse</button><button onClick={() => { if (resetTarget === "tasks") { taskState.reset(); setSamples([]); } else { quizState.reset(); } setMistakesOnly(null); setResetTarget(null); }}>Új kör indítása</button></div></DialogContent></Dialog>
  </div>;
}

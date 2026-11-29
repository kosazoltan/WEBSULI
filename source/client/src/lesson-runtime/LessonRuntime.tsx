import { createContext, useContext, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { lessonHeaderGradeLabel } from "@shared/classrooms";
import { BookOpen, CheckCircle2, ChevronRight, HelpCircle, Leaf, Lightbulb, ListChecks, Sparkles, Swords, Target, Volume2, XCircle, PlayCircle, Hand, Image as ImageIcon } from "lucide-react";
import { SourceImageAnim } from "./blocks/source-image";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  ageBandForClassroom,
  type AgeBand,
  type Block,
  type Lesson,
  type Section,
} from "@shared/lesson-schema";
import { BAND_THEME, learningAgeGroup } from "@shared/lesson-band";
import { blockLabel } from "@shared/lesson-block-label";
import { sourceVisualProblems } from "@shared/lesson-visual-params";
import { LESSON_FONT_FALLBACK, lessonFontPair, nfcDeep } from "@shared/lesson-typography";

import { SectionProba } from "./SectionProba";
import { ANIMATE_REGISTRY } from "./blocks/animate-blocks";
import { TRY_REGISTRY } from "./blocks/try-blocks";
import { prefersReducedMotion, readAloudEnabled, speak, speechSupported } from "@/lib/tts";
import {
  useLessonProgress,
  type TrySnapshot,
} from "./useLessonProgress";
import "./lesson-theme.css";
import { splitEmphasis, stripEmphasis } from "@shared/lesson-visuals";
import { balancedLayouts, choiceSeed, displayOrder } from "@shared/option-order";
import "./triangle-lab.css";
import "./decision-story.css";
import { LessonExperienceView } from "./LessonExperienceView";
import { ClipChapterBanner, ClipChapterButton, ClipHeroButton, ClipProvider } from "./clips/ClipContext";
import type { LessonClipsResponse } from "@shared/lesson-clip";
import type { ArbiterSource } from "./arbiter";
import "./lesson-grade.css";
import { LessonArt, lessonArtFor } from "./LessonArt";
import { BlockMarker, DesignBandContext, SectionDivider, SectionMascot } from "./BlockArt";
import { experienceFingerprint } from "./useExperienceRound";
// Websuli Design (docs/specs/2026-10-16-websuli-design.md): az öt évfolyamsávos arculat — a többi lecke-CSS UTÁN, hogy az azonos
// specificitású szabályoknál is ez érvényesüljön.
import "./lesson-design.css";
import { DESIGN_THEMES, DESIGN_TOPBAR_TAGLINE, designThemeForClassroom } from "@shared/lesson-design";
import { BAND_ICON } from "@/lib/band-icons";
import { VerdictFeedback } from "./VerdictFeedback";
import { FeedbackVarietyContext } from "./feedback-variety";
import { explainIsLong, explainParts } from "./explain-paragraphs";
import { displayHeading } from "@shared/lesson-ui-text";

/** A koncepciókép sávjelvényei: levél · iránytű · agy · lombik · emelkedő grafikon (szabályterv 1.2). */

/**
 * The Lesson Runtime: one audited renderer for every lesson.
 *
 * Lessons used to be generated HTML pages, so each one shipped its own layout, its own
 * behaviour and its own scripts — which is why the CSP had to stay loose and why nothing
 * could be checked. Rendering structured data instead means the markup is ours: no
 * foreign script executes, the age-band styling is consistent, and every tap target can
 * be held to 44 px in one place rather than in a hundred generated files.
 *
 * LS-2 renders explain / example / check / recap; LS-4 lands the 8 animate and 3 try
 * kinds from the registries in ./blocks (a static guard test pins full coverage).
 *
 * LS-9 (2026-09-06): the band now drives the whole visual system, not just font size.
 * Measured before: kid/teen/senior rendered the same white card list. The root carries
 * `data-band`, `lesson-theme.css` keys every colour token on it, and the structure gained
 * a hero header, a sticky section progress bar, typed block headers and an infographic
 * recap. Owner picked the dark "C · divergent" direction from the variant board.
 */

const FullTeachingContext = createContext(false);
/** Spec 2026-11-02-valasz-keveres: the lesson-wide balanced option layouts (key: choiceSeed); null outside a lesson. */
const ChoiceLayoutContext = createContext<Map<string, number[]> | null>(null);
const OPTION_KEYS = "ABCDEFGH";

function BlockHead({ icon: Icon, label, kind }: { icon: typeof BookOpen; label: string; kind?: string }) {
  // Arculati bank S2: a sáv blokkjelzője a lucide ikon helyett (ha nincs vagy nem töltődik be, a lucide marad).
  const fallback = <Icon className="w-3.5 h-3.5" aria-hidden />;
  return (
    <span className="lesson-block-head">
      {kind ? <BlockMarker kind={kind} fallback={fallback} /> : fallback}
      {label}
    </span>
  );
}

/** Spec 2026-09-20: `**kulcskifejezés**` → kiemelés; a jelölés sosem jut a képernyőre nyersen. */
function RichText({ text }: { text: string }) {
  const runs = splitEmphasis(text);
  return (
    <>
      {runs.map((r, i) => (r.key ? <mark key={i} className="lesson-key">{r.text}</mark> : <span key={i}>{r.text}</span>))}
    </>
  );
}

function ExplainBlock({ block, band, label }: { block: Extract<Block, { kind: "explain" }>; band: AgeBand; label?: string }) {
  const theme = BAND_THEME[band];
  // Spec 2026-11-08-borito-blokkcimkek: a fejléc a tartalomból (Célkártya, mese, mélység); a mélységjelző chip nem ismétli a fejlécet.
  const head = label ?? theme.labels.explain;
  // The gate is computed once per mount: reduced motion and speech support do not
  // change mid-page in practice, and the button is the ONLY call site of speak() —
  // so speech can never start without a user gesture (LS-4 TTS contract).
  const [canSpeak] = useState(() =>
    readAloudEnabled({
      readAloud: block.readAloud,
      reducedMotion: prefersReducedMotion(),
      supported: speechSupported(),
    }),
  );

  return (
    <div className={cn("lesson-block space-y-1", theme.body)} data-block="explain" data-depth={block.depth} data-long={explainIsLong(block.text) ? "true" : undefined}>
      <BlockHead icon={BookOpen} label={head} kind="explain" />
      {block.depth !== "core" && head === theme.labels.explain && (
        <span className="lesson-muted inline-flex items-center gap-1 text-xs">
          <Lightbulb className="w-3 h-3" />
          {block.depth === "why" ? "Miért?" : "Mélyebben"}
        </span>
      )}
      {explainParts(block.text).map((part, i) => (part.kind === "ul"
        ? <ul key={i} className="lesson-explain-list">{part.items.map((item, k) => <li key={k}><RichText text={item} /></li>)}</ul>
        : <p key={i}><RichText text={part.text} /></p>))}
      {canSpeak && (
        <Button
          variant="ghost"
          size="sm"
          className="lesson-ghost-btn min-h-11"
          data-testid="read-aloud"
          onClick={() => speak(stripEmphasis(block.text))}
        >
          <Volume2 className="w-4 h-4 mr-1" /> Felolvasás
        </Button>
      )}
    </div>
  );
}

function ExampleBlock({ block, band }: { block: Extract<Block, { kind: "example" }>; band: AgeBand }) {
  const theme = BAND_THEME[band];
  const fullTeaching = useContext(FullTeachingContext);
  const [shown, setShown] = useState(fullTeaching ? block.steps.length : 0);
  const allShown = shown >= block.steps.length;

  return (
    <div className="lesson-block space-y-3" data-block="example">
      <BlockHead icon={Sparkles} label={theme.labels.example} kind="example" />
      <p className={cn("font-medium", theme.body)}>{block.problem}</p>

      {/* Spec 2026-09-29: számozott lépés-körök teljes méretű szöveggel (a `text-sm` lista apró volt). */}
      <ol className="lesson-steps">
        {block.steps.slice(0, shown).map((step, i) => (
          <li key={i}>{step}</li>
        ))}
      </ol>

      {/* Legacy stepper stays available; the fusion teaching page shows the worked example in full. */}
      {!allShown ? (
        <Button
          variant="outline"
          className="lesson-outline-btn min-h-11 min-w-11"
          onClick={() => setShown((s) => s + 1)}
          data-testid="example-next-step"
        >
          <ChevronRight className="w-4 h-4 mr-1" />
          {shown === 0 ? "Első lépés" : "Következő lépés"}
        </Button>
      ) : (
        <p className="lesson-answer">Eredmény: {block.answer}</p>
      )}
    </div>
  );
}

function CheckBlock({
  block,
  band,
  onPick,
  picked: controlledPicked,
  label,
}: {
  block: Extract<Block, { kind: "check" }>;
  band: AgeBand;
  onPick?: (pickedIndex: number) => void;
  /** B7: restored pick from localStorage (controlled when provided). */
  picked?: number | null;
  /** Spec 2026-11-08-tartalmi-fejlecek-2: a kérdés IQ-formája szerinti fejléc. */
  label?: string;
}) {
  const theme = BAND_THEME[band];
  const [localPicked, setLocalPicked] = useState<number | null>(controlledPicked ?? null);
  const picked = controlledPicked !== undefined ? controlledPicked : localPicked;
  const [hintOpen, setHintOpen] = useState(false);
  const correct = picked !== null && picked === block.correctIndex;
  // Spec 2026-11-02-valasz-keveres: shuffled display order; `i` stays the stored index (picks, server grading, feedback).
  const layout = useContext(ChoiceLayoutContext);
  const order = useMemo(() => {
    const seed = choiceSeed(block.question, block.options);
    return layout?.get(seed) ?? displayOrder(seed, block.options, block.feedbackPerOption);
  }, [layout, block.question, block.options, block.feedbackPerOption]);

  const pick = (i: number) => {
    setLocalPicked(i);
    // The section's Próba is graded on the server from these indices (LS-3b).
    onPick?.(i);
  };

  return (
    <div className={cn("lesson-block space-y-3", block.boss && "ring-2 ring-amber-400 rounded-xl p-3")} data-block="check" data-boss={block.boss ? "true" : undefined}>
      {/* V5b: a fejezetvégi boss-kérdés kiemelt fejléccel. */}
      <BlockHead icon={block.boss ? Swords : HelpCircle} label={block.boss ? "Főellenség-kérdés" : label ?? theme.labels.check} kind="check" />
      <p className={cn("font-medium", theme.body)}>{block.question}</p>

      <div className="grid gap-2">
        {order.map((i, position) => {
          const option = block.options[i];
          const isPicked = picked === i;
          const isRight = i === block.correctIndex;
          const state = isPicked ? (isRight ? "right" : "wrong") : undefined;
          return (
            <button
              key={i}
              onClick={() => pick(i)}
              disabled={correct}
              data-testid={`check-option-${i}`}
              data-state={state}
              className="lesson-option transition-colors disabled:cursor-default"
            >
              <span className="lesson-option-key" aria-hidden>
                {OPTION_KEYS[position] ?? position + 1}
              </span>
              <span className="flex items-start gap-2">
                {isPicked &&
                  (isRight ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  ))}
                <span>{option}</span>
              </span>
            </button>
          );
        })}
      </div>

      {/* Feedback is written per option, so a wrong pick teaches instead of just failing. */}
      {picked !== null && (
        <VerdictFeedback right={picked === block.correctIndex} text={block.feedbackPerOption[picked]} testId="check-feedback" question={{ text: block.question, options: block.options }} />
      )}

      {block.hint && !correct && (
        <div>
          <Button
            variant="ghost"
            size="sm"
            className="lesson-ghost-btn min-h-11 gap-1"
            onClick={() => setHintOpen((h) => !h)}
          >
            <HelpCircle className="w-4 h-4" />
            {hintOpen ? "Tipp elrejtése" : "Kérek egy tippet"}
          </Button>
          {hintOpen && <p className="lesson-muted text-sm mt-1">{block.hint}</p>}
        </div>
      )}
    </div>
  );
}

/**
 * Recap as an infographic: one card per idea. A bullet list reads as homework; a card
 * with its own mark reads as something the child now owns (LS-9).
 */
function RecapBlock({ block, band, label }: { block: Extract<Block, { kind: "recap" }>; band: AgeBand; label?: string }) {
  const theme = BAND_THEME[band];
  return (
    <div className="lesson-block" data-block="recap">
      <BlockHead icon={ListChecks} label={label ?? theme.labels.recap} kind="recap" />
      <div className="lesson-recap-cards">
        {block.bullets.map((b, i) => (
          <div key={i} className="lesson-recap-card" data-recap-item>
            <span className="lesson-recap-ico" aria-hidden>
              <Target className="w-4 h-4" />
            </span>
            <span><RichText text={b} /></span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function LessonBlock({
  block,
  band,
  onPick,
  picked,
  tryPersisted,
  onTryPersist,
  label,
}: {
  block: Block;
  band: AgeBand;
  onPick?: (pickedIndex: number) => void;
  picked?: number | null;
  tryPersisted?: TrySnapshot;
  onTryPersist?: (snap: TrySnapshot) => void;
  /** Spec 2026-11-08-borito-blokkcimkek: a tartalom szerinti fejléc (`blockLabel`); hiányában a régi, típus szerinti. */
  label?: string;
}) {
  switch (block.kind) {
    case "explain":
      return <ExplainBlock block={block} band={band} label={label} />;
    case "example":
      return <ExampleBlock block={block} band={band} />;
    case "check":
      return <CheckBlock block={block} band={band} onPick={onPick} picked={picked} label={label} />;
    case "recap":
      return <RecapBlock block={block} band={band} label={label} />;
    case "animate": {
      const Anim = ANIMATE_REGISTRY[block.animKind];
      // S2a (review B1): hibás paraméterű forrás-ábrából a rajzoló semmit nem rajzol — fejléc üres törzzsel nem jelenhet meg, a blokk kimarad.
      if (sourceVisualProblems(block)) return null;
      // S2a (review J3): a szabálydoboz tónusfelirata a doboz SAJÁT fejléce — külön blokkfejléc nélkül (nem hangzik el és nem látszik kétszer).
      // Review #594 (D1H): a kivágott forráskép a fejlécét maga rajzolja — betölthetetlen képnél a teljes blokk eltűnik.
      if (block.animKind === "sourceImage") return <SourceImageAnim params={block.params} caption={block.caption} head={<BlockHead icon={ImageIcon} label={label ?? "Kép a forrásból"} kind="animate" />} />;
      if (block.animKind === "ruleBox") return <div className="space-y-2" data-block="animate"><Anim params={block.params} caption={block.caption} label={label} /></div>;
      // Review #279: a mozgókép és a próba blokk is blokkfejlécet kap (a sáv jelzőjével), mint a többi négy típus.
      return <div className="space-y-2" data-block="animate"><BlockHead icon={PlayCircle} label={label ?? "Mozgókép"} kind="animate" /><Anim params={block.params} caption={block.caption} /></div>;
    }
    case "try": {
      const Try = TRY_REGISTRY[block.tryKind];
      return <div className="space-y-2" data-block="try"><BlockHead icon={Hand} label={label ?? "Próbáld ki"} kind="try" /><Try spec={block.spec} persisted={tryPersisted} onPersist={onTryPersist} /></div>;
    }
  }
}

/**
 * One section, plus its Próba.
 *
 * The picked answers are collected here rather than in each block, because the Próba is
 * a section-level thing: the server is asked once, about the whole section, and answers
 * with the score and whatever play time it is worth (LS-3b).
 */
function LessonSection({
  section,
  sectionIdx,
  band,
  classroom,
  isLastSection,
  lessonId,
  conceptLabel,
  onProbaSuccess,
  sectionRef,
  initialAnswers,
  tryBlocks,
  onAnswersChange,
  onTryPersist,
}: {
  section: Section;
  sectionIdx: number;
  band: AgeBand;
  /** Review #405: a tartalom szerinti fejléchez (a „Mese” csak 1–4. évfolyamon). */
  classroom: number;
  /** Spec 2026-11-08-tartalmi-fejlecek-2: az utolsó fejezet utolsó összefoglalója „A lecke tanulsága”. */
  isLastSection: boolean;
  lessonId: string | null;
  conceptLabel: (id: string) => string;
  onProbaSuccess: () => void;
  sectionRef: (el: HTMLElement | null) => void;
  initialAnswers: Record<number, number>;
  tryBlocks: Record<string, TrySnapshot>;
  onAnswersChange: (answers: Record<number, number>) => void;
  onTryPersist: (blockIdx: number, snap: TrySnapshot) => void;
}) {
  const theme = BAND_THEME[band];
  // S5b (docs/specs/2026-11-20-tgm-valtozatossag-abrak.md 11. szakasz): a jelölt lecke nyitóblokkjának fejléce a kiosztott formából.
  const openingForm = useContext(FeedbackVarietyContext)?.marker.openingForm;
  const [answers, setAnswers] = useState<Record<number, number>>(initialAnswers);

  const pick = useCallback(
    (bi: number, pickedIndex: number) => {
      setAnswers((prev) => {
        const next = { ...prev, [bi]: pickedIndex };
        onAnswersChange(next);
        return next;
      });
    },
    [onAnswersChange],
  );

  return (
    <section
      ref={sectionRef}
      className="space-y-4"
      id={`section-${sectionIdx + 1}`}
      data-testid={`lesson-section-${sectionIdx}`}
    >
      <SectionDivider index={sectionIdx} />
      <h2 className={cn("lesson-heading flex items-center gap-3", theme.heading)}>
        <span className="lesson-section-no" aria-hidden>
          {sectionIdx + 1}
        </span>
        {section.emoji && (
          <span className="lesson-section-emoji" aria-hidden>
            {section.emoji}
          </span>
        )}
        <span className="lesson-chapter-title">{displayHeading(section.heading)}</span>
        {/* Spec 2026-11-10-fejezet-kisfilmek: a fejezet rajzfilmes kisfilmje — csak ha van kész. */}
        <ClipChapterButton sectionIndex={sectionIdx} />
        <SectionMascot firstKind={section.blocks[0]?.kind} />
      </h2>
      <ClipChapterBanner sectionIndex={sectionIdx} />
      {section.blocks.map((block, bi) => (
        <LessonBlock
          key={bi}
          block={block}
          band={band}
          picked={answers[bi] ?? null}
          onPick={(pickedIndex) => pick(bi, pickedIndex)}
          tryPersisted={tryBlocks[String(bi)]}
          onTryPersist={(snap) => onTryPersist(bi, snap)}
          label={blockLabel(section.blocks, bi, sectionIdx, band, classroom, isLastSection, openingForm)}
        />
      ))}

      {/* Without a lesson id (the render probe, a preview) there is nothing to submit to. */}
      {lessonId && (
        <SectionProba
          lessonId={lessonId}
          sectionIdx={sectionIdx}
          section={section}
          answers={answers}
          conceptLabel={conceptLabel}
          onSuccess={onProbaSuccess}
        />
      )}
    </section>
  );
}

/**
 * Section progress. Shown only for 2+ sections: one step is not a journey.
 * `current` tracks the section the learner is looking at (IntersectionObserver)
 * or has just cleared via Próba.
 */
function LessonProgress({ sections, band, current }: { sections: Section[]; band: AgeBand; current: number }) {
  if (sections.length < 2) return null;
  return (
    <div className="lesson-progress" data-testid="lesson-progress" aria-label={BAND_THEME[band].labels.progress}>
      <span>
        {Math.min(current + 1, sections.length)} / {sections.length} szakasz
      </span>
      <div className="lesson-progress-steps">
        {sections.map((s, i) => (
          <a
            key={i}
            href={`#section-${i + 1}`}
            className="lesson-progress-step"
            data-progress-step
            data-state={i < current ? "done" : i === current ? "now" : "todo"}
            title={displayHeading(s.heading)}
            aria-label={displayHeading(s.heading)}
            data-emoji={s.emoji}
          />
        ))}
      </div>
    </div>
  );
}

function conceptLabel(lesson: Lesson, conceptId: string): string {
  for (const section of lesson.sections) {
    for (const block of section.blocks) {
      if (block.kind === "explain" && block.coversConceptIds.includes(conceptId)) {
        const sentence = block.text.split(/[.!?]/)[0]?.trim();
        if (sentence && sentence.length >= 3) {
          return sentence.length > 72 ? `${sentence.slice(0, 69)}…` : sentence;
        }
      }
    }
  }
  const misconception = lesson.misconceptions.find((m) => m.conceptId === conceptId);
  if (misconception?.text) {
    const t = misconception.text.trim();
    return t.length > 72 ? `${t.slice(0, 69)}…` : t;
  }
  return conceptId;
}

export function LessonRuntime({
  lesson: lessonInput,
  lessonId,
  persistId,
  arbiterSource,
  clipsPreset,
  categoryClassroom,
}: {
  lesson: Lesson;
  lessonId?: string;
  /** A tananyag kategóriája (`html_files.classroom`): 0-nál a fejléc „Programozás” (docs/specs/2026-11-16-tananyag-programozas-felirat.md). */
  categoryClassroom?: number | null;
  /** Spec 2026-11-10-fejezet-kisfilmek: a próbaoldal beépített kisfilmjei (a valódi lejátszó a szervertől kéri). */
  clipsPreset?: LessonClipsResponse;
  /** Tételgyár T7.2: a publikált lecke döntőbírójának forrása (csak a valódi lejátszóban; előnézetben nincs). */
  arbiterSource?: ArbiterSource;
  /** B7 storage key when there is no publish id (probe / offline preview). */
  persistId?: string;
}) {
  // Websuli Design (§2.4) + review #266: KÖZÖS megjelenítési határ — minden útvonal (publikált lecke, anyagjavító előnézete, próba) a
  // megjelenített szövegeket NFC-ben kapja; az azonosítók és a gépi hivatkozások változatlanok.
  const lesson = useMemo(() => nfcDeep(lessonInput), [lessonInput]);
  const band = ageBandForClassroom(lesson.classroom);
  const theme = BAND_THEME[band];
  const designTheme = designThemeForClassroom(lesson.classroom);
  const clipHeadings = useMemo(() => lesson.sections.map((s) => s.heading), [lesson.sections]);
  // Változatos képválasztás: a lecke azonosítója szerint rotál (ugyanaz a lecke mindig ugyanazt kapja).
  // Spec 2026-11-20-tgm-valtozatossag-abrak (S5a): csak a változatossági jelölővel mentett leckén ad kódszótári visszajelzés-nyitást.
  // S5a vak kör 1 (L3): a jelölt lecke előre felcsatolt, udvarias élő régiója — ide kerül a friss visszajelzés szövege.
  const [feedbackAnnouncement, setFeedbackAnnouncement] = useState("");
  // S5a vak kör 2 (L4): csak FRISS válasz jelentődik be — a bejelentést a tanuló gombnyomása élesíti (rövid ablakra); a mentett válasz
  // felcsatoláskori helyreállítása (újratöltés, rejtett fül) néma marad.
  const announceArmedAt = useRef(0);
  const announceFeedback = useCallback((text: string) => { if (Date.now() - announceArmedAt.current < 2000) { announceArmedAt.current = 0; setFeedbackAnnouncement(text); } }, []);
  const armAnnouncement = useCallback((event: { target: EventTarget | null }) => { if (event.target instanceof Element && event.target.closest("button")) announceArmedAt.current = Date.now(); }, []);
  const feedbackVariety = useMemo(() => lesson.variety ? { marker: lesson.variety, band, mapId: lesson.mapId, announce: announceFeedback } : null, [lesson.variety, band, lesson.mapId, announceFeedback]);
  const art = useMemo(() => lessonArtFor({ ...lesson, seed: lessonId ?? persistId ?? lesson.title }, designTheme), [lesson, designTheme, lessonId, persistId]);
  // Ikonkészlet: a mentéskor az adatbázisból rendelt ikon elsőbbséget kap; régi leckénél a katalógus-választás marad.
  // Ha a lecke évfolyama a mentés óta megváltozott (javítás), a más sávú ikon nem jelenik meg.
  // Lecke megnyitása (2026-10-17): tárolt arculatnál az ikon is onnan jön (a sávszűrést a resolveStoredArt végezte).
  const dbIcon = art.fromDb ? art.subjectIcon?.id : lesson.art?.subjectIcon?.endsWith(`-${designTheme}`) ? lesson.art.subjectIcon : undefined;
  // Review #274: ha a végpont nem adja a képet (404/500/hálózat), egyszer a katalógusképre vált, nem marad törött ikon.
  const [failedDbIcon, setFailedDbIcon] = useState<string | null>(null);
  const subjectIconSrc = dbIcon && failedDbIcon !== dbIcon ? `/api/design-assets/${dbIcon}` : art.subjectIcon?.src;
  // Websuli Design: a lecke fontja az évfolyamból (1–5. Atkinson Hyperlegible Next, 0. és 6–12. Lexend), téma szerinti kivétel nélkül.
  const fonts = lessonFontPair(lesson.classroom, lesson.subject);
  const typography = {
    "--lesson-font-body": `"${fonts.body}", ${LESSON_FONT_FALLBACK}`,
    "--lesson-font-heading": `"${fonts.heading}", ${LESSON_FONT_FALLBACK}`,
  } as CSSProperties;
  // B7: persist under htmlFileId when present; probe uses persistId for reload round-trips.
  const progress = useLessonProgress(persistId ?? lessonId);
  const current = progress.snapshot.current;
  const setCurrent = progress.setCurrent;
  const sectionEls = useRef<(HTMLElement | null)[]>([]);
  const experienceKey = `${persistId ?? lessonId ?? lesson.mapId}:${experienceFingerprint(lesson.experience ?? {})}`;

  useEffect(() => {
    if (lesson.experience) return;
    const nodes = sectionEls.current.filter((n): n is HTMLElement => n !== null);
    if (nodes.length < 2) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (!visible) return;
        const idx = nodes.indexOf(visible.target as HTMLElement);
        if (idx >= 0) setCurrent(idx);
      },
      { rootMargin: "-45% 0px -45% 0px", threshold: [0, 0.25, 0.5, 1] },
    );
    for (const node of nodes) observer.observe(node);
    return () => observer.disconnect();
  }, [lesson.sections.length, lesson.experience, setCurrent]);
  // Spec 2026-11-02-valasz-keveres: one balanced layout for all check blocks of the lesson.
  const choiceLayout = useMemo(
    () => balancedLayouts(lesson.sections.flatMap((s) => s.blocks.flatMap((b) => (b.kind === "check" ? [b] : [])))),
    [lesson.sections],
  );

  return (
    // #197 + LS-9: the lesson brings its OWN surface AND ink via [data-band] tokens
    // (lesson-theme.css). Measured live before #197: inheriting the app foreground gave
    // 67/115 text elements a 1.00–1.05 contrast in both app modes. The band root pairs
    // every background with its ink, so the app theme cannot break it.
    // Websuli Design: a színvilágot kizárólag az évfolyamsáv adja (`data-ws-theme`); a régi élménytéma, vizuális világ és díszítőeffekt
    // nem jelenik meg (tulajdonosi döntés 2026-10-16) — a `data-experience` állandó, így a régi téma- és világszabályok nem illeszkednek.
    <DesignBandContext.Provider value={designTheme}>
    <ChoiceLayoutContext.Provider value={choiceLayout}>
    <FeedbackVarietyContext.Provider value={feedbackVariety}>
    <div className="min-h-full" data-band={band} data-learning-age={learningAgeGroup(lesson.classroom)} data-experience="websuli" data-ws-theme={designTheme} style={typography} onClickCapture={feedbackVariety ? armAnnouncement : undefined}>
      {feedbackVariety &&<div className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-testid="verdict-announcer">{feedbackAnnouncement}</div>}
      <ClipProvider lessonId={lessonId} headings={clipHeadings} sections={lesson.sections} preset={clipsPreset}>
      <article className="mx-auto py-6 space-y-6" data-testid="lesson-runtime">
        {/* Websuli lecke-hős (docs/specs/2026-10-17-websuli-lecke-hos.md): a koncepciókép sávfejléce — jelvény, évfolyam, téma, mottó. */}
        <div className="ws-bandhead" data-testid="ws-bandhead">
          <span className="ws-badge" aria-hidden>{(() => { const Icon = BAND_ICON[designTheme]; return <Icon className="w-7 h-7" />; })()}</span>
          <div className="min-w-0">
            {/* Tulajdonosi kérés 2026-10-18 (docs/specs/2026-10-18-pontos-evfolyam.md): a pontos évfolyam, nem a sáv tartománya. */}
            <p className="ws-grade">{lessonHeaderGradeLabel(lesson.classroom, categoryClassroom)}</p>
            <p className="ws-band-name">{DESIGN_THEMES[designTheme].name}</p>
            <p className="ws-motto">{DESIGN_THEMES[designTheme].motto}</p>
          </div>
          <p className="ws-brand"><strong>✦ Websuli</strong><span>{DESIGN_TOPBAR_TAGLINE}</span></p>
        </div>
        <header className="lesson-hero" data-cover="art">
          <div className="lesson-emblem" aria-hidden>
            <Leaf className="w-7 h-7" />
          </div>
          <div className="min-w-0">
            {lesson.experience && <p className="fusion-eyebrow">Felfedezésből tudás</p>}
            <h1 className={cn("lesson-heading leading-tight break-words", theme.heading)}>{lesson.title}</h1>
            <div className="flex flex-wrap gap-2 mt-1.5">
              <span className="lesson-chip">{subjectIconSrc && <img className="ws-subject-ico" src={subjectIconSrc} alt="" aria-hidden="true" decoding="async" onError={() => { if (dbIcon) setFailedDbIcon(dbIcon); }} />}{lesson.subject}</span>
              <span className="lesson-chip">{lessonHeaderGradeLabel(lesson.classroom, categoryClassroom)}</span>
            </div>
            <ClipHeroButton />
          </div>
          {/* Review #273: mindig renderel — kép híján a LessonArt a rajzos tartalékot (LessonCoverArt) adja. */}
          <LessonArt art={art} theme={designTheme} subject={lesson.subject} />
        </header>

        {lesson.experience ? <LessonExperienceView key={experienceKey} experience={lesson.experience} lessonId={lessonId} arbiterSource={arbiterSource} headings={lesson.sections.map(s => s.heading)} storageKey={`websuli:fusion:${experienceKey}`} reviewKey={persistId ?? lessonId ?? lesson.mapId}>
          {activeSection => <FullTeachingContext.Provider value={true}>
          {lesson.sections.map((section, si) => <div key={si} hidden={activeSection !== null && activeSection !== si}><LessonSection section={section} sectionIdx={si} band={band} classroom={lesson.classroom} isLastSection={si === lesson.sections.length - 1} lessonId={lessonId ?? null} conceptLabel={id => conceptLabel(lesson, id)} initialAnswers={progress.snapshot.sections[String(si)]?.answers ?? {}} tryBlocks={progress.snapshot.sections[String(si)]?.tryBlocks ?? {}} onAnswersChange={answers => progress.setSectionAnswers(si, answers)} onTryPersist={(bi, snap) => progress.setTrySnapshot(si, bi, snap)} onProbaSuccess={() => setCurrent(c => Math.max(c, Math.min(si + 1, lesson.sections.length - 1)))} sectionRef={el => { sectionEls.current[si] = el; }} /></div>)}
        </FullTeachingContext.Provider>}</LessonExperienceView> : <>
        <LessonProgress sections={lesson.sections} band={band} current={current} />

        {lesson.sections.map((section, si) => {
          const stored = progress.snapshot.sections[String(si)];
          const initialAnswers: Record<number, number> = {};
          if (stored?.answers) {
            for (const [k, v] of Object.entries(stored.answers)) {
              if (typeof v === "number") initialAnswers[Number(k)] = v;
            }
          }
          return (
            <LessonSection
              key={si}
              section={section}
              sectionIdx={si}
              band={band}
              classroom={lesson.classroom}
              isLastSection={si === lesson.sections.length - 1}
              lessonId={lessonId ?? null}
              conceptLabel={(id) => conceptLabel(lesson, id)}
              initialAnswers={initialAnswers}
              tryBlocks={stored?.tryBlocks ?? {}}
              onAnswersChange={(answers) => progress.setSectionAnswers(si, answers)}
              onTryPersist={(bi, snap) => progress.setTrySnapshot(si, bi, snap)}
              onProbaSuccess={() => setCurrent((c) => Math.max(c, Math.min(si + 1, lesson.sections.length - 1)))}
              sectionRef={(el) => {
                sectionEls.current[si] = el;
              }}
            />
          );
        })}
        </>}
      </article>
      </ClipProvider>
    </div>
    </FeedbackVarietyContext.Provider>
    </ChoiceLayoutContext.Provider>
    </DesignBandContext.Provider>
  );
}

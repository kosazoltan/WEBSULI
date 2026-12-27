import { publicationBankProblems } from "../../shared/lesson-experience";
import { verifyLessonSkillBank } from "../../shared/lesson-skill-checks";
import { and, eq, ne, inArray } from "drizzle-orm";
import { lessonSchema, modelLessonSchema, type Lesson } from "../../shared/lesson-schema";
import { newTryProblems } from "../../shared/try-scoring";
import { lessonRepairSchema, markRepairCandidate, modelLessonRepairSchema, repairArtefactSchema, type LessonRepair } from "../../shared/lesson-repair";
import { sourceVisualsEnabled } from "./source-visuals-flag";
import { adoptStoredOpeningForm, runWithLessonVariety } from "./lesson-variety-flag";
import { carryVarietyMarker, storedVarietyMarker } from "../../shared/lesson-feedback-openers";
import { drawableCandidate, withDropReason } from "./undrawable-visuals";
import { checkLessonArc } from "../../shared/lesson-arc";
import { experienceProblems } from "../../shared/lesson-experience-validation";
import { gameQuizItems, htmlFiles, improvedHtmlFiles, kmConcepts, knowledgeMaps, lessons, materialImprovementBackups, studioJobs } from "../../shared/schema";
import type { MapConcept } from "./coverage";
import { checkCoverageGate, withVisualCoverage } from "./coverage";
import { visualsOfSourceFiles } from "../../shared/source-visuals";
import { buildAuthorPrompt, buildLektorPrompt, lektorReportSchema } from "./step-io";
import { classifyNotes } from "./lektor";
import { removeLektorBlockers } from "./choice-gate";
import { bankItemRef } from "@shared/bank-item-ref";
import { lektorSkillCodes } from "../workflows/learning";
import { buildLessonExperience, teachingTextOf, type ExperienceBuildDeps, type ExperienceCheckpoint } from "./experience-builder";
import type { AnswerKeyContext } from "./answer-key-writer";
import type { ResponseFormatJsonSchema } from "../ai/AIProvider";
import { conceptIdResolver, exportQuizItemsForPublish } from "./quiz-export";
import { workflowPhase, workflowMode, workflowFence, workflowValidationFailure, workflowFinding } from "../workflows/engine";
import { normalizeOwnerInstruction } from "../../shared/owner-instruction";
import { designFromInstruction, visualWorld, type VisualWorldId } from "../../shared/lesson-visuals";
import { buildStaleJudgePrompt, parseStaleVerdicts, repairChecklistTail, sourceWordSet, staleFormCandidates, staleFormProblems, withRepairSkill, type StaleWarning } from "./repair-skill";
import { logger } from "../lib/logger";
import { repairHash } from "../lib/canonical-hash";
import { descriptionAfterLessonChange } from "../../shared/lesson-teaser";
import { withLessonArt } from "../design-assets";
import { seedFrom } from "../../shared/seeded";
import { requireRoleForStep, type PromptRole } from "../../shared/instruction-bundles/roles";
import { withRoleSkill } from "./role-skills";
import { applySourceCorrections, arithmeticSourceCorrections, correctionReasonCode, explicitClassroomOf, mergeCorrections, proposeSourceCorrections, type SourceCorrection } from "./source-corrections";

export { repairHash };
const quizHash = (rows: Array<typeof gameQuizItems.$inferSelect>) => repairHash(rows.map(row => ({ ...row, createdAt: undefined })).sort((a, b) => a.id.localeCompare(b.id)));
export const materialHash = (row: Pick<typeof htmlFiles.$inferSelect, "title" | "content" | "description" | "classroom" | "contentType">) => repairHash({ title: row.title, content: row.content, description: row.description, classroom: row.classroom, contentType: row.contentType });
type RepairSource = { subject: string; classroom: number; concepts: MapConcept[] };
/**
 * S5b vak kör 1 (L2): a javítás szerzői promptja csak akkor kér kiosztott nyitásformát, ha a TÁROLT lecke jelölője már formát hordoz
 * (v2). A régi (v1) jelölőjű vagy jelöletlen leckénél a javítás nem vezet be új formát — a jelölő és a nyitóblokk fejléce így egyezik.
 */
export function repairVarietyOption(original: { mapId: string; variety?: unknown }): { seed: number } | undefined {
  return storedVarietyMarker(original)?.openingForm ? { seed: seedFrom(original.mapId) } : undefined;
}
/** `classroom`: the grade the teacher explicitly asked for (spec 2026-09-23); otherwise the original's. */
export function assertRepairTeaching(original: Lesson, candidate: Lesson, source: RepairSource, classroom = original.classroom) {
  for (const field of ["mapId", "subject", "sourceOnly"] as const) {
    if (candidate[field] !== original[field]) throw new Error(`A javítás nem változtathatja meg: ${field}.`);
  }
  if (candidate.classroom !== classroom) throw new Error("A javítás nem változtathatja meg: classroom.");
  const coverage = checkCoverageGate(candidate, source.concepts);
  const arc = checkLessonArc(candidate);
  const blocks = candidate.sections.flatMap(s => s.blocks);
  const groundingDetails = coverage.ungrounded.map(u => ({ blockIndex: u.blockIndex, concept: u.term, block: blocks[u.blockIndex] }));
  const problems = [...coverage.reasons, ...arc.findings.map(f => f.message), ...(groundingDetails.length ? [`Minden javítandó címkézés, teljes látható blokkal: ${JSON.stringify(groundingDetails)}`] : [])];
  if (problems.length) throw new Error(`A javított lecke nem teljes: ${problems.join("; ")}`);
  return coverage.coverage;
}
export function assertRepairCandidate(original: Lesson, candidate: Lesson, source: RepairSource, classroom = original.classroom) {
  const coverage = assertRepairTeaching(original, candidate, source, classroom);
  const problems = [...experienceProblems(candidate, candidate.experience), ...verifyLessonSkillBank(candidate.experience, candidate.subject, candidate.sections).problems, ...(candidate.experience ? publicationBankProblems(candidate.experience) : [])];
  if (problems.length) throw new Error(`A javított lecke nem teljes: ${problems.join("; ")}`);
  return coverage;
}
export function assertRepairFresh(repair: LessonRepair, current: { id: string; version: number; json: unknown }, source: RepairSource, currentMaterialHash: string) {
  if (current.id !== repair.lessonId || current.version !== repair.baseVersion || repairHash(current.json) !== repair.baselineHash || repairHash(source) !== repair.sourceHash || currentMaterialHash !== repair.baselineMaterialHash) {
    throw new Error("A lecke vagy a forrás az előnézet óta megváltozott. Készíts új javítást; a jelenlegi tartalom érintetlen.");
  }
}

/** Review #379: a `since` (a lecke utolsó írása) után módosult fogalmak — a régi bank még a korábbi definícióból készült. */
export function conceptsChangedSince(rows: ReadonlyArray<{ localId: string; updatedAt: Date }>, since: Date): string[] {
  return rows.filter(c => c.updatedAt.getTime() > since.getTime()).map(c => c.localId);
}

async function loadSource(mapId: string) {
  const { db } = await import("../db");
  const [map] = await db.select({ subject: knowledgeMaps.subject, classroom: knowledgeMaps.classroom, sourceFiles: knowledgeMaps.sourceFiles }).from(knowledgeMaps).where(eq(knowledgeMaps.id, mapId));
  if (!map) throw new Error("A lecke kurált forrása nem található.");
  const concepts = await db.select().from(kmConcepts).where(and(eq(kmConcepts.mapId, mapId), ne(kmConcepts.reviewState, "rejected")));
  return { ...map, sourceFiles: map.sourceFiles as unknown[] | null, concepts: concepts.map(c => ({ id: c.id, localId: c.localId, term: c.term, definition: c.definition, quote: c.quote, examWeight: c.examWeight as MapConcept["examWeight"] })).sort((a, b) => a.localId.localeCompare(b.localId)) };
}

/** A forrás abban az alakban, amelynek lenyomatát az alkalmazás ellenőrzi (feltöltött fájlok nélkül). */
export async function loadRepairSource(mapId: string): Promise<RepairSource> {
  const { sourceFiles: _files, ...source } = await loadSource(mapId);
  return source;
}

/** Read-only original/source; paid generation writes only the separate candidate. */
export async function generateStructuredImprovement(fileId: string, instruction?: string, opts: { bankOnly?: boolean } = {}): Promise<LessonRepair> {
  await workflowPhase("source");
  const { db } = await import("../db");
  const [row] = await db.select().from(lessons).where(eq(lessons.htmlFileId, fileId));
  if (!row) throw new Error("A strukturált lecke nem található; HTML-helyőrzőből nem gyártunk tananyagot.");
  const original = lessonSchema.parse(row.json);
  const [material] = await db.select().from(htmlFiles).where(eq(htmlFiles.id, fileId));
  if (!material) throw new Error("Az eredeti tananyag metaadatai nem találhatók.");
  const source = await loadSource(row.mapId);
  // docs/specs/2026-10-16-egy-futas.md (S4a/S4b): minden szerep EGY beszélgetésben (Opus 5.5 medium, tartalék GPT-6.1 Sol).
  const conversationCall = await singleRunRepairCall();
  const call: RepairCall = (step, system, user, role = requireRoleForStep(step)) => conversationCall(step, system, user, role);
  // TG-P7b: a csak-bank javításnak nincs tanári utasítása (a tanítás érintetlen).
  const ownerInstruction = opts.bankOnly ? undefined : normalizeOwnerInstruction(instruction);
  const { sourceFiles, ...hashedSource } = source;
  const transcript = Array.isArray(sourceFiles) && sourceFiles.some((f) => (f as { kind?: string } | null)?.kind === "image");
  // Spec 2026-11-03-javitas-bank-megorzes: ugyanazok a bank-minőségkapuk, mint a gyártásban (friss, kulcsmentes beszélgetésben).
  const { bankQualityGates } = await import("./single-run/engine");
  const { createLessonConversation } = await import("./single-run/conversation");
  const gates: RepairBankGates = (ctx, lesson) => bankQualityGates((system, opts) => createLessonConversation(system, opts ?? {}), ctx,
    (sectionIndex) => teachingTextOf(lesson.sections[sectionIndex]), (message) => logger.info(`[STUDIO] Javítás: ${message}`));
  // Review #379: a lecke utolsó írása óta módosult térképfogalmak egysége nem vehető át (minden fogalomíró út frissíti az updatedAt-et).
  const staleConceptIds = conceptsChangedSince(await db.select({ localId: kmConcepts.localId, updatedAt: kmConcepts.updatedAt }).from(kmConcepts).where(eq(kmConcepts.mapId, row.mapId)), row.updatedAt);
  const built = opts.bankOnly ? await buildPracticeBankRepair(original, hashedSource, call, { gates, staleConceptIds })
    : await buildStructuredImprovement(original, hashedSource, call, ownerInstruction, undefined, { transcript, gates, staleConceptIds });
  const { candidate, review, owner, lektorRemoved } = built;
  const staleWarnings: StaleWarning[] | undefined = "staleWarnings" in built ? (built.staleWarnings as StaleWarning[] | undefined) : undefined;
  // Vercel-review #530: a séma (KI ágon) eldobja a jelölőt — a lezárás a tárolt lecke jelölőjét írja vissza a jelöltre (előnézet = alkalmazott).
  const artefactInput = () => ({
    kind: "lesson-repair-fusion-1", lessonId: row.id, baseVersion: row.version, baselineHash: repairHash(row.json), baselineMaterialHash: materialHash(material), sourceHash: repairHash(hashedSource), previousLesson: original, candidate, reviewNotes: review.notes,
    ...(ownerInstruction ? { ownerInstruction } : {}), ...(owner.corrections.length ? { sourceCorrections: owner.corrections } : {}), ...(owner.classroom !== undefined ? { classroom: owner.classroom } : {}),
    // Review #164: az eldöntetlen régi-alak jelöltek a javítás-artefaktumban maradnak (admin-nézet), nem csak a naplóban.
    ...(staleWarnings?.length ? { staleWarnings } : {}),
    // Review #331: a lektor által blokkolt és kivett banktételek (a jegyzetek útvonalai a kivétel ELŐTTI indexekre vonatkoznak).
    ...(lektorRemoved?.length ? { lektorRemoved } : {}),
  });
  const parseArtefact = (): LessonRepair => {
  // Review #638: a csak-bank ág jelöltjének tanítása tárolt adat — a teljes olvasási séma zárja (`repairArtefactSchema`).
  if (opts.bankOnly) return repairArtefactSchema(true, sourceVisualsEnabled()).parse(artefactInput());
  return modelLessonRepairSchema(sourceVisualsEnabled()).parse({ ...artefactInput() });
  };
  return markRepairCandidate(parseArtefact());
}

/**
 * A javítás modellhívásai: a szerzői szerepek egyetlen beszélgetésbe kötve; J2: a bank csomagonként és a lektor hívásonként FRISS
 * beszélgetésben (ugyanaz a modellpár). A bankcsomag hibás kimenete a banképítő javító körébe megy (`RetryableBankCallError`), mint a gyártásban.
 */
export async function singleRunRepairCall(conversation?: import("./single-run/conversation").LessonConversation, fresh?: (system: string) => import("./single-run/conversation").LessonConversation) {
  const { createLessonConversation } = await import("./single-run/conversation");
  const { freshBankCall, freshSystemPrompt, singleRunSystemPrompt, withRoleRunbook, SINGLE_RUN_FIX_ROUNDS } = await import("./single-run/engine");
  const { parseModelJson } = await import("./run-step");
  const main = conversation ?? createLessonConversation(singleRunSystemPrompt());
  const newConversation = fresh ?? ((system: string, opts?: { effort?: import("./single-run/conversation").SingleRunEffort }) => createLessonConversation(system, opts ?? {}));
  const bank = freshBankCall(newConversation);
  return async (step: RepairStep, system: string, user: string, role: PromptRole): Promise<unknown> => {
    if (role === "bank") return bank(system, user);
    const conv = role === "lektor" ? newConversation(freshSystemPrompt("lektor")) : main;
    // Review #261: a csonkolt / nem JSON válasz javító fordulót kap ugyanabban a beszélgetésben (legfeljebb SINGLE_RUN_FIX_ROUNDS).
    let blocks = withRoleRunbook([{ type: "text", text: `JAVÍTÁS — ${role} (${step}).\n${system}\n\n${user}\nVálaszolj kizárólag a kért JSON-nal.` }], role);
    let problem = "";
    for (let round = 0; round <= SINGLE_RUN_FIX_ROUNDS; round++) {
      const reply = await conv.send(blocks);
      if (reply.truncated) problem = "A válasz elérte a kimeneti keretet és levágódott.";
      else {
        try { return parseModelJson(reply.text).json; }
        catch (error) { problem = `A válasz nem értelmezhető JSON: ${error instanceof Error ? error.message.slice(0, 200) : String(error)}`; }
      }
      blocks = [{ type: "text", text: `A PROGRAM ELLENŐRZÉSE (javítás — ${role}): ${problem}\nAdd vissza a TELJES kért JSON-t újra, rövidebben, ha kell.` }];
    }
    throw new Error(problem);
  };
}

/** Shared generation path: also executable against read-only source with local artifacts. */
type RepairStep = "author" | "lektor" | "pedagogue";
/** `extra.responseFormat` (U2/C8): a bankhívás szigorú sémája — a megvalósító csak a támogató (közvetlen OpenAI) úton adja tovább. */
type RepairCall = (step: RepairStep, system: string, user: string, role?: PromptRole, extra?: { responseFormat?: ResponseFormatJsonSchema }) => Promise<unknown>;
export type RepairOwner = { instruction?: string; corrections: SourceCorrection[]; classroom?: number; design?: { world?: VisualWorldId } };
/** Spec 2026-11-03-javitas-bank-megorzes: a banképítő vak minőségkapui a javító úton (éles: `bankQualityGates`; teszt: hiányzik). */
export type RepairBankGates = (ctx: AnswerKeyContext, lesson: Lesson) => Pick<ExperienceBuildDeps, "answerKeys" | "quizBlind">;
/**
 * `staleConceptIds` (review #379): a lecke utolsó írása óta módosult térképfogalmak — az egységük nem vehető át (a régi bank a régi
 * definícióból készült; a fejezetszöveg ettől még azonos lehet, pl. egy másik lecke javítása helyesbítette a közös fogalmat).
 */
export type RepairBankOptions = { gates?: RepairBankGates; staleConceptIds?: Iterable<string>; keepLegacy?: boolean };

/**
 * S5a vak kör 1 (L1 — kapcsoló-szivárgás): a javítás változatossági állapota a TÁROLT lecke jelölője (nem a környezet, nem a modell);
 * a javítás minden olvasója (szerzői prompt, bank) ezt látja, és a jelölt jelölője is innen jön (`carryVarietyMarker`).
 */
export function buildStructuredImprovement(original: Lesson, source: RepairSource, call: RepairCall, instruction?: string, progress?: { checkpoint?: ExperienceCheckpoint; save(checkpoint: ExperienceCheckpoint): Promise<void> }, opts: { transcript?: boolean } & RepairBankOptions = {}) {
  return runWithLessonVariety(storedVarietyMarker(original) !== undefined, () => buildStructuredImprovementScoped(original, source, call, instruction, progress, opts));
}

async function buildStructuredImprovementScoped(original: Lesson, source: RepairSource, call: RepairCall, instruction?: string, progress?: { checkpoint?: ExperienceCheckpoint; save(checkpoint: ExperienceCheckpoint): Promise<void> }, opts: { transcript?: boolean } & RepairBankOptions = {}) {
  await workflowPhase("author");
  // Spec 2026-09-23: the teacher's request may carry documented source corrections and an explicit grade.
  const proposal = instruction || opts.transcript
    ? await proposeSourceCorrections((system, user) => call("pedagogue", system, user, "corrector"), source.concepts, { instruction, transcript: !!opts.transcript })
    : { corrections: [] as SourceCorrection[] };
  const asked = explicitClassroomOf(instruction);
  // Spec 2026-10-03-forras-aritmetika-helyesbites: a hamis forrás-egyenlőség a javítási úton is determinisztikusan helyesbített.
  const owner: RepairOwner = { instruction, corrections: mergeCorrections(arithmeticSourceCorrections(source.concepts), proposal.corrections), ...(asked !== undefined && asked !== original.classroom ? { classroom: asked } : {}) };
  const corrected: RepairSource = { ...source, ...(owner.classroom !== undefined ? { classroom: owner.classroom } : {}), concepts: applySourceCorrections(source.concepts, owner.corrections) };
  const classroom = owner.classroom ?? original.classroom;
  // Spec 2026-09-24: a tanár kérése („rózsaszín, kislánynak, effektekkel”) választhat világot és különlegességeket.
  const design = designFromInstruction(instruction, `${original.title}:${original.mapId}`);
  const world = visualWorld(design?.world);
  owner.design = design;
  const outline = original.sections.map(s => ({ heading: s.heading, conceptIds: [...new Set(s.blocks.flatMap(b => "coversConceptIds" in b ? b.coversConceptIds : []))], plannedBlocks: s.blocks.map(b => b.kind), animationSuggestions: [] }));
  // Mérve 2026-09-24: a térképre KÖZBEN felvett vagy visszakapcsolt kötelező fogalmat (tanári kiegészítés) a szerző nem
  // címkézhette, mert csak a régi lecke azonosítói voltak engedélyezettek — a fedettségi kapu joggal buktatta.
  const taught = new Set(outline.flatMap(s => s.conceptIds));
  const added = corrected.concepts.filter(c => c.examWeight !== "extra" && !taught.has(c.localId));
  if (added.length && outline.length) outline[outline.length - 1].conceptIds.push(...added.map(c => c.localId));
  const addedLine = added.length ? ` Új fogalmak a térképen — tanítsd őket a témájuk szerinti fejezetben, a fogalom szavaival: ${added.map(c => `${c.localId} „${c.term}”`).join(", ")}.` : "";
  const prompt = buildAuthorPrompt(outline, corrected, [], undefined, owner.instruction || owner.corrections.length ? { instruction: owner.instruction, corrections: owner.corrections } : undefined, repairVarietyOption(original));
  const gradeLine = owner.classroom !== undefined
    ? `Az évfolyam a tanár kifejezett kérésére ${owner.classroom}. osztály: a classroom mező ${owner.classroom} legyen, a nyelvezet és a mélység ehhez igazodjon.`
    : "Az évfolyamot a program már a forrásból állapította meg, ne változtasd.";
  const designLine = world ? ` Vizuális világ: ${world.name} (${world.mood}). Minden fejezet kapjon egy "emoji" mezőt ebből a készletből, fejezetenként mást: ${world.emojis.join(" ")}; a kulcskifejezéseket **…**-kal emeld ki.` : "";
  const lengthLine = instruction ? "A forrás tanítását ne hagyd ki; a terjedelmet a tanár kérése szabja meg." : "Ne rövidítsd vázlattá!";
  const request = `${instruction ? `A TANÁR KÉRÉSE (ez a javítás célja, elsőbbséget élvez):\n${instruction}\n\n` : ""}A korábbi lecke forrással egyező tanítását, kidolgozott példáit és jó ábráit őrizd meg, a hiányokat és forráseltéréseket javítsd. A teljes forráspélda számait és levezetését tanítsd meg, ne csak kérdésben jelenjen meg! ${lengthLine} mapId=${original.mapId}. ${gradeLine}${designLine}${addedLine} Minden szakasz explain blokkal induljon. A Próba csak legalább 5 check blokk mellett kapcsolható be; máskülönben probaEnabled=false. A külön experience bankokat ne írd ki.\nKérés: ${instruction ?? "Négyoldalas fúziós módszer, teljes tanítás és változatos gyakorlás."}\nKorábbi lecke (adat):\n${JSON.stringify({ ...original, experience: undefined })}`;
  let candidate: Lesson | undefined;
  let previous: unknown;
  let correction = "";
  let staleWarnings: StaleWarning[] = [];
  const sourceWords = sourceWordSet(source.concepts, owner.corrections);
  for (let attempt = 0; attempt < 2; attempt++) {
    // Spec 2026-09-23: the repair skill at the start of the system prompt, its checklist at the end of the user message.
    let dropNotes: string[] = [];
    previous = await call("author", withRepairSkill(prompt), (correction ? `${request}\nEllenőrzési hibák: ${correction}\nElőző jelölt (adat): ${JSON.stringify(previous)}` : request) + repairChecklistTail(owner.corrections), "repair");
    try {
      // #515 review: a hibás paraméterű (kirajzolhatatlan) új fajtájú ábrablokk a jelölt elfogadása ELŐTT kimarad — a lejátszó
      // elrejtené, a javítás mégis „sikeres” lenne. A kiesés oka a későbbi ellenőrzések hibája elé kerül (a meglévő újrapróbán;
      // új kör ezen túl nem indul). KI állapotban nincs mit kivenni (a séma az új fajtát el sem fogadja).
      // A jelölő a `finishStructuredImprovement` belépőjén a tárolt leckéé lesz (`carryVarietyMarker`; a modellé eldobva) — ez a sor a
      // főág őre (source-visuals-flag J2) miatt bájtra marad.
      const drawn = drawableCandidate(modelLessonSchema(sourceVisualsEnabled()).parse(previous), (line) => logger.info(line), "Javítás");
      dropNotes = drawn.notes;
      const parsed = drawn.lesson;
      // Review #624/2: a leckejavító új / megváltoztatott try-blokkja is teljesítse a gyártás-határ követelményét (becslés-leírás).
      const tryNew = newTryProblems(original, parsed);
      if (tryNew.length) throw new Error(tryNew.join("; "));
      assertRepairTeaching(original, parsed, corrected, classroom);
      const stale = staleFormProblems(parsed, owner.corrections, sourceWords);
      if (stale.length) throw new Error(stale.join("; "));
      // Spec 2026-09-30 (U6, C16/H43): a nem igazolt régi alak szóelőfordulása csak JELÖLT — a javító-lektor dönt; csak az
      // „igen” (a régi állítást állítja) blokkol, a „bizonytalan” figyelmeztetés. Review #164 (§C-V/9): ha az ellenőrző
      // hívás elbukik, a BIZONYÍTOTT helyesbítés nyitva marad — a kísérlet hibás (újrapróba, utána a javítás elutasítva).
      const candidates = staleFormCandidates(parsed, owner.corrections, sourceWords);
      if (candidates.length) {
        const judge = buildStaleJudgePrompt(candidates);
        let raw: unknown;
        try {
          raw = await call("lektor", withRoleSkill("lektor", judge.system), judge.user, "lektor");
        } catch (error) {
          throw new Error(`A régi-alak ellenőrzése nem futott le, a helyesbítés nyitva marad: ${error instanceof Error ? error.message.slice(0, 200) : String(error)}`, { cause: error });
        }
        const verdicts = parseStaleVerdicts(raw, candidates);
        const asserted = verdicts.filter((v) => v.verdict === "igen");
        if (asserted.length) throw new Error(`A helyesbített régi állítás még a leckében maradt: ${asserted.map((v) => { const c = candidates.find((x) => x.id === v.id)!; return `${c.path}: „${c.sentence.slice(0, 120)}” (${v.reason})`; }).join("; ")}`);
        staleWarnings = verdicts.filter((v) => v.verdict === "bizonytalan").map((v) => { const c = candidates.find((x) => x.id === v.id)!; return { path: c.path, sentence: c.sentence, oldForm: c.oldForm, newForm: c.newForm, reason: v.reason }; });
        if (staleWarnings.length) logger.warn(`[STUDIO] Javítás: ${staleWarnings.length} régi-alak jelölt eldöntetlen (figyelmeztetés, nem blokkol).`);
      }
      candidate = parsed;
      break;
    } catch (error) {
      await workflowValidationFailure(error);
      correction = withDropReason(dropNotes, error instanceof Error ? error.message : "Érvénytelen tanítás.");
      if (attempt === 1) throw new Error(`A javított tanítás ellenőrzése sikertelen; bankgyártás nem indult: ${correction}`, { cause: error });
    }
  }
  if (!candidate) throw new Error("A javított tanítás hiányzik.");
  return { ...await finishStructuredImprovement(original, candidate, corrected, call, progress, owner, { gates: opts.gates, staleConceptIds: opts.staleConceptIds }), owner, ...(staleWarnings.length ? { staleWarnings } : {}) };
}

/**
 * TG-P7b: csak-bank gyakorlati javítás — a tanítás érintetlen (nincs szerzői / pedagógusi hívás), a bankok a TG-P7a szerint
 * épülnek újra: a hibátlan csomag átvéve, a csak meta-hibás csomagban célzott tételcsere; a lektor és a záró kapuk változatlanok.
 */
export async function buildPracticeBankRepair(original: Lesson, source: RepairSource, call: RepairCall, opts: RepairBankOptions = {}) {
  // A munkafolyamat fázissorrendje (source → author → banks …) marad; a szerzői fázis itt modellhívás nélküli (a tanítás az eredeti).
  await workflowPhase("author");
  const owner: RepairOwner = { corrections: [] };
  const run = (stale: Iterable<string> | undefined) =>
    finishStructuredImprovement(original, structuredClone(original), source, call, undefined, owner, { gates: opts.gates, staleConceptIds: stale, keepLegacy: true });
  try {
    return { ...await run(opts.staleConceptIds), owner };
  } catch (err) {
    // P7C-LEKTOR-REGI: a lektor egy megtartott régi tételt kifogásol, ami ki sem vehető (a bank fedése sérülne) — a tétel fogalmai
    // egyszer újragyártódnak (nem vehetők át), a második kör blokkolója már a régi megállás.
    if (!(err instanceof LektorBankBlockError)) throw err;
    return { ...await run([...(opts.staleConceptIds ?? []), ...err.conceptIds]), owner };
  }
}

/** P7C-LEKTOR-REGI: minden blokkoló létező banktételre mutat, de a kivétel a bank-szabályok miatt nem lehetséges. */
export class LektorBankBlockError extends Error {
  constructor(message: string, readonly conceptIds: string[]) { super(message); this.name = "LektorBankBlockError"; }
}

/** A separately inspected teaching checkpoint still passes every gate before new banks. */
export function finishStructuredImprovement(original: Lesson, candidate: Lesson, source: RepairSource, call: RepairCall, progress?: { checkpoint?: ExperienceCheckpoint; save(checkpoint: ExperienceCheckpoint): Promise<void> }, owner?: RepairOwner, bank: RepairBankOptions = {}) {
  return runWithLessonVariety(storedVarietyMarker(original) !== undefined, () => finishStructuredImprovementScoped(original, carryVarietyMarker(candidate, original), source, call, progress, owner, bank));
}

async function finishStructuredImprovementScoped(original: Lesson, candidate: Lesson, source: RepairSource, call: RepairCall, progress?: { checkpoint?: ExperienceCheckpoint; save(checkpoint: ExperienceCheckpoint): Promise<void> }, owner?: RepairOwner, bank: RepairBankOptions = {}) {
  // Review #534 (Copilot): a lektor a jelölt (a tárolt leckéből átvitt) jelölőjének formáját kapja konkrét elvárásként.
  adoptStoredOpeningForm(candidate);
  const classroom = owner?.classroom ?? original.classroom;
  assertRepairTeaching(original, candidate, source, classroom);
  await workflowPhase("banks");
  const design = owner?.design;
  // Spec 2026-11-03-javitas-bank-megorzes: a tanításában változatlan fejezet bankja megmarad (a helyesbített fogalom egységéé nem — review
  // #379: egységenként, a több csomagra bontott fejezet többi egysége megmarad); az újragyártott csomag a gyártás vak minőségkapuit kapja.
  const reuseExcludedConceptIds = new Set([...(owner?.corrections ?? []).map(c => c.localId), ...(bank.staleConceptIds ?? [])]);
  const gates = bank.gates;
  // Review #160: a szigorú séma (U2/C8) a javító út bankhívásán is átmegy; a hívó dönt, hogy az út támogatja-e.
  candidate.experience = await buildLessonExperience(candidate, source.concepts, { ...progress, previous: original.experience, previousSections: original.sections, reuseExcludedConceptIds, ...(bank.keepLegacy ? { keepLegacy: true } : {}), call: (system, user, _attempt, extra) => call("author", system, user, "bank", extra),
    ...gates?.({ classroom, concepts: source.concepts.map(c => ({ id: c.localId, term: c.term, definition: c.definition })) }, candidate),
    ...(design?.world ? { theme: design.world } : {}) });
  assertRepairCandidate(original, candidate, source, classroom);
  await workflowPhase("lektor");
  const lektorOwner = owner && (owner.instruction || owner.corrections.length) ? { instruction: owner.instruction, corrections: owner.corrections } : undefined;
  const review = lektorReportSchema.parse(await call("lektor", withRoleSkill("lektor", buildLektorPrompt(candidate, source, [], lektorOwner)), "Ellenőrizd a teljes tanítást és mindkét bank megoldásait. Csak a konkrét eltéréseket jelentsd JSON-ban."));
  const blockers = classifyNotes(review.notes).filter(n => n.blocking);
  let lektorRemoved: string[] = [];
  if (blockers.length) {
    for (const code of lektorSkillCodes(blockers)) await workflowFinding(code);
    // Spec 2026-10-20-elakadas-gyokerok-elemzes (R1): csak kivehető tételekre (banktétel, ellenőrző blokk, ábra) a jelölt a tételek
    // nélkül megy tovább; ténybeli / tanítási jegyzetnél a régi megállás (az eredeti érintetlen).
    const removal = removeLektorBlockers(candidate, blockers, review.solutions);
    if ("error" in removal) {
      // P7C-LEKTOR-REGI (L3): az üzenet a kivétel okát és a jegyzetek útvonalát is mutatja.
      const message = `A lektor javítást kér, az eredeti érintetlen (${removal.error}): ${blockers.map(n => `${n.blockPath ?? "—"} ${n.message}`).join("; ")}`;
      // Review #661: eltérő tanítási megoldásnál (solutions[].match === false) nincs újrakör — a tanítás a hibás, nem a bank.
      const teachingMismatch = (review.solutions ?? []).some((s: { match: boolean }) => !s.match);
      const conceptIds = teachingMismatch ? null : flaggedBankConcepts(candidate, blockers);
      throw conceptIds ? new LektorBankBlockError(message, conceptIds) : new Error(message);
    }
    candidate = removal.lesson;
    lektorRemoved = removal.removed;
  }
  await workflowPhase("gate");
  assertRepairCandidate(original, candidate, source, classroom);
  return { candidate, review, ...(lektorRemoved.length ? { lektorRemoved } : {}) };
}

/** Backup, lesson, public metadata and game banks commit or roll back together. */
export async function applyStructuredImprovement(improvementId: string, userId: string, notes?: string) {
  if (workflowMode() === "apply") await workflowPhase("gate");
  const { db } = await import("../db");
  return db.transaction(async tx => {
    const [improved] = await tx.select().from(improvedHtmlFiles).where(eq(improvedHtmlFiles.id, improvementId)).for("update");
    if (!improved || improved.contentType !== "lesson" || !["pending", "approved"].includes(improved.status)) throw new Error("Ez a lecke-javítás nem alkalmazható.");
    if (Date.now() - improved.createdAt.getTime() > 30 * 86400000) throw new Error("A javítás 30 napnál régebbi; készíts új előnézetet.");
    const repair = lessonRepairSchema.parse(JSON.parse(improved.content));
    const [original] = await tx.select().from(htmlFiles).where(eq(htmlFiles.id, improved.originalFileId)).for("update");
    const [current] = await tx.select().from(lessons).where(eq(lessons.id, repair.lessonId)).for("update");
    if (!original || original.contentType !== "lesson" || !current || current.htmlFileId !== original.id) throw new Error("A javítás és az eredeti lecke kapcsolata hibás.");
    const active = await tx.select({ id: studioJobs.id }).from(studioJobs).where(and(eq(studioJobs.lessonId, current.id), inArray(studioJobs.status, ["queued", "running", "processing"])));
    if (active.length) throw new Error("A lecke gyártása még fut; várd meg a befejezését.");
    // Share locks keep the reviewed source stable for the whole write transaction.
    const [map] = await tx.select({ subject: knowledgeMaps.subject, classroom: knowledgeMaps.classroom }).from(knowledgeMaps).where(eq(knowledgeMaps.id, current.mapId)).for("share");
    const concepts = await tx.select().from(kmConcepts).where(and(eq(kmConcepts.mapId, current.mapId), ne(kmConcepts.reviewState, "rejected"))).for("share");
    if (!map) throw new Error("A forrás nem található.");
    const source = { ...map, concepts: concepts.map(c => ({ id: c.id, localId: c.localId, term: c.term, definition: c.definition, quote: c.quote, examWeight: c.examWeight as MapConcept["examWeight"] })).sort((a, b) => a.localId.localeCompare(b.localId)) };
    assertRepairFresh(repair, current, source, materialHash(original));
    const corrections = repair.sourceCorrections ?? [];
    const reviewed = { ...source, ...(repair.classroom !== undefined ? { classroom: repair.classroom } : {}), concepts: applySourceCorrections(source.concepts, corrections) };
    const coverage = assertRepairCandidate(lessonSchema.parse(current.json), repair.candidate, reviewed, repair.classroom ?? lessonSchema.parse(current.json).classroom);
    // Review #274: az évfolyamot váltó javítás az új sáv arculatát kapja (ugyanaz a normalizálás, mint az upsertLesson-ben).
    // S5a vak kör 1 (L1): a jelölő a zárolt, tárolt leckéből jön — a javításcsomagban tárolt (modelltől eredő) jelölő nem írható ki.
    const candidate = await withLessonArt(carryVarietyMarker(repair.candidate, current.json), current.id, tx);
    if (workflowMode() === "apply") await workflowPhase("apply");
    await workflowFence(tx);
    const quiz = await tx.select().from(gameQuizItems).where(eq(gameQuizItems.lessonId, current.id));
    const backupData = { ...original, structuredLesson: current, quizItems: quiz, expectedCurrentHash: repairHash(candidate), expectedCurrentVersion: current.version + 1 };
    const [backup] = await tx.insert(materialImprovementBackups).values({ originalFileId: original.id, improvedFileId: improved.id, createdBy: userId, notes: notes ?? "Fúziós lecke alkalmazása előtti teljes mentés", backupData }).returning();
    // Spec 2026-09-23: documented curation reaches the map only with the reviewed candidate (quote untouched).
    for (const fix of corrections) {
      const row = concepts.find(c => c.localId === fix.localId);
      if (!row) throw new Error(`A helyesbítendő fogalom nem található: ${fix.localId}.`);
      await tx.update(kmConcepts).set({ ...(fix.term !== undefined ? { term: fix.term } : {}), ...(fix.definition !== undefined ? { definition: fix.definition } : {}), ...(row.reviewState === "kept" ? { reviewState: "edited" } : {}), verbatimReason: correctionReasonCode(fix), updatedAt: new Date() }).where(eq(kmConcepts.id, row.id));
    }
    if (repair.classroom !== undefined) await tx.update(knowledgeMaps).set({ classroom: repair.classroom, updatedAt: new Date() }).where(eq(knowledgeMaps.id, current.mapId));
    // Független review F16: a javított lecke tárolt fedettsége a vizuális tételeket is számolja (a térkép leltárából újramérve) —
    // a `coverage.visuals` kulcs a javításnál nem tűnik el. A leltár külön olvasva: a `source` (és a lenyomata) nem változik.
    // Funkciókapcsoló: KI állapotban nincs többlet lekérdezés, és a tárolt fedettség a kapcsoló előtti alakú (nincs `visuals` kulcs írva).
    const visualsOn = sourceVisualsEnabled();
    const [inventory] = visualsOn ? await tx.select({ sourceFiles: knowledgeMaps.sourceFiles }).from(knowledgeMaps).where(eq(knowledgeMaps.id, current.mapId)) : [];
    const storedCoverage = visualsOn ? withVisualCoverage(coverage, candidate, visualsOfSourceFiles(inventory?.sourceFiles)) : coverage;
    const [written] = await tx.update(lessons).set({ json: candidate, coverage: storedCoverage, version: current.version + 1, updatedAt: new Date() }).where(eq(lessons.id, current.id)).returning();
    if (repairHash(written.json) !== repairHash(candidate)) throw new Error("A lecke visszaolvasása eltérést mutat.");
    await tx.delete(gameQuizItems).where(eq(gameQuizItems.lessonId, current.id));
    const exports = exportQuizItemsForPublish(candidate, current.id, conceptIdResolver(source.concepts));
    const inserted = exports.length ? await tx.insert(gameQuizItems).values(exports.map(item => ({ ...item, sourceMaterialId: original.id }))).returning() : [];
    if (inserted.length !== exports.length) throw new Error("Hiányos kvízexport; a művelet visszaáll.");
    // Review #383 (spec 2026-11-03-egyseges-kartya-leiras): az automatikus leírás (helyőrző vagy az előző lecke bevezetője) a javított
    // lecke bevezetőjére frissül; a kézzel írt leírás érintetlen.
    const nextDescription = descriptionAfterLessonChange(original.description, current.json, repair.candidate);
    const description = nextDescription !== undefined ? { description: nextDescription } : {};
    const [updated] = await tx.update(htmlFiles).set({ title: repair.candidate.title, ...description, ...(repair.classroom !== undefined ? { classroom: repair.classroom } : {}) }).where(eq(htmlFiles.id, original.id)).returning();
    await tx.update(materialImprovementBackups).set({ backupData: { ...backupData, expectedQuizHash: quizHash(inserted), expectedMaterialHash: materialHash(updated) } }).where(eq(materialImprovementBackups.id, backup.id));
    await tx.update(improvedHtmlFiles).set({ status: "applied", appliedAt: new Date(), appliedBy: userId, improvementNotes: notes ?? improved.improvementNotes }).where(eq(improvedHtmlFiles.id, improved.id));
    await workflowFence(tx);
    return { success: true, originalFile: updated, backupId: backup.id };
  });
}

export async function restoreStructuredImprovement(backupId: string, userId: string) {
  const { db } = await import("../db");
  return db.transaction(async tx => {
    const [backup] = await tx.select().from(materialImprovementBackups).where(eq(materialImprovementBackups.id, backupId));
    if (!backup) throw new Error("A mentés nem található.");
    const saved = backup.backupData as typeof htmlFiles.$inferSelect & { structuredLesson: typeof lessons.$inferSelect; quizItems: Array<typeof gameQuizItems.$inferSelect>; expectedCurrentHash: string; expectedCurrentVersion: number; expectedQuizHash: string; expectedMaterialHash: string };
    if (!saved.structuredLesson || !Array.isArray(saved.quizItems)) throw new Error("Hiányos strukturált mentés.");
    lessonSchema.parse(saved.structuredLesson.json);
    const [original] = await tx.select().from(htmlFiles).where(eq(htmlFiles.id, backup.originalFileId)).for("update");
    const [current] = await tx.select().from(lessons).where(eq(lessons.id, saved.structuredLesson.id)).for("update");
    if (!original || !current || current.htmlFileId !== original.id) throw new Error("A visszaállítás célja nem található.");
    if (repairHash(current.json) !== saved.expectedCurrentHash || current.version !== saved.expectedCurrentVersion) throw new Error("A lecke a mentés óta újra megváltozott; későbbi szerkesztést nem írunk felül.");
    const active = await tx.select({ id: studioJobs.id }).from(studioJobs).where(and(eq(studioJobs.lessonId, current.id), inArray(studioJobs.status, ["queued", "running", "processing"])));
    if (active.length) throw new Error("A lecke gyártása még fut.");
    const currentQuiz = await tx.select().from(gameQuizItems).where(eq(gameQuizItems.lessonId, current.id));
    if (quizHash(currentQuiz) !== saved.expectedQuizHash || materialHash(original) !== saved.expectedMaterialHash) throw new Error("A kvízbank vagy az anyag metaadatai később megváltoztak; visszaállítás nem írhatja felül őket.");
    await tx.insert(materialImprovementBackups).values({ originalFileId: original.id, improvedFileId: backup.improvedFileId, createdBy: userId, notes: "Visszaállítás előtti mentés", backupData: { ...original, structuredLesson: current, quizItems: currentQuiz, expectedCurrentHash: repairHash(saved.structuredLesson.json), expectedCurrentVersion: current.version + 1, expectedQuizHash: quizHash(saved.quizItems), expectedMaterialHash: materialHash(saved) } });
    const [written] = await tx.update(lessons).set({ json: saved.structuredLesson.json, coverage: saved.structuredLesson.coverage, version: current.version + 1, updatedAt: new Date() }).where(eq(lessons.id, current.id)).returning();
    if (repairHash(written.json) !== repairHash(saved.structuredLesson.json)) throw new Error("Sikertelen visszaolvasás.");
    await tx.delete(gameQuizItems).where(eq(gameQuizItems.lessonId, current.id));
    if (saved.quizItems.length) await tx.insert(gameQuizItems).values(saved.quizItems.map(q => ({ ...q, createdAt: new Date(q.createdAt) })));
    const [restoredFile] = await tx.update(htmlFiles).set({ title: saved.title, content: saved.content, description: saved.description, classroom: saved.classroom, contentType: saved.contentType }).where(eq(htmlFiles.id, original.id)).returning();
    return { success: true, restoredFile };
  });
}

/** A blokkolók által megjelölt létező banktételek fogalmai; ha bármelyik jegyzet nem létező banktételre mutat, `null`. */
function flaggedBankConcepts(lesson: Lesson, blockers: ReadonlyArray<{ blockPath?: string | null }>): string[] | null {
  const ids = new Set<string>();
  for (const note of blockers) {
    const ref = bankItemRef(note.blockPath);
    const item = ref && lesson.experience ? lesson.experience[ref.bank][ref.index] : undefined;
    if (!item) return null;
    for (const id of item.coversConceptIds) ids.add(id);
  }
  return ids.size ? [...ids] : null;
}

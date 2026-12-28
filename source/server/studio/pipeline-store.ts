/**
 * A tananyaggyártás adattára (docs/specs/2026-10-16-egy-futas.md, S4b): a térkép betöltése, a job mentése, a lecke mentése és
 * közzététele. A régi lépésgépből (`step-runner.ts`) változatlan lekérdezésekkel áthelyezve; csak az egyfutásos motor által
 * használt műveletek maradtak. A `db` lustán töltődik: a modul importja nem nyithat adatbázis-kapcsolatot.
 */
import { createHash } from "node:crypto";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { catalogItems, gameQuizItems, htmlFiles, kmConcepts, knowledgeMaps, lessons, materialImprovementBackups, studioJobs, type InsertGameQuizItem } from "../../shared/schema";
import type { ExamWeight } from "../../shared/knowledge-map-schema";
import { deepWellFormed } from "../../shared/well-formed";
import { visualsOfSourceFiles, type SourceVisual } from "../../shared/source-visuals";
import { getHtmlFilesCache } from "../cache/HtmlFilesCache";
import { logger } from "../lib/logger";
import { isE2eMode } from "../lib/e2e-mode";
import { workflowFence, workflowSerialized } from "../workflows/engine";
import type { Coverage, MapConcept } from "./coverage";
import type { StudioStep } from "./pipeline";
import { withLessonArt } from "../design-assets";
import { withVarietyMarker } from "../../shared/lesson-feedback-openers";
import { effectiveLessonVariety, runOpeningFormId } from "./lesson-variety-flag";
import { LESSON_PLACEHOLDER_DESCRIPTION, lessonTeaser } from "../../shared/lesson-teaser";
import type { CatalogRowLike } from "../catalog/retrieval";
import type { MemoryCard } from "../memory/subject-memory";
import { dropUnknownSourceImages } from "./source-image-crops";
import { existingSourceImageIds } from "../source-images";
import { shapeSignature, type SeriesPrevious } from "../../shared/lesson-variety-axes";

/** Spec 2026-09-19: csak a forrásból igazolt (megtartott / szerkesztett) fogalmak taníthatók. */
export const TAUGHT_REVIEW_STATES = ["kept", "edited"] as const;

/**
 * The html_files row of a published lesson carries no real HTML: the Preview page detects
 * `contentType:'lesson'` and mounts the lesson runtime instead of the iframe. This stub is
 * what an old client or a crawler would see.
 */
export const LESSON_PLACEHOLDER_HTML =
  '<!doctype html><html lang="hu"><head><meta charset="utf-8"><title>Websuli lecke</title></head>' +
  "<body><p>Ezt a leckét a Websuli lecke-futtató jeleníti meg. Nyisd meg a websuli.vip oldalon.</p></body></html>";

export type MapMeta = {
  id: string; title: string; subject: string; classroom: number;
  /** Spec 2026-09-24: a kivonatolt forrásszöveg a vak megoldóhoz (a lektor független bizonyítéka). */
  sourceText?: string | null;
  /** Spec 2026-11-18-tananyag-gyartas-minoseg (S1a): a forrás vizuális leltára a térkép `source_files` elemeiből (nincs → üres). */
  visuals?: SourceVisual[];
};

/** What the deterministic gate hands to the store when a lesson passes. */
export type PublishInput = {
  lessonId: string;
  mapId: string;
  title: string;
  classroom: number;
  coverage: Coverage;
  newStudioVideo?: boolean;
  newStudioCode?: boolean;
  /** F19: a kézi feltöltés nem értesíti a feliratkozókat. */
  silent?: boolean;
  quizItems: InsertGameQuizItem[];
  /** EGYFUTAS-EVFOLYAM-KERES-KAPU (PR #881 review): the request named the grade — the legacy grade-0 category does not keep 0. */
  explicitClassroom?: boolean;
  /**
   * Review #155: a tanári kérés forrásból igazolt kiegészítő fogalmai tartósan a térképre kerülnek (`extra` súllyal — más
   * jobok fedettségét nem terhelik), hogy a lecke `instr-*` címkéit a későbbi javítás is ismerje.
   */
  extraConcepts?: MapConcept[];
  /**
   * Spec 2026-10-20-regi-anyag-studio-atalakitas: a régi (HTML) anyag, amely HELYBEN lesz ez a lecke — azonos azonosító / link; a régi
   * sor mentésbe kerül ugyanabban a tranzakcióban.
   */
  targetHtmlFileId?: string;
  /** A régi anyag tartalmának sha256-lenyomata az indításkor: ha közben változott (pl. alkalmazott okosítás), a csere elmarad (review #349). */
  targetBaseline?: string;
};

/** A régi anyag mentésének jelölése (`material_improvement_backups.notes`) — a visszaállításhoz és a méréshez. */
export const LEGACY_BACKUP_NOTE = "legacy-studio-migration";

/**
 * Spec 2026-10-21-regi-anyag-ciklusos-felulvizsgalat: a 0-s kategória („Programozási alapismeretek”) a helyben cserénél megmarad — a
 * Stúdió a tartalomból 9–12. évfolyamot adna, és az anyag kikerülne a kategóriájából. Egyébként a forrásból felismert évfolyam.
 */
export const legacyClassroom = (targetClassroom: number | null | undefined, detected: number, explicit = false) =>
  (targetClassroom === 0 && !explicit ? 0 : detected);
// PR #881 review: a tanár kifejezetten kért évfolyama (EGYFUTAS-EVFOLYAM-KERES-KAPU) a 0-s kategóriát is felülírja.

/** A régi sor mentésre kerülő mezői (tiszta — tesztelhető). Review #349: az `id` a meglévő visszaállító út szerződése. */
export function legacyBackupData(row: { id: string; title: string; content: string; description: string | null; classroom: number; contentType: string }) {
  return { id: row.id, title: row.title, content: row.content, description: row.description, classroom: row.classroom, contentType: row.contentType };
}

export type JobPatch = Partial<{
  step: StudioStep;
  status: string;
  round: number;
  output: Record<string, unknown> | null;
  model: string | null;
  promptVersion: string | null;
  inputHash: string;
  tokensIn: number | null;
  tokensOut: number | null;
  error: string | null;
  finishedAt: Date | null;
  lessonId: string | null;
}>;

/** A gyártás adattára — a motor ezeket a műveleteket használja; a tesztek memóriabeli megvalósítást adnak. */
export type PipelineStore = {
  loadMap(mapId: string): Promise<{ meta: MapMeta; concepts: MapConcept[] } | null>;
  saveStep(jobId: string, patch: JobPatch): Promise<void>;
  /** Insert a new lessons row, or overwrite the existing one. */
  upsertLesson(lessonId: string | null, mapId: string, json: unknown): Promise<string>;
  /**
   * Audit 2026-09-05 (gate): make the lesson reachable for a child — html_files row (`contentType:'lesson'`), publishedAt + coverage
   * snapshot on the lessons row, and the concept-bound checks exported to the coupon games (idempotent per lesson).
   */
  publishLesson(input: PublishInput): Promise<{ htmlFileId: string; exportedQuizItems: number; created?: boolean }>;
  createJob(input: { mapId: string; step: "pedagogue"; status: string; model: string; promptVersion: string; inputHash: string }): Promise<string>;
  /** Spec 2026-10-19-tudasbank-s5-s6-ujrabekotes (S6, kapcsolós): EGY tantárgyi bank aktív tételei. */
  loadCatalogRows?(subject: string): Promise<CatalogRowLike[]>;
  /** Spec 2026-10-19-tudasbank-s5-s6-ujrabekotes (S5, kapcsolós): EGY tantárgy nyitott memória-kártyái. */
  loadSubjectMemory?(subject: string): Promise<MemoryCard[]>;
  /** V1 sorozatszabály: a tantárgy–évfolyam sorozat legutóbbi (másik térképű) kiosztott futásának tengelyei. */
  loadPreviousSeriesVariety?(subject: string, classroom: number, excludeMapId: string): Promise<SeriesPrevious | undefined>;
};

/** V1: a job-kimenetből a sorozatszabály előzménye (csak ismert alakú mezők). */
export function seriesPreviousOf(output: unknown): SeriesPrevious | undefined {
  if (!output || typeof output !== "object") return undefined;
  const o = output as { openingForm?: unknown; exampleTheme?: unknown; recapForm?: unknown; cardForm?: unknown; seriesShape?: unknown; wordGame?: unknown; outline?: { sections?: unknown } };
  // V3b: a kártyaforma-azonosító camelCase (flipCard) — betű / szám / kötőjel.
  const str = (v: unknown) => (typeof v === "string" && /^[A-Za-z0-9-]{1,40}$/.test(v) ? v : undefined);
  const sections = Array.isArray(o.outline?.sections) ? (o.outline!.sections as Array<{ plannedBlocks?: unknown }>) : undefined;
  // Review #647: a kártya-elhelyezés ELŐTTI blokkváz (mentett `seriesShape`) — a sorozatszabály ezzel vet össze.
  const signature = typeof o.seriesShape === "string" && o.seriesShape.length <= 2000 ? o.seriesShape : sections?.every((s) => Array.isArray(s?.plannedBlocks) && s.plannedBlocks.every((b) => typeof b === "string"))
    ? shapeSignature(sections as Array<{ plannedBlocks: string[] }>) : undefined;
  const prev = { openingForm: str(o.openingForm), exampleTheme: str(o.exampleTheme), recapForm: str(o.recapForm), shapeSignature: signature, ...(str(o.cardForm) ? { cardForm: str(o.cardForm) } : {}), ...(str(o.wordGame) ? { wordGame: str(o.wordGame) } : {}) };
  return Object.values(prev).some(Boolean) ? prev : undefined;
}

export async function createDrizzlePipelineStore(): Promise<PipelineStore> {
  const { db } = await import("../db");

  return {
    // Spec 2026-10-19 (a d9e9c8e9 előtti lekérdezés): EGY tantárgyi bank aktív tételei — a keresztlekérést a feltétel zárja ki.
    async loadCatalogRows(subject) {
      return db.select({
        subject: catalogItems.subject, grade: catalogItems.grade, topicArea: catalogItems.topicArea, topic: catalogItems.topic, kind: catalogItems.kind,
        prompt: catalogItems.prompt, body: catalogItems.body, options: catalogItems.options, correctIndex: catalogItems.correctIndex, accepted: catalogItems.accepted,
        provenances: catalogItems.provenances, trust: catalogItems.trust, status: catalogItems.status, fingerprint: catalogItems.fingerprint,
      }).from(catalogItems).where(and(eq(catalogItems.subject, subject), eq(catalogItems.status, "active")));
    },
    // Spec 2026-10-19 (S5): EGY tantárgy nyitott memória-kártyái (`subject = $1`).
    // Review #311: a kártyák és a bizonyíték-kulcsaik EGY pillanatképből (REPEATABLE READ, csak olvasás) — egy közben záruló írás nem
    // keverhet régi kártyát új kulccsal.
    // V1 sorozatszabály: ugyanabban a tantárgy–évfolyamban a legutóbbi, MÁSIK térképű, kiosztást hordozó futás (csak olvasás).
    async loadPreviousSeriesVariety(subject, classroom, excludeMapId) {
      const rows = await db.select({ output: studioJobs.output }).from(studioJobs)
        .innerJoin(knowledgeMaps, eq(knowledgeMaps.id, studioJobs.mapId))
        .where(and(eq(knowledgeMaps.subject, subject), eq(knowledgeMaps.classroom, classroom), sql`${studioJobs.mapId} <> ${excludeMapId}`, sql`${studioJobs.output} ? 'openingForm'`))
        .orderBy(sql`${studioJobs.createdAt} DESC`).limit(1);
      return seriesPreviousOf(rows[0]?.output);
    },
    async loadSubjectMemory(subject) {
      const [{ dbPool }, { loadSubjectMemoryCards }] = await Promise.all([import("../db"), import("../memory/store")]);
      const client = await dbPool.connect();
      try {
        await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
        const cards = await loadSubjectMemoryCards(async (text, params) => (await client.query(text, params as unknown[] | undefined)).rows, subject);
        await client.query("COMMIT");
        return cards;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },

    async loadMap(mapId) {
      const [map] = await db
        .select({
          id: knowledgeMaps.id,
          title: knowledgeMaps.title,
          subject: knowledgeMaps.subject,
          classroom: knowledgeMaps.classroom,
          sourceText: knowledgeMaps.sourceText,
          sourceFiles: knowledgeMaps.sourceFiles,
        })
        .from(knowledgeMaps)
        .where(eq(knowledgeMaps.id, mapId))
        .limit(1);
      if (!map) return null;

      // #174: a kihúzott (rejected) fogalom nem tananyag — a vázlat-lefedettség
      // és a fogalom-javítás sem követelheti.
      const concepts = await db
        // #196: a `term` KELL a megalapozottság-ellenőrzéshez (grounding.ts) —
        // enélkül a kapu némán nem mérne semmit, ami pontosan az a hazug-kapu
        // minta, amit ez a jegy megszüntet.
        .select({
          id: kmConcepts.id,
          localId: kmConcepts.localId,
          term: kmConcepts.term,
          definition: kmConcepts.definition,
          quote: kmConcepts.quote,
          examWeight: kmConcepts.examWeight,
        })
        .from(kmConcepts)
        // Spec 2026-09-19: only source-verified concepts are taught. A manually approved
        // map never holds `pending` (canApprove); an autonomously approved one may — those
        // stay visible in the map but do not reach the pedagogue/author.
        .where(and(eq(kmConcepts.mapId, mapId), inArray(kmConcepts.reviewState, TAUGHT_REVIEW_STATES)))
        // Spec 2026-10-15-tetelgyar T0.1: a fogalmak a lektor-bizonyíték és a lépés-lenyomatok bemenete — determinisztikus sorrend
        // (mérve: a rendezetlen lekérdezés sorrendje eltért a rendezettől).
        .orderBy(asc(kmConcepts.orderIndex), asc(kmConcepts.id));

      return {
        // Spec 2026-09-24: a forrásszöveg a vak megoldóhoz kell (élő mérés: nélküle a vak megoldó nem futott).
        meta: { id: map.id, title: map.title, subject: map.subject, classroom: map.classroom, sourceText: map.sourceText, visuals: visualsOfSourceFiles(map.sourceFiles) },
        concepts: concepts.map((c) => ({
          id: c.id,
          localId: c.localId,
          term: c.term,
          definition: c.definition,
          quote: c.quote,
          examWeight: c.examWeight as ExamWeight,
        })),
      };
    },

    async saveStep(jobId, patch) {
      // Review #263: a folytatás ugyanazt a jobot írja — a lejárt lízingű (elavult) végrehajtó nem írhatja felül az új futás mentését.
      // Workflow-kontextuson kívül a kerítés nem vizsgál.
      // Review #265: a workflow-mentésekkel közös sorban (párhuzamos bankcsomagok mellett sincs revízió-verseny).
      await workflowSerialized(() => db.transaction(async (tx) => {
        await workflowFence(tx);
        // Spec 2026-10-21-ciklus5: a félbevágott emoji (magányos fél-karakter) miatt a JSONB-mentés ne bukhasson el (mért: „Felszín és Térfogat”).
        await tx.update(studioJobs).set(deepWellFormed(patch)).where(eq(studioJobs.id, jobId));
      }));
    },

    async publishLesson(input) {
      // Audit 2026-09-05 (A): one transaction — a lesson is either fully reachable
      // (html_files row + publishedAt + quiz export) or untouched.
      // B6: re-publish keeps the existing htmlFileId so old /preview links stay valid.
      const result = await db.transaction(async (tx) => {
        await workflowFence(tx);
        const [existing] = await tx
          .select({ htmlFileId: lessons.htmlFileId, json: lessons.json })
          .from(lessons)
          .where(eq(lessons.id, input.lessonId))
          .limit(1);
        // Spec 2026-11-03-egyseges-kartya-leiras: a főoldali kártya leírása a lecke bevezetője (a korábbi, minden leckén azonos helyőrző helyett).
        const description = lessonTeaser(existing?.json) ?? LESSON_PLACEHOLDER_DESCRIPTION;

        let fileId = existing?.htmlFileId ?? null;
        let classroom = input.classroom;
        // Spec 2026-10-22-uj-lecke-ertesito: csak a valóban új anyag (nem átalakítás, nem újrapublikálás, nem javítás).
        let created = false;
        // Review #349: a cél-anyag nem kerülhető meg — ha a lecke már más anyaghoz kötött, a publikálás megáll.
        if (fileId && input.targetHtmlFileId && fileId !== input.targetHtmlFileId) throw new Error(`A lecke már más anyaghoz kötött (${fileId}), nem a célhoz (${input.targetHtmlFileId}).`);
        // Spec 2026-10-20-regi-anyag-studio-atalakitas: a régi anyag helyben lesz lecke — előbb mentés, utána ugyanaz a frissítés, mint a
        // meglévő fájl ágán (a tartalom a lecke helyőrzője). Hibás cél → kivétel, a tranzakció visszagördül (a régi anyag érintetlen).
        if (!fileId && input.targetHtmlFileId) {
          const [target] = await tx.select({ id: htmlFiles.id, title: htmlFiles.title, content: htmlFiles.content, description: htmlFiles.description,
            classroom: htmlFiles.classroom, contentType: htmlFiles.contentType, userId: htmlFiles.userId })
            .from(htmlFiles).where(eq(htmlFiles.id, input.targetHtmlFileId)).for("update");
          if (!target) throw new Error(`A cél-anyag nem létezik: ${input.targetHtmlFileId}`);
          if (target.contentType === "lesson") throw new Error(`A cél-anyag már lecke: ${input.targetHtmlFileId}`);
          if (input.targetBaseline && createHash("sha256").update(target.content).digest("hex") !== input.targetBaseline) {
            throw new Error(`A cél-anyag a gyártás közben megváltozott (${input.targetHtmlFileId}) — a csere elmarad, újragyártás szükséges.`);
          }
          await tx.insert(materialImprovementBackups).values({ originalFileId: target.id, backupData: legacyBackupData(target), createdBy: target.userId, notes: LEGACY_BACKUP_NOTE });
          await tx.update(htmlFiles).set({ content: LESSON_PLACEHOLDER_HTML }).where(eq(htmlFiles.id, target.id));
          fileId = target.id;
          classroom = legacyClassroom(target.classroom, input.classroom, input.explicitClassroom === true);
        }
        if (fileId) {
          await tx
            .update(htmlFiles)
            .set({
              title: input.title,
              description,
              classroom,
              contentType: "lesson",
            })
            .where(eq(htmlFiles.id, fileId));
        } else {
          const [file] = await tx
            .insert(htmlFiles)
            .values({
              title: input.title,
              content: LESSON_PLACEHOLDER_HTML,
              description,
              classroom: input.classroom,
              contentType: "lesson",
            })
            .returning({ id: htmlFiles.id });
          fileId = file.id;
          created = true;
        }

        await tx
          .update(lessons)
          .set({
            htmlFileId: fileId,
            publishedAt: new Date(),
            // Commit the production choice with publication, before the clip worker can see the lesson.
            coverage: (created && input.newStudioVideo ? { ...input.coverage, studioVideo: true }
              : created && input.newStudioCode ? { ...input.coverage, studioCode: true } : input.coverage) as never,
            updatedAt: new Date(),
          })
          .where(eq(lessons.id, input.lessonId));
        // Csak a még hiányzó sor kerül be (NOT EXISTS) — a meglévő fogalomhoz kötött játékelemek érintetlenek maradnak.
        for (const [i, c] of (input.extraConcepts ?? []).entries()) {
          await tx.execute(sql`insert into km_concepts (map_id, local_id, term, definition, quote, source_ref, type, exam_weight, verbatim_ok, review_state, order_index)
            select ${input.mapId}, ${c.localId}, ${(c.term ?? c.localId).slice(0, 200)}, ${c.definition ?? c.term ?? ""}, ${c.quote ?? ""},
              ${JSON.stringify({ file: "tanári kérés (forrásból igazolt)" })}::jsonb, 'fact', 'extra', true, 'kept', ${10_000 + i}
            where not exists (select 1 from km_concepts where map_id = ${input.mapId} and local_id = ${c.localId})`);
        }
        // Idempotent re-publish: the previous export of this lesson goes first.
        await tx.delete(gameQuizItems).where(eq(gameQuizItems.lessonId, input.lessonId));
        if (input.quizItems.length > 0) {
          await tx
            .insert(gameQuizItems)
            .values(input.quizItems.map((q) => ({ ...q, sourceMaterialId: fileId })));
        }
        await workflowFence(tx);
        return { htmlFileId: fileId, exportedQuizItems: input.quizItems.length, created };
      });
      // A lista-cache a GET /api/html-files előtt áll. Invalidálás CSAK a sikeres
      // commit után: különben az előnézet (/preview/:id) működik, a főoldal/Fájlok
      // lista pedig 5 percig a régi sort szolgálja.
      getHtmlFilesCache().invalidate();
      // Spec 2026-10-22-uj-lecke-ertesito: az új lecke értesítője a commit UTÁN, nem blokkolva, csak élesben.
      // Review #365: az E2E szerver is NODE_ENV=production-nel fut — ott nincs valódi levél.
      if (result.created && !input.silent && process.env.NODE_ENV === "production" && !isE2eMode()) {
        void import("../daily-reminder").then(({ enqueueNewLessonNotification }) => enqueueNewLessonNotification({ htmlFileId: result.htmlFileId, title: input.title, classroom: input.classroom }))
          .catch((error: unknown) => logger.error("[NEW-LESSON] az értesítő indítása nem sikerült:", error instanceof Error ? error.name : "ismeretlen"));
      }
      return result;
    },

    async upsertLesson(lessonId, mapId, input) {
      // Ikonkészlet + lecke megnyitása: a tantárgy és az évfolyam ekkor ismert — az arculat (ikon, kép, kabala) az adatbázisból
      // kerül a leckébe, a lejátszó már nem számolja. Új leckénél a seed a térkép és a cím (az azonosító még nincs meg).
      const title = (input as { title?: unknown } | null)?.title;
      // Spec 2026-11-20-tgm-valtozatossag-abrak (S5a): a változatossági jelölőt kizárólag a szerver írja (KI kapcsolónál törli) — a futás
      // rögzített állapota szerint (S5a vak kör 1, L4), nem a környezet mentéskori értéke szerint.
      // D1H-2 mentési határ: a tárban nem létező azonosítójú kivágott forráskép (pl. a modell által kitalált) nem kerül a leckébe.
      const verified = await dropUnknownSourceImages(input, existingSourceImageIds);
      const json = await withLessonArt(withVarietyMarker(verified, effectiveLessonVariety(), runOpeningFormId()),lessonId ?? `${mapId}:${typeof title === "string" ? title : ""}`);
      if (lessonId) {
        await db.update(lessons).set({ json: json as never, updatedAt: new Date() }).where(eq(lessons.id, lessonId));
        return lessonId;
      }
      const [row] = await db.insert(lessons).values({ mapId, json: json as never }).returning({ id: lessons.id });
      return row.id;
    },

    async createJob(input) {
      const [row] = await db
        .insert(studioJobs)
        .values({
          mapId: input.mapId,
          step: input.step,
          status: input.status,
          model: input.model,
          promptVersion: input.promptVersion,
          inputHash: input.inputHash,
        })
        .returning({ id: studioJobs.id });
      return row.id;
    },
  };
}

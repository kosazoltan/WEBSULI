import { LESSON_METHOD_VERSION } from "../../shared/lesson-experience";
import type { WebResearchJob } from "../../shared/web-research-job";
import type { WebResearchChatRequest } from "./web-research-agent";
import { decideWebResearchResult } from "./web-research-agent";
import { searchInputOf } from "../../shared/web-research-attachments";
import { type ResearchArtifact, type ResearchObserver, WebResearchFailure, hasSavedResearchTurn } from "./web-research-runner";
import { readHtmlLessonData } from "../../shared/lesson-html-data";
import { verifyLessonMethodHtml } from "../improve/verify-lesson-method";
import { logger } from "../lib/logger";
import { assertTeachingReviewEvidence, type TeachingReviewEvidence } from "./web-teaching-review";
import { executeWorkflow, workflowPhase, workflowCheckpoint, workflowUsage, savedWorkflowResult, type WorkflowStore } from "../workflows/engine";
import type { WorkflowMode } from "../../shared/lesson-workflow";
import type { ExperienceCheckpoint } from "./experience-builder";
import { isStudioArtifact, type StudioResearchArtifact } from "./web-studio-handoff";

export type StoredResearchJob = WebResearchJob & {
  /** Only a newly created admin Studio job opts in. Retries reuse the saved choice, including absence. */
  newStudioVideo?: boolean;
  newStudioCode?: boolean;
  userId: string;
  input: WebResearchChatRequest;
  candidate?: string;
  diagnostics: Array<Record<string, unknown>>;
  updatedAt?: number;
  reviewEvidence?: TeachingReviewEvidence;
  /** Spec 2026-09-25: bank packets already built; a resumed run reuses them without a model call. Never public. */
  bankCheckpoint?: ExperienceCheckpoint;
  /** Spec 2026-09-25 (webes Studio-átadás): the one-step run the downloaded sources were handed to. */
  studioRunId?: string;
  lessonId?: string;
};
export interface ResearchJobStore {
  create(job: StoredResearchJob): Promise<boolean>;
  read(id: string, userId: string): Promise<StoredResearchJob | null>;
  update(job: StoredResearchJob, expectedState: StoredResearchJob["state"]): Promise<void>;
  publish(id: string, userId: string): Promise<StoredResearchJob>;
  verifyMaterial?(id: string, userId: string, html: string): Promise<boolean>;
  /** Spec 2026-09-25: the Studio lesson is published and points at this material; its title and grade. */
  readStudioLesson?(htmlFileId: string, lessonId: string): Promise<{ title: string; classroom: number } | null>;
  /** Codex (PR #128): the `done` write of a Studio hand-off, fenced by the workflow lease like `publish`. */
  completeStudioLesson?(job: StoredResearchJob): Promise<void>;
}
export class ResearchJobConflict extends Error {}

/**
 * Spec 2026-09-19: the published web lesson is named after its own <title> / first <h1>
 * when the teacher gave no title — not the generic "tantárgy — N. osztály" fallback.
 */
export function webLessonTitleFromHtml(html: string): string | null {
  const pick = (m: RegExpMatchArray | null) => {
    const text = m?.[1]?.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim() ?? "";
    return text.length >= 4 && text.length <= 160 ? text : null;
  };
  return pick(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)) ?? pick(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i));
}
export function publicResearchJob(job: StoredResearchJob): WebResearchJob {
  const { id, state, stage, title, message, content, sources, createdAt, classroom, materialId, error, canResume, output } = job;
  const warnings = job.reviewEvidence?.warnings;
  return { id, state, stage, title, message, content, sources, createdAt, classroom, materialId, error, canResume, ...(output ? { output } : {}),
    ...(state === "done" || state === "ready" ? { html: job.html } : {}),
    // Spec 2026-09-19: the reviewer's open pedagogical notes travel to the Studio panel.
    ...(warnings?.length ? { warnings } : {}) };
}
export function checkedResearchArtifact(artifact: ResearchArtifact) {
  const check = decideWebResearchResult({ stopReason: "end_turn", fullContent: artifact.html, repairAttempts: 2, sources: artifact.sources }, verifyLessonMethodHtml);
  if (check.type !== "ready") throw new WebResearchFailure(check.type === "error" ? check.message : check.reason);
  if (!artifact.sources.length) throw new WebResearchFailure("Nincs ellenőrizhető internetes forrás.");
  try { assertTeachingReviewEvidence(artifact.html, artifact.sources, artifact.reviewEvidence); }
  catch { throw new WebResearchFailure("A teljes tananyaghoz és forrásaihoz kötött sikeres tartalmi lektorálás hiányzik vagy elavult."); }
  return readHtmlLessonData(artifact.html);
}

/**
 * Spec 2026-10-06-s7 (C egy futásban): a webes Studio-lecke lezárása — a közzétett lecke ellenőrzése a kapu-látogatás alatt,
 * a webes job lízing-kapus kész jelzése, majd a `readback` lépés visszaolvasása. A webes worker és a Studio-panelről / söprőből
 * folytatott futás (`driveTracked`) is ezt hívja. Nincs html_files-írás: a Studio a saját kapuján át már közzétette a leckét.
 */
export async function completeWebStudioJob(store: ResearchJobStore, job: StoredResearchJob, artifact: StudioResearchArtifact) {
  const lesson = store.readStudioLesson ? await store.readStudioLesson(artifact.htmlFileId, artifact.lessonId) : null;
  if (!lesson) throw new WebResearchFailure("A Studio-lecke közzététele nem igazolható vissza.");
  // A resumed hand-off keeps the job's saved source list: its artifact may carry no sources.
  if (artifact.sources.length) job.sources = artifact.sources;
  job.studioRunId = artifact.runId;
  job.lessonId = artifact.lessonId;
  job.output = "studio";
  job.title = job.input.title?.trim() || lesson.title;
  job.classroom = lesson.classroom;
  job.materialId = artifact.htmlFileId;
  job.error = undefined;
  job.stage = "A tananyag elkészült és közzétéve (Studio-lecke).";
  // A job that an earlier execution left in `error` is reopened first: the done write is fenced on `running`.
  const stored = await store.read(job.id, job.userId);
  // Review #203: an earlier execution already committed the done write for THIS material (only its readback/final save
  // failed) — the done write (fenced on `running`) is not repeated; the readback below closes the run.
  const alreadyDone = stored?.state === "done" && stored.materialId === artifact.htmlFileId;
  if (stored && stored.state !== "running" && stored.state !== "done") await store.update({ ...stored, state: "running", error: undefined }, stored.state);
  job.state = "done";
  // A worker that lost its lease must not mark the job done (the HTML path's publish is fenced the same way).
  if (!alreadyDone) {
    if (store.completeStudioLesson) await store.completeStudioLesson(job);
    else await store.update(job, "running");
  }
  await workflowPhase("readback");
  const saved = await store.read(job.id, job.userId);
  if (saved?.state !== "done" || saved.materialId !== artifact.htmlFileId) throw new WebResearchFailure("A mentett tananyag visszaolvasása nem igazolta a kész eredményt.");
  return { kind: "material" as const, id: artifact.htmlFileId };
}

/** DB owns idempotency, so multiple requests/processes cannot start the same AI call. */
export function createResearchJobs(store: ResearchJobStore, generate: (input: WebResearchChatRequest, observer: ResearchObserver) => Promise<ResearchArtifact | StudioResearchArtifact>, workflows?: WorkflowStore, options: { mode?: Extract<WorkflowMode, "web" | "webStudio"> } = {}) {
  /** Spec 2026-10-06-s7: `webStudio` = a Studio-gyártás ugyanebben a futásban; `web` = a HTML-út (visszaállítás). */
  const mode = options.mode ?? "web";
  async function runWork(job: StoredResearchJob, onStarted?: () => void) {
    let checkpoint = Promise.resolve();
    onStarted?.();
    const persist = () => {
      job.updatedAt = Date.now();
      const snapshot = structuredClone(job);
      // Serialize snapshots to keep an old status write from racing completion. Spec 2026-09-25: one
      // failed write must not poison the chain — the next snapshot still runs; only the last result counts.
      checkpoint = checkpoint.catch(() => undefined).then(() => store.update(snapshot, "running"));
      // The final await still reports failure; avoid an unhandled rejection mid-stream.
      void checkpoint.catch(() => undefined);
    };
    const observer: ResearchObserver = {
      userId: job.userId,
      jobId: job.id,
      studioFilm: mode !== "webStudio" ? undefined : job.newStudioVideo === true ? "video" : job.newStudioCode === true ? "code" : undefined,
      studioRunId: job.studioRunId,
      async onStudioRun(runId) { job.studioRunId = runId; job.output = "studio"; persist(); await checkpoint; },
      bankCheckpoint: job.bankCheckpoint,
      async onBankCheckpoint(next) { job.bankCheckpoint = structuredClone(next); persist(); },
      onEvent(event) {
        if (event.type === "status") { job.stage = event.message; persist(); }
        if (event.type === "sources") { job.sources = [...event.sources]; persist(); }
        if (event.type === "content_replace") job.content = event.content;
        if (event.type === "content_delta") job.content += event.content;
      },
      async onCandidate(content, diagnostic) {
        job.candidate = content;
        job.diagnostics.push(diagnostic);
        await workflowUsage({ input_tokens: diagnostic.inputTokens, output_tokens: diagnostic.outputTokens });
        persist();
        await checkpoint;
      },
    };
    try {
      await workflowPhase("generate");
      if (mode === "webStudio") {
        // Spec 2026-10-06-s7: the manufacture's own steps (source … gate) are real visits of THIS run; no back-fill.
        const studio = await generate(job.input, observer);
        if (!isStudioArtifact(studio)) throw new WebResearchFailure("A webes Studio-út nem Studio-leckét adott.");
        await checkpoint;
        return await completeWebStudioJob(store, job, studio);
      }
      const artifact = await workflowCheckpoint("web-result", { input: job.input, method: LESSON_METHOD_VERSION }, () => ["ready", "done"].includes(job.state) && job.html
        ? Promise.resolve({ html: job.html, sources: job.sources, reviewEvidence: job.reviewEvidence }) : generate(job.input, observer));
      await workflowPhase("knowledge");
      await workflowPhase("author");
      await workflowPhase("gate");
      // Spec 2026-10-06-s7: the split hand-off (a separate upload run under a `web` run) no longer exists.
      if (isStudioArtifact(artifact)) throw new WebResearchFailure("A Studio-lecke csak a webes Studio-futásban (webStudio) zárható le.");
      const data = checkedResearchArtifact(artifact);
      await checkpoint;
      job.html = artifact.html;
      job.sources = artifact.sources;
      job.reviewEvidence = artifact.reviewEvidence;
      job.classroom = data.classroom;
      job.title = job.input.title?.trim() || webLessonTitleFromHtml(artifact.html) || `${data.subject} — ${data.classroom}. osztály`;
      job.state = "ready";
      job.stage = "A kész tananyag mentése…";
      await store.update(job, "running");
      await workflowPhase("publish");
      await store.publish(job.id, job.userId);
      await workflowPhase("readback");
      const saved = await store.read(job.id, job.userId);
      if (!saved?.materialId || saved.state !== "done" || saved.html !== artifact.html) throw new WebResearchFailure("A mentett tananyag visszaolvasása nem igazolta a kész eredményt.");
      if (store.verifyMaterial && !await store.verifyMaterial(saved.materialId, job.userId, artifact.html)) throw new WebResearchFailure("A közzétett HTML eltér a kész tananyagtól.");
      return { kind: "material" as const, id: saved.materialId };
    } catch (error) {
      await checkpoint.catch(() => undefined);
      job.error = error instanceof WebResearchFailure ? error.message : "A tananyagkészítés vagy mentés hibával megállt. A mentett futás állapota visszaolvasható.";
      job.stage = job.error;
      const committed = await store.read(job.id, job.userId).catch(() => null);
      if (committed?.state !== "done") {
        const previous = job.state;
        if (job.state !== "ready") job.state = "error";
        await store.update(job, previous).catch(() => logger.error("[WEB-RESEARCH] job failure could not be persisted"));
      }
      if (workflows) throw error;
    }
  }
  async function run(job: StoredResearchJob, retry = false, onStarted?: () => void) {
    return workflows ? executeWorkflow(workflows, { id: job.id, owner: job.userId, mode, retry, request: job.input }, async () => {
      // Change the domain state only after acquiring the workflow's exclusive lease.
      if (job.state === "error") { job.state = "running"; job.error = undefined; job.canResume = false; job.stage = "Folytatás a mentett részeredményekből…"; await store.update(job, "error"); }
      return runWork(job, onStarted);
    }) : runWork(job, onStarted);
  }
  async function read(id: string, userId: string) {
    const job = await store.read(id, userId);
    if (job?.state === "running") {
      // Spec 2026-09-25: the workflow lease, not the age of the last status write, tells whether a worker
      // is alive. A live worker (long bank/review phase without status) is never declared dead — its later
      // writes would be silently lost; a dead one (restart, crash) is reported at once, not after 25 min.
      const tracked = workflows ? await workflows.read(id, userId) : null;
      const workerGone = tracked ? ["error", "interrupted"].includes(tracked.view.state) : Date.now() - (job.updatedAt ?? job.createdAt) > 25 * 60_000;
      if (workerGone) {
        job.state = "error";
        job.error = "A szerverfutás megszakadt vagy túllépte az időkeretet. A mentett részeredményekből folytatható, vagy új készítést indíthatsz; a források és a diagnózis megmaradtak.";
        job.stage = job.error;
        await store.update(job, "running");
      }
    }
    if (job?.state === "error" && workflows) {
      const tracked = await workflows.read(id, userId);
      const artifact = tracked && savedWorkflowResult<ResearchArtifact | StudioResearchArtifact>(tracked, "web-result", { input: job.input, method: LESSON_METHOD_VERSION });
      job.canResume = false;
      // Spec 2026-10-06-s7: a run of the other mode (the old split hand-off ran as `web`) is not resumed by this path.
      if (tracked && tracked.view.definition.mode === mode && ["error", "interrupted"].includes(tracked.view.state) && (tracked.view.executions ?? 0) < 4) {
        if (isStudioArtifact(artifact)) job.canResume = true;
        else if (artifact) {
          try { checkedResearchArtifact(artifact); job.canResume = true; }
          catch { /* An invalid saved artifact cannot be recovered by republishing it. */ }
        } else job.canResume = hasSavedResearchTurn(tracked, searchInputOf(job.input)) || !!job.studioRunId;
      }
    }
    return job;
  }
  /**
   * Spec 2026-09-25: `background` resumes a stopped run without holding the HTTP request for the whole
   * remaining pipeline (tens of minutes; the client gave up after 20 s and stopped following). It returns
   * once the lease is held and the job row says `running`; failures before that still reach the caller.
   */
  async function publish(id: string, userId: string, options: { background?: boolean } = {}) {
    const tracked = workflows ? await workflows.read(id, userId) : null;
    if (tracked) {
      const job = await read(id, userId);
      if (!job) throw new WebResearchFailure("A futás nem található.");
      if (job.state === "done" && tracked.view.state === "done") return job;
      if (!["ready", "done"].includes(job.state) && !job.canResume) throw new WebResearchFailure("Még nincs ellenőrzött, menthető tananyag.");
      if (options.background && !["ready", "done"].includes(job.state)) {
        let started!: () => void;
        const began = new Promise<void>(resolve => { started = resolve; });
        const work = run(job, true, started);
        work.catch((error: unknown) => logger.error("[WEB-RESEARCH] resumed background job failed", { id, message: error instanceof Error ? error.message.slice(0, 400) : String(error) }));
        await Promise.race([began, work]);
        return (await store.read(id, userId))!;
      }
      await run(job, true);
      return (await store.read(id, userId))!;
    }
    // Spec 2026-10-06-s7: with a workflow store, a job without a run (pre-release) is never published outside a workflow.
    if (workflows) throw new WebResearchFailure("Ehhez a készítéshez nincs workflow-napló; új készítés szükséges.");
    return store.publish(id, userId);
  }
  return {
    read, publish,
    async start(id: string, userId: string, input: WebResearchChatRequest) {
      // Az új webstúdiós leckéhez kódolt ábra kell. A videós jelző csak korábbi mentések folytatásához él.
      const job: StoredResearchJob = { id, userId, input, ...(mode === "webStudio" ? { newStudioCode: true } : {}), state: "running", stage: "Forráskeresés indul…", title: input.title || "", message: input.message, content: "", sources: [], diagnostics: [], createdAt: Date.now() };
      if (await store.create(job)) {
        void run(job).catch((error: unknown) => logger.error("[WEB-RESEARCH] background job failed", { id: job.id, message: error instanceof Error ? error.message.slice(0, 400) : String(error) }));
        return job;
      }
      const existing = await read(id, userId);
      if (!existing || JSON.stringify(existing.input) !== JSON.stringify(input)) throw new ResearchJobConflict("Ez a futásazonosító már másik kéréshez tartozik.");
      return existing;
    },
  };
}

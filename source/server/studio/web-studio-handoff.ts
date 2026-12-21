import type { OneStepRequest } from "./one-step";
import { TEACHING_SOURCE_FILTER, type FetchedTeachingSource } from "./web-teaching-review";
import type { WebResearchChatRequest, WebSource } from "./web-research-agent";
import { fetchedSourcesToExtractorFiles } from "./web-knowledge";
import { WebResearchFailure, type ResearchObserver } from "./web-research-runner";
import { workflowCheckpoint, WorkflowConflict } from "../workflows/engine";
import { LESSON_METHOD_VERSION } from "../../shared/lesson-experience";
import { attachmentFilesForStudio, redactLink, searchInputOf } from "../../shared/web-research-attachments";

/**
 * Spec 2026-09-25 (docs/specs/2026-09-25-webes-studio-atadas.md, tulajdonosi döntés): the internet path
 * only searches and downloads; the downloaded pages go to the SAME one-step Studio manufacture as an
 * upload (grade from the source, curated map, planner, figures, blind solver, bank verifier, lektor, gate).
 * Spec 2026-10-06-s7 (C egy futásban): the manufacture runs INSIDE the web job's own `webStudio` workflow —
 * no separate upload run, no back-filled steps; the progress record shares the web job's id.
 */

/** The scope classifier receives every source at once — the web pages are capped to fit its window. */
export const MAX_SOURCE_CHARS = 60_000;
export const MAX_TOTAL_CHARS = 200_000;
/** W1b: a gyártásba átadott vizuális fájlok (kép, szkennelt PDF) összkerete. */
export const MAX_VISUAL_FILES = 6;
export const MAX_VISUAL_BYTES = 10 * 1024 * 1024;
/** A page cut to fit the remaining budget must keep at least this much; a page that fits whole always goes. */
const MIN_TAIL_CHARS = 2_000;
export const STUDIO_POLL_MS = 3_000;

export type StudioResearchArtifact = { kind: "studio"; runId: string; lessonId: string; htmlFileId: string; sources: WebSource[] };
export type StudioRunView = { phase: string; detail: string | null; error: string | null; lessonId: string | null; htmlFileId: string | null };
export type WebStudioDeps = {
  gather(input: WebResearchChatRequest, observer: Pick<ResearchObserver, "signal" | "onEvent" | "onCandidate">): Promise<{ downloaded: FetchedTeachingSource[] }>;
  /** Runs the one-step manufacture in the CALLER's workflow (`webStudio`), reporting into the progress record `runId`. */
  manufacture(runId: string, data: OneStepRequest, userId: string, studioFilm?: ResearchObserver["studioFilm"]): Promise<void>;
  read(runId: string): Promise<StudioRunView | null>;
  sleep?(ms: number): Promise<void>;
  pollMs?: number;
  /** WEB-GYARTAS-MELLEKLET (R3): downloads the teacher's links (safe-fetch); `failed` = links that gave no usable page. */
  fetchLinks?(links: string[], signal?: AbortSignal): Promise<{ sources: FetchedTeachingSource[]; failed: string[] }>;
};

export function isStudioArtifact(value: unknown): value is StudioResearchArtifact {
  return !!value && typeof value === "object" && (value as { kind?: unknown }).kind === "studio";
}

/**
 * Each downloaded page → one text source; the URL and title head the text so they stay in the map's source.
 * `sources` lists exactly the pages handed over (Codex, PR #128): a page dropped by the caps is not "used".
 */
export function webSourcesToOneStepFiles(downloaded: FetchedTeachingSource[]): { files: OneStepRequest["files"]; sources: WebSource[] } {
  const names = fetchedSourcesToExtractorFiles(downloaded).map(file => file.name);
  const files: OneStepRequest["files"] = [];
  const sources: WebSource[] = [];
  let budget = MAX_TOTAL_CHARS;
  downloaded.forEach((source, index) => {
    const text = source.text.trim();
    if (!text) return;
    const whole = `Forrás: ${source.url}\nCím: ${source.title}\n\n${text}`.slice(0, MAX_SOURCE_CHARS);
    // Copilot (PR #128): a short page that fits the remaining budget whole is never dropped; only a
    // page that would have to be cut to a sliver is skipped — later, shorter pages still get their turn.
    if (whole.length > budget && budget < MIN_TAIL_CHARS) return;
    const content = whole.slice(0, budget);
    budget -= content.length;
    files.push({ name: names[index], kind: "text", content });
    sources.push({ url: source.url, title: source.title });
  });
  // W1b: a kép (JPG/PNG…), a szkennelt PDF és a dokumentumok beágyazott képei vizuális fájlként mennek a gyártásba — a látó út
  // (`single-run/conversation.ts`: input_image / input_file) olvassa őket. Összkeret: darabszám és méret (a mentett futás miatt is).
  let visualCount = 0, visualBytes = 0;
  const used = new Set(files.map(f => f.name));
  const unique = (name: string) => { let n = name.slice(0, 250); for (let i = 2; used.has(n); i++) n = `${name.slice(0, 245)}-${i}`; used.add(n); return n; };
  const ext = (mime: string) => (mime === "image/jpeg" ? "jpg" : mime.split("/")[1] ?? "bin");
  downloaded.forEach((source, index) => {
    const visuals = [
      ...(source.images ?? []).map((img, k) => ({ kind: "image" as const, name: `${names[index]}-kep-${k + 1}.${ext(img.mime)}`, content: img.dataUrl })),
      ...(source.scan ? [{ kind: "pdf" as const, name: `${names[index]}-szkennelt.pdf`, content: source.scan.dataUrl }] : []),
    ];
    let added = false;
    for (const visual of visuals) {
      const bytes = Math.ceil((visual.content.length - visual.content.indexOf(",") - 1) * 3 / 4);
      if (visualCount >= MAX_VISUAL_FILES || visualBytes + bytes > MAX_VISUAL_BYTES) continue;
      visualCount++; visualBytes += bytes; added = true;
      files.push({ name: unique(visual.name), kind: visual.kind, content: visual.content });
    }
    if (added && !sources.some(s => s.url === source.url)) {
      sources.push({ url: source.url, title: source.title });
      // Review #593: a csak vizuális forrás pontos URL-je és címe a gyártáshoz is eljut (a fájlnév ehhez kevés: a query elveszhet).
      files.push({ name: unique(`${names[index]}-forras.txt`), kind: "text", content: `Forrás: ${source.url}\nCím: ${source.title}\n\nEhhez a forráshoz csak kép / szkennelt dokumentum tartozik: ${files.filter(f => f.name.startsWith(names[index]) && f.kind !== "text").map(f => f.name).join(", ")}`.slice(0, 2000) });
    }
  });
  return { files, sources };
}

/**
 * WEB-TANANYAG-VALODI (R4): a felhasználó kérésének keresési utasításait (keresd meg, NAT, tanrend, alaposan keress) a program
 * már elvégezte — a gyártás a TÉMÁT tanítja, nem a keresésről, a tantervről vagy a forrásokról szól. A kérés szövege változatlanul
 * követi (a téma, az évfolyam és a cél ebből jön); összesen legfeljebb 4000 karakter. Review #876: a kérés SOSEM csonkul a
 * megjegyzés miatt — ha nem fér el a teljes megjegyzéssel, a rövid változat, ha az sem, csak a kérés megy (mint a PR előtt).
 */
export const WEB_STUDIO_NOTE = "Ez a lecke internetes forrásokból készül. A keresést és a kérés keresési utasításait (tanterv, NAT, tanrend) a program már elvégezte: a csatolt források a témakör tananyagát tartalmazzák. A lecke a TÉMÁT tanítsa (magyarázat, példa, feladat); ne szóljon a keresésről, a tantervről, a forrásokról vagy a linkekről — a forrásjegyzék a program dolga.";
export const WEB_STUDIO_NOTE_SHORT = "Internetes forrásokból: a TÉMÁT tanítsd, ne a keresésről, a tantervről vagy a forrásokról szólj.";
/** WEB-GYARTAS-MELLEKLET (R4): the teacher's attached files / links are the primary sources of the lesson. */
export const WEB_STUDIO_ATTACHED_NOTE = "A tanár csatolt anyagai (az első forrásfájlok és a megadott linkek oldalai) a tananyag elsődleges forrásai.";
export function webStudioInstructions(message: string, attached = false): string {
  const request = message.slice(0, 4000);
  const head = (note: string) => `${note}${attached ? ` ${WEB_STUDIO_ATTACHED_NOTE}` : ""}\n\nA felhasználó kérése:\n`;
  for (const note of [WEB_STUDIO_NOTE, WEB_STUDIO_NOTE_SHORT]) {
    const text = `${head(note)}${request}`;
    if (text.length <= 4000) return text;
  }
  // The primary-source instruction is never dropped: a very long request is shortened to make room for it.
  if (attached) { const h = head(WEB_STUDIO_NOTE_SHORT); return `${h}${request.slice(0, 4000 - h.length)}`; }
  return request;
}

const PHASE_LABELS: Record<string, string> = {
  indul: "indul", ocr: "tantárgy és évfolyam felismerése", extract: "tudástár a letöltött forrásokból",
  pedagogue: "tanulási terv", author: "tananyag írása", animator: "ábrák és gyakorlóbank",
  lektor: "tartalmi lektorálás", gate: "ellenőrzések és közzététel",
};

/**
 * Search + download (the `generate` step; a resumed execution reuses the saved download without a new search), then the
 * one-step Studio manufacture IN this workflow, followed through the shared progress record to the published lesson.
 */
export async function generateWebStudioLesson(input: WebResearchChatRequest, observer: ResearchObserver, deps: WebStudioDeps): Promise<StudioResearchArtifact> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)));
  const userId = observer.userId;
  if (!userId) throw new WebResearchFailure("A Studio-gyártáshoz hitelesített készítő szükséges.");
  const runId = observer.jobId;
  if (!runId) throw new WebResearchFailure("A Studio-gyártáshoz a webes futás azonosítója szükséges.");
  // WEB-GYARTAS-MELLEKLET (R2): the search starts from the request AND the attachments (links, file names, text excerpt); the
  // search on both Astra and Opus also sees the images / PDFs (`input.attachments`). Without attachments the message is unchanged.
  const searchInput = searchInputOf(input);
  const links = input.attachments?.links ?? [];
  let searched: FetchedTeachingSource[] = [];
  let searchError: unknown;
  try {
    ({ downloaded: searched } = await workflowCheckpoint("web-sources", { input, method: LESSON_METHOD_VERSION, sourceFilter: TEACHING_SOURCE_FILTER }, () => deps.gather(searchInput, observer)));
  } catch (error) {
    // A failed search does not forbid the teacher's own links as sources; without links (or on abort / lost lease) it stays fatal.
    if (!links.length || !deps.fetchLinks || observer.signal?.aborted || error instanceof WorkflowConflict) throw error;
    searchError = error;
  }
  // R3: the teacher's links are downloaded and go BEFORE the search results (one copy per URL); a bad link is named, not fatal.
  const linked = links.length && deps.fetchLinks
    ? await workflowCheckpoint("web-attachment-links", { links }, () => deps.fetchLinks!(links, observer.signal))
    : { sources: [], failed: [] };
  if (searchError && !linked.sources.length) throw searchError;
  // The note rides on every later status (the job keeps one `stage` field), so the panel keeps showing it.
  const note = [
    linked.failed.length ? `Nem olvasható csatolt link (kimarad): ${linked.failed.map(redactLink).join(", ").slice(0, 300)}` : "",
    searchError ? "A webes keresés nem sikerült; a csatolt linkekből készül." : "",
  ].filter(Boolean).join(" · ");
  if (note) observer.onEvent({ type: "status", message: note });
  const linkedUrls = new Set(linked.sources.map((s) => s.url));
  const downloaded = [...linked.sources, ...searched.filter((s) => !linkedUrls.has(s.url))];
  const handed = webSourcesToOneStepFiles(downloaded);
  // R4: the attached photos / documents go FIRST to the Studio run (the run reads them like an uploaded source).
  const attached = attachmentFilesForStudio(input.attachments, new Set(handed.files.map((f) => f.name)));
  const files = [...attached, ...handed.files];
  const sources: WebSource[] = handed.sources;
  observer.onEvent({ type: "sources", sources });
  if (!files.length) throw new WebResearchFailure("A letöltött oldalakból nem maradt feldolgozható szöveg. Új keresés szükséges.");
  const title = input.title?.trim();
  const data: OneStepRequest = { ...(title ? { title: title.slice(0, 255) } : {}), instructions: webStudioInstructions(input.message, attached.length > 0 || linked.sources.length > 0), files };
  await observer.onStudioRun?.(runId);
  observer.onEvent({ type: "status", message: `${note ? `${note} · ` : ""}A letöltött források átadva a Studio-gyártásnak…` });

  // The manufacture runs in this workflow; meanwhile its progress record is relayed as status events.
  let settled = false;
  let failure: unknown;
  const work = deps.manufacture(runId, data, userId, observer.studioFilm).then(() => { settled = true; }, (error: unknown) => { settled = true; failure = error; });
  let last = "";
  while (!settled) {
    const view = await deps.read(runId).catch(() => null);
    if (view && !settled) {
      const status = `${note ? `${note} · ` : ""}Studio-gyártás: ${PHASE_LABELS[view.phase] ?? view.phase}${view.detail ? ` — ${view.detail}` : ""}`;
      if (status !== last) { observer.onEvent({ type: "status", message: status }); last = status; }
    }
    if (!settled) await Promise.race([sleep(deps.pollMs ?? STUDIO_POLL_MS), work]);
  }
  await work;
  if (failure) throw failure;
  const view = await deps.read(runId);
  if (!view) throw new WebResearchFailure("A Studio-gyártás futása nem olvasható vissza (lejárt vagy ismeretlen). Új készítés szükséges.");
  if (view.phase === "done") {
    if (!view.lessonId || !view.htmlFileId) throw new WebResearchFailure("A Studio-gyártás kész, de a közzétett lecke nem olvasható vissza.");
    return { kind: "studio", runId, lessonId: view.lessonId, htmlFileId: view.htmlFileId, sources };
  }
  if (view.phase === "error") throw new WebResearchFailure(`A Studio-gyártás hibával megállt: ${view.error ?? "ismeretlen hiba"}`);
  if (view.phase === "parked") throw new WebResearchFailure(`A Studio-gyártás forrásellenőrzésre vár: ${view.detail ?? "a tudástár nem hagyható jóvá gépileg"}`);
  throw new WebResearchFailure("A Studio-gyártás véget ért, de nem adott közzétett leckét.");
}

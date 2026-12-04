/**
 * P-054 J4 (docs/specs/2026-12-02-or-j4-postdeploy-smoke.md): read-only post-deploy smoke — four public GETs, no key, no write.
 * The fetch is injected (contract test); the CLI is `postdeploy-cli.mts`.
 */
import { LESSON_SCORING_VERSION, SCORING_HEADER as SCORING_HEADER_NAME } from "../../shared/answer-value";
export type SmokeResponse = { status: number; text(): Promise<string> };
export type SmokeFetch = (url: string, init?: { headers?: Record<string, string> }) => Promise<SmokeResponse>;
export type SmokeCheck = { name: "health" | "lista" | "lecke" | "front"; ok: boolean; note: string };
export type SmokeResult = { ok: boolean; checks: SmokeCheck[] };

/** Review #785: exactly what the real client sends — a lesson needing a newer scorer must fail the smoke, as it fails for pupils. */
const SCORING_HEADER = { [SCORING_HEADER_NAME]: String(LESSON_SCORING_VERSION) };

/** Review #785: credentials, query and fragment never reach a report or a log line. */
export function redactUrl(url: string): string {
  try {
    const u = new URL(url);
    u.username = ""; u.password = ""; u.search = ""; u.hash = "";
    return u.toString().replace(/\/$/, "");
  } catch { return "<érvénytelen URL>"; }
}
const redactText = (text: string) => text.replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>]+/gi, (m) => redactUrl(m));

type Got = { status: number; body: string } | { error: string };
async function get(fetch: SmokeFetch, url: string, headers?: Record<string, string>): Promise<Got> {
  try {
    const r = await fetch(url, headers ? { headers } : undefined);
    return { status: r.status, body: await r.text() };
  } catch (error) {
    return { error: redactText(error instanceof Error ? error.message : String(error)).slice(0, 200) };
  }
}
const parse = (body: string): unknown => { try { return JSON.parse(body); } catch { return undefined; } };
const failNote = (g: Got) => ("error" in g ? `hálózati hiba: ${g.error}` : `HTTP ${g.status}`);

export function evaluateHealth(g: Got, sha?: string): { ok: boolean; note: string; revision?: string } {
  if ("error" in g || g.status !== 200) return { ok: false, note: failNote(g) };
  const v = parse(g.body) as { status?: unknown; revision?: unknown } | undefined;
  if (v?.status !== "ok") return { ok: false, note: "status ≠ ok" };
  const revision = typeof v.revision === "string" ? v.revision : "";
  if (sha && revision !== sha) return { ok: false, note: `revision ${revision.slice(0, 12) || "?"} ≠ várt ${sha.slice(0, 12)}`, revision };
  return { ok: true, note: `revision ${revision.slice(0, 12) || "?"}`, revision };
}

export function evaluateList(g: Got): { ok: boolean; note: string; lessonFileId?: string } {
  if ("error" in g || g.status !== 200) return { ok: false, note: failNote(g) };
  const v = parse(g.body);
  if (!Array.isArray(v) || !v.length) return { ok: false, note: "üres vagy nem tömb" };
  const lesson = v.find((x): x is { id: string } => !!x && typeof x === "object" && (x as { contentType?: unknown }).contentType === "lesson" && typeof (x as { id?: unknown }).id === "string");
  if (!lesson) return { ok: false, note: `${v.length} elem, nincs lecke` };
  return { ok: true, note: `${v.length} elem`, lessonFileId: lesson.id };
}

export function evaluateLesson(g: Got): { ok: boolean; note: string } {
  if ("error" in g || g.status !== 200) return { ok: false, note: failNote(g) };
  const v = parse(g.body) as { lesson?: { sections?: unknown } } | undefined;
  const sections = v?.lesson?.sections;
  return Array.isArray(sections) && sections.length ? { ok: true, note: `${sections.length} fejezet` } : { ok: false, note: "nincs lesson.sections" };
}

export function evaluateFront(g: Got): { ok: boolean; note: string } {
  if ("error" in g || g.status !== 200) return { ok: false, note: failNote(g) };
  return /<div id="root"/.test(g.body) ? { ok: true, note: "root megvan" } : { ok: false, note: "hiányzik a <div id=\"root\">" };
}

export async function runPostdeploySmoke(opts: {
  fetch: SmokeFetch; api: string; front: string; sha?: string; waitMs?: number; pollMs?: number;
  sleep?: (ms: number) => Promise<void>; now?: () => number;
}): Promise<SmokeResult> {
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>(r => setTimeout(r, ms)));
  const deadline = now() + (opts.waitMs ?? 0);
  let health = evaluateHealth(await get(opts.fetch, `${opts.api}/api/health`), opts.sha);
  // Wait only for the expected revision (a deploy still rolling out); any other failure is reported at once.
  // Review #785: never sleep past the deadline and never start a request after it.
  while (!health.ok && opts.sha && health.revision !== undefined) {
    const left = deadline - now();
    if (left <= 0) break;
    await sleep(Math.min(opts.pollMs ?? 30_000, left));
    if (now() >= deadline) break;
    health = evaluateHealth(await get(opts.fetch, `${opts.api}/api/health`), opts.sha);
  }
  const checks: SmokeCheck[] = [{ name: "health", ok: health.ok, note: health.note }];
  const list = evaluateList(await get(opts.fetch, `${opts.api}/api/html-files`));
  checks.push({ name: "lista", ok: list.ok, note: list.note });
  const lesson = list.lessonFileId
    ? evaluateLesson(await get(opts.fetch, `${opts.api}/api/lessons/by-file/${encodeURIComponent(list.lessonFileId)}`, SCORING_HEADER))
    : { ok: false, note: "nincs ellenőrizhető lecke a listában" };
  checks.push({ name: "lecke", ok: lesson.ok, note: lesson.note });
  const front = evaluateFront(await get(opts.fetch, `${opts.front}/`));
  checks.push({ name: "front", ok: front.ok, note: front.note });
  return { ok: checks.every(c => c.ok), checks };
}

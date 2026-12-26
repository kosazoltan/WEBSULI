/**
 * KISFILM-NYELVI-NATIV-HANG: pure helpers of the language-clip audit (`kisfilm-nyelvi-audit.mts`) and re-voice
 * (`kisfilm-nyelvi-ujrahang.mts`) — tested without DB / network (tests/kisfilm-nyelvi-lib.test.ts).
 */
import { copyFileSync, existsSync, unlinkSync, writeFileSync } from "node:fs";
import { clipForeignLang, parseLangMarks } from "../shared/clip-lang";
import { LANG_GATE, unitsLangGate } from "../shared/clip-lang-gate";
import { ELEVENLABS_CREDITS_PER_CHAR, ELEVENLABS_DEFAULT_USD_PER_CREDIT } from "../server/lesson-clips-tts";
import { clipVoiceLabel, formatClipVoice, parseClipVoice } from "../shared/clip-voice";

export type AuditIssue = { i: number; type: "nyelvhelyesseg" | "tartalom" | "kepernyo-elteres" | "egyeb"; detail: string; fix?: string;
  /** The fix went through the focused marking call (its foreign words are marked). */
  fixMarked?: boolean };
export type AuditClip = {
  key: string; lessonId: string; sectionIndex: number; lessonTitle: string; subject: string; classroom: number; heading: string;
  kind: "code" | "video"; texts: string[];
  /** Per narration unit (step / scene): the say with foreign segments marked; null = no foreign segment. */
  marked: Array<string | null>;
  foreignUnits: number; issues: AuditIssue[]; markProblems: string[]; usd: number; model: string; error?: string;
};

export type AuditFile = { updatedAt: string; totalUsd: number; clips: Record<string, AuditClip> };

export function visualTexts(v: unknown): string[] {
  const out: string[] = [];
  const walk = (x: unknown, key = "") => {
    if (typeof x === "string") { if (key !== "kind") out.push(x); }
    else if (Array.isArray(x)) x.forEach((y) => walk(y, key));
    else if (x && typeof x === "object") for (const [k, y] of Object.entries(x)) walk(y, k);
  };
  walk(v);
  return out;
}

/** Narration units + screen texts of a stored clip (code: steps, video: scenes). */
export function clipUnits(clip: Record<string, unknown>): { kind: "code" | "video"; units: Array<{ say: string; screen: string[] }> } {
  if (clip.kind === "code") return { kind: "code", units: (clip.steps as Array<{ say: string; visual: unknown }>).map((s) => ({ say: s.say, screen: visualTexts(s.visual) })) };
  return { kind: "video", units: (clip.scenes as Array<{ say: string; overlay?: unknown }>).map((s) => ({ say: s.say, screen: s.overlay ? visualTexts(s.overlay) : [] })) };
}

/** The model answer checked: a "marked" that is not the original text with tags is rejected (never a guessed text change). */
export function checkAudit(answer: unknown, units: ReadonlyArray<{ say: string }>, code: string): { marked: Array<string | null>; issues: AuditIssue[]; problems: string[] } {
  // an empty / truncated / malformed answer is a failed (retryable) audit, never a clean one: the caller stores it as an error
  const a = answer as { units?: Array<{ i?: unknown; marked?: unknown }>; issues?: Array<Record<string, unknown>> } | null;
  if (!a || typeof a !== "object" || Array.isArray(a) || !Array.isArray(a.units) || (a.issues !== undefined && !Array.isArray(a.issues))) throw new Error("érvénytelen auditválasz (hiányzó vagy hibás JSON-szerkezet)");
  const marked: Array<string | null> = units.map(() => null);
  const problems: string[] = [];
  for (const u of a.units) {
    if (!u || typeof u !== "object") { problems.push("hibás egység: nem objektum"); continue; }
    const i = Number(u.i);
    if (!Number.isInteger(i) || i < 0 || i >= units.length || typeof u.marked !== "string") { problems.push(`hibás egység: ${JSON.stringify(u).slice(0, 80)}`); continue; }
    const parsed = parseLangMarks(u.marked, code);
    if ("error" in parsed) { problems.push(`${i}: ${parsed.error}`); continue; }
    if (parsed.say !== units[i].say.trim()) { problems.push(`${i}: a jelölt szöveg eltér az eredetitől`); continue; }
    if (parsed.spans.length) marked[i] = u.marked.trim();
  }
  // nyelvkapu: a unit that would still give a voice the wrong language is a marking problem (one focused re-marking in the script).
  unitsLangGate(units.map((u, i) => marked[i] ?? u.say), code).forEach((p, i) => { for (const x of p) problems.push(`${i}: ${LANG_GATE}: ${x}`); });
  const types = new Set(["nyelvhelyesseg", "tartalom", "kepernyo-elteres", "egyeb"]);
  const issues: AuditIssue[] = (a?.issues ?? []).flatMap((x) => {
    const i = Number(x.i);
    if (!Number.isInteger(i) || i < 0 || i >= units.length || typeof x.detail !== "string") return [];
    const type = (types.has(String(x.type)) ? x.type : "egyeb") as AuditIssue["type"];
    let fix = typeof x.fix === "string" && x.fix.trim() ? x.fix.trim() : undefined;
    if (fix && "error" in parseLangMarks(fix, code)) { problems.push(`${i}: a javítás jelölése hibás`); fix = undefined; }
    return [{ i, type, detail: x.detail.slice(0, 400), ...(fix ? { fix } : {}) }];
  });
  return { marked, issues, problems };
}

/**
 * nyelvkapu (owner rule 2026-12-05) on a stored audit clip: the marked narration units as the voices would get them.
 * Problems as `<n>. egység: …` (1-based).
 */
export function auditLangGate(clip: AuditClip): string[] {
  const lang = clipForeignLang(clip.subject);
  if (!lang || clip.error) return [];
  return unitGateLines(unitsLangGate(clip.texts.map((say, i) => clip.marked[i] ?? say), lang.code));
}
const unitGateLines = (gate: string[][]) => gate.flatMap((p, i) => p.map((x) => `${i + 1}. egység: ${x}`));

export function auditReport(file: AuditFile): string {
  const clips = Object.values(file.clips).sort((a, b) => a.lessonTitle.localeCompare(b.lessonTitle, "hu") || a.sectionIndex - b.sectionIndex);
  const done = clips.filter((c) => !c.error);
  const gates = new Map(done.map((c) => [c.key, auditLangGate(c)]));
  const gated = done.filter((c) => gates.get(c.key)!.length);
  const wrongVoice = done.filter((c) => c.foreignUnits > 0);
  const byType = new Map<string, number>();
  for (const c of done) for (const t of new Set(c.issues.map((x) => x.type))) byType.set(t, (byType.get(t) ?? 0) + 1);
  const lines = [
    "# Nyelvi kisfilmek auditja (KISFILM-NYELVI-NATIV-HANG)", "",
    `Frissítve: ${file.updatedAt} — modellköltség: ${file.totalUsd.toFixed(3)} USD`, "",
    "## Összesítő", "",
    `- Vizsgált kisfilm: ${done.length} (kódos ${done.filter((c) => c.kind === "code").length}, videós ${done.filter((c) => c.kind === "video").length}); sikertelen vizsgálat: ${clips.length - done.length}`,
    `- (1) Idegen nyelvű szegmens a narrációban → MAGYAR hang olvasta (HIBÁS, újrahangosítandó): **${wrongVoice.length}** kisfilm, ${wrongVoice.reduce((n, c) => n + c.foreignUnits, 0)} lépés/jelenet`,
    `- (2) Nyelvhelyességi hiba: ${byType.get("nyelvhelyesseg") ?? 0} kisfilm; tartalmi hiba: ${byType.get("tartalom") ?? 0} kisfilm`,
    `- (3) Képernyő ↔ narráció eltérés: ${byType.get("kepernyo-elteres") ?? 0} kisfilm; egyéb: ${byType.get("egyeb") ?? 0}`,
    `- Nyelvkapu (akcentus-tilalom): **${gated.length}** kisfilm, ${gated.reduce((n, c) => n + new Set(gates.get(c.key)!.map((x) => x.split(".")[0])).size, 0)} egység — magyar hang idegen szót / idegen hang magyar szót kapna; újrahangosítás csak javított jelöléssel`,
    `- Szöveg-javítási javaslattal: ${done.filter((c) => c.issues.some((x) => x.fix)).length} kisfilm; jelölési probléma (modellválasz elutasítva): ${done.filter((c) => c.markProblems.length).length}`,
    "", "## Kisfilmenként", "",
    "| Lecke | Fejezet | Típus | Idegen szegmenses egység | Hibák | Javaslat |", "|---|---|---|---|---|---|",
  ];
  for (const c of clips) {
    const issues = c.error ? `VIZSGÁLAT SIKERTELEN: ${c.error}` : [...c.issues.map((x) => `${x.i + 1}. ${x.type}: ${x.detail}`), ...(gates.get(c.key) ?? []).map((x) => `${LANG_GATE}: ${x}`)].join("<br>") || "—";
    const fix = c.issues.filter((x) => x.fix).map((x) => `${x.i + 1}.: ${x.fix}`).join("<br>") || (c.foreignUnits ? "újrahangosítás natív szegmensekkel" : "—");
    const esc = (s: string) => s.replace(/\|/g, "/").replace(/\n/g, " ");
    lines.push(`| ${esc(c.lessonTitle)} (${c.classroom}. o.) | ${c.sectionIndex + 1}. ${esc(c.heading)} | ${c.kind} | ${c.foreignUnits}/${c.texts.length} | ${esc(issues)} | ${esc(fix)} |`);
  }
  return lines.join("\n") + "\n";
}

/** ElevenLabs via OpenRouter: 40 USD / 1M characters; per unit one recognition (hear) and, for code clips, one word-timing call. */
const OPENROUTER_USD_PER_CHAR = 40 / 1_000_000;
/** The direct ElevenLabs native fallback (eleven_multilingual_v2: credits per char x default USD per credit) is far dearer: the estimate is the upper bound of both. */
const USD_PER_CHAR = Math.max(OPENROUTER_USD_PER_CHAR, (ELEVENLABS_CREDITS_PER_CHAR.eleven_multilingual_v2 ?? 1) * ELEVENLABS_DEFAULT_USD_PER_CREDIT);
const USD_PER_UNIT_CHECKS = 0.001;

export type RevoicePlan = { key: string; texts: string[]; foreignUnits: number; fixes: number; estimateUsd: number };

/** The re-voice texts: the audit's marked text, with a valid (marked) text fix applied when allowed. */
function revoiceTexts(clip: AuditClip, code: string, opts: { fixes: boolean }): { texts: string[]; fixes: number } {
  let fixes = 0;
  const texts = clip.texts.map((say, i) => {
    const fix = opts.fixes ? clip.issues.find((x) => x.i === i && x.fix && x.fixMarked)?.fix : undefined;
    if (fix && !("error" in parseLangMarks(fix, code))) { fixes++; return fix; }
    return clip.marked[i] ?? say;
  });
  return { texts, fixes };
}

/** nyelvkapu on the exact texts the re-voice would speak (`<n>. egység: …`); empty: they may be voiced. */
export function revoiceLangGate(clip: AuditClip, opts: { fixes: boolean }): string[] {
  const lang = clipForeignLang(clip.subject);
  if (!lang) return [];
  return unitGateLines(unitsLangGate(revoiceTexts(clip, lang.code, opts).texts, lang.code));
}

/** The narration texts for the re-voice: the audit's marked text, with a valid text fix applied when allowed. Null: nothing to do. */
export function planRevoice(clip: AuditClip, opts: { fixes: boolean }): RevoicePlan | null {
  // An unresolved mark (the model could not mark a unit without changing it) would leave foreign text with the Hungarian voice.
  if (clip.error || clip.markProblems.length) return null;
  const lang = clipForeignLang(clip.subject);
  if (!lang) return null;
  const { texts, fixes } = revoiceTexts(clip, lang.code, opts);
  // nyelvkapu: a text a voice would read with an accent is never re-voiced (the script lists these clips).
  if (unitsLangGate(texts, lang.code).some((p) => p.length)) return null;
  const foreignUnits = texts.filter((t) => /\[[a-z]{2}\]/.test(t)).length;
  if (!foreignUnits && !fixes) return null;
  const chars = texts.reduce((n, t) => n + t.replace(/\[\/?[a-z]{2}\]/g, "").length, 0);
  return { key: clip.key, texts, foreignUnits, fixes, estimateUsd: Math.round((chars * USD_PER_CHAR + texts.length * USD_PER_UNIT_CHECKS) * 10000) / 10000 };
}

/**
 * KISFILM-NYELVI-UJRAHANG hang-oszlop (docs/specs/2026-12-09-kisfilm-nyelvi-ujrahang-hang-oszlop.md): the upsert row of a re-voiced
 * language clip. #866 stores the voice (NULL = "re-voice me" for the narrator re-voicer) and the producer (the server's daily cap counts
 * only `server`): the row gets `producer: "revoice"` and the recorded label (narrator + `|<lang>=` native); without one, the pinned
 * narrator (`only` is the only provider allowed to speak the Hungarian parts) — never NULL.
 */
export function nativeRevoiceRow<R extends { voice?: string | null }>(row: R, o: { clip: unknown; model: string; voice: string | null; only: string; narrator: string }): Omit<R, "voice" | "clip" | "status"> & { status: "ready"; clip: unknown; model: string; producer: "revoice"; voice: string | null } {
  const recorded = parseClipVoice(o.voice) ? o.voice : null;
  const pinned = clipVoiceLabel(o.only, o.narrator);
  return { ...row, status: "ready", clip: o.clip, model: o.model, producer: "revoice", voice: recorded ?? (pinned ? formatClipVoice({ narrator: [pinned] }) : null) };
}

/**
 * Cost cap of a paid loop (the `--repair-marks` run): before each item the worst cost seen so far (min 0.02 USD) is reserved; an item
 * whose reserve would pass the cap is not started. `work` returns the item's USD.
 */
export async function runCapped<T>(items: readonly T[], cap: number, work: (item: T) => Promise<number>): Promise<{ usd: number; done: number; stoppedBy?: string }> {
  let usd = 0, worst = 0.02, done = 0;
  for (const item of items) {
    if (usd + worst > cap + 1e-9) return { usd, done, stoppedBy: `költségplafon (${cap} USD)` };
    const cost = await work(item);
    usd = Math.round((usd + cost) * 10000) / 10000;
    worst = Math.max(worst, cost);
    done++;
  }
  return { usd, done };
}

/** The audited narration is still the clip's current narration (unit count and text): an old audit never voices a changed clip. */
/**
 * Codex #882: the re-voice run's "done" mark belongs to the narration it voiced — a clip regenerated later (new audit, new text) is voiced
 * again. A mark without a stored narration (state files before this change) stays done.
 */
export function revoiceDone(state: { done: readonly string[]; doneTexts?: Readonly<Record<string, readonly string[]>> }, key: string, texts: readonly string[]): boolean {
  if (!state.done.includes(key)) return false;
  const voiced = state.doneTexts?.[key];
  return !voiced || sameNarration(voiced, texts);
}
export function markRevoiceDone(state: { done: string[]; doneTexts?: Record<string, string[]> }, key: string, texts: readonly string[]): void {
  if (!state.done.includes(key)) state.done.push(key);
  (state.doneTexts ??= {})[key] = [...texts];
}

export function sameNarration(audited: readonly string[], current: readonly string[]): boolean {
  return audited.length === current.length && audited.every((t, i) => t.trim() === current[i].trim());
}

/** Index of an audit problem a focused re-marking can repair (`<i>: …` parse / marking / gate errors); null for the rest. */
export function repairIndex(problem: string): number | null {
  const m = /^(\d+): /.exec(problem);
  return m && !/^\d+: a javítás jelölése hibás/.test(problem) ? Number(m[1]) : null;
}

/** The hint of the focused re-marking: the unit's own problems (the changed-text note aside), without the index / gate prefix. */
export function repairHint(own: readonly string[]): string {
  return own.filter((p) => !/^\d+: a jelölt szöveg eltér/.test(p)).map((p) => p.replace(new RegExp(`^\\d+: (?:${LANG_GATE}: )?`), "")).join("; ");
}

/**
 * A lock file next to a state file (`wx`: exclusive create): two processes on the same state would each save their own snapshot and
 * lose the other's results / costs. Returns the release function; throws when the lock is held (the message names the file).
 */
export function acquireLock(file: string): () => void {
  const lock = `${file}.lock`;
  try { writeFileSync(lock, String(process.pid), { flag: "wx" }); }
  catch { throw new Error(`másik futás használja ezt az állapotot (${lock}) — ha nincs ilyen futás, töröld a zárfájlt`); }
  let released = false;
  const release = () => { if (!released) { released = true; try { unlinkSync(lock); } catch { /* already gone */ } } };
  process.once("exit", release);
  return release;
}

/** A copy of the audit file before it is overwritten: `<file>.bak-<UTC yyyymmddThhmmssZ>`; null when there is no file yet. */
export function backupAudit(file: string, now = new Date()): string | null {
  if (!existsSync(file)) return null;
  const target = `${file}.bak-${now.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z")}`;
  copyFileSync(file, target);
  return target;
}

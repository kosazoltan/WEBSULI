import { createHash } from "node:crypto";
import { redactCredentials } from "../lib/error-sanitize";
import { RUNTIME_KNOWLEDGE_VERSION, SKILL_METHOD_VERSION, SKILL_RULES, skillForMode, type SkillFinding, type SkillCode, type SkillSnapshot, type SkillAudit } from "../../shared/lesson-skill";
import { workflowDefinition, type WorkflowMode, type WorkflowView } from "../../shared/lesson-workflow";

const digest = (text: string) => createHash("sha256").update(text).digest("hex");
const detectors: Array<[SkillCode, RegExp]> = [
  ["prompt_injection", /prompt.?injekció|prompt.?injection|utasítás.?felülírás/i],
  ["concept_reference", /ismeretlen fogalom|fogalom.{0,30}azonosító|unknown.{0,20}(concept|id)|nem szerepel a térképen/i],
  ["bank_cardinality", /Array must contain|Too small: expected array|bank.{0,30}(méret|hiány|csomag)|methods=|tasks=|quiz=|legalább (15|45|75)|minimum (15|45|75)|Hiányzó módszer|kapukérdés/i],
  ["sample_score", /mintaválasz|minWords|szinonimacsoport/i],
  ["duplicate_question", /ismétlődő kérdés|duplicate/i],
  ["oral_written", /oral|written|szóbeli/i],
  ["teaching_depth", /Tanítási minőség|tanítási fejezet|rejtett tanítás|hiányos vagy rejtett|tanítási szemléltetés/i],
  ["source_fidelity", /factual_accuracy|source_coverage|nincs letöltött forrásszöveg|hozzáférési hibát tartalmaz/i],
  ["review_evidence", /Lektori bizonyíték|lektori hibajegylista|lektori döntés és a hibajegyek/i],
  ["coverage", /fedettség|hiányzó fogalom|tanítása hiányos|nem tanított/i],
  ["html_complete", /keresési összefoglaló|HTML dokumentum nincs lezárva|csonka tananyag|négy.{0,5}lap/i],
  ["citations", /forrás.{0,80}hivatkozás|kattintható hivatkozás/i],
  ["typography", /ékezet|betűtípus|font|Unicode/i],
  ["repair_scope", /nem érintett tétel|nem módosítható|nem törölhet|javítás csak egyedi|Javítás hatóköre|célzott tanításjavítás/i],
  ["schema", /érvényes JSON|nincs JSON|nem adott tantárgyat|alakilag hibás|séma|Invalid (type|enum|input|option)|Required/i],
];
export function knownFinding(code: SkillCode, step: string): SkillFinding {
  return { code, step, fingerprint: digest(`${SKILL_METHOD_VERSION}:${code}`) };
}
/** Classification may inspect an error; only a digest and maintained codes leave this function. */
export function findingsFromError(error: unknown, step: string): SkillFinding[] {
  const text = error instanceof Error ? error.message : typeof error === "string" ? error : "unknown";
  const infra = /időtúllépés|szolgáltató|API.kulcs|429|rate.limit|timeout|kapcsolat|megszakadt|adatbázis|engedélye elveszett|végrehajtó/i.test(text);
  if (infra) return [{ code: "infrastructure", step, fingerprint: digest(`${SKILL_METHOD_VERSION}:${step}:infrastructure`) }];
  const matches = detectors.filter(([, regex]) => regex.test(text)).map(([code]) => knownFinding(code, step));
  if (matches.length) return matches;
  // No raw message, source, title, identifier or instruction is persisted in a skill.
  const shape = unknownShape(text);
  return [{ code: "unknown", step, fingerprint: digest(`${SKILL_METHOD_VERSION}:${step}:${shape}`) }];
}
/**
 * A hibaüzenet redaktált alakja (URL, e-mail, kulcs, idézett tartalom, azonosító, szám kitakarva). Spec 2026-09-30 (B8,
 * H11): az ismeretlen osztály szövegmintája ebből kerül a futás naplójába — a tanult skillbe továbbra is csak a lenyomat.
 */
export function unknownShape(text: string): string {
  return text.replace(/https?:\/\/\S+|\b[\w.-]+@[\w.-]+\b|(?:sk-|Bearer\s+)\S+/gi, "[value]")
    .replace(/["'`][^"'`]*["'`]/g, "[value]").replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, "[id]").replace(/\d+/g, "#").slice(0, 2000);
}
/**
 * A futás naplójába kerülő minta (a lenyomat változatlan). Review #165: a redakció a TELJES szövegen, a csonkolás ELŐTT
 * fut — a közös credential-politika (`redactCredentials`: címkézett kulcs/jelszó/token a sor végéig), a magyar idézet
 * (a lezáratlan is, a szöveg végéig), utána a lenyomat-alak; ami párosítatlan idézőjel a csonkolás után marad, az a
 * végéig kitakarva.
 */
export function unknownSample(text: string): string {
  const masked = redactCredentials(text).replace(/„[^”]*(?:”|$)/g, "[value]");
  return unknownShape(masked).replace(/["'`„”][^]*$/, "[value]").slice(0, 400);
}
export function mergeFindings(...groups: SkillFinding[][]): SkillFinding[] {
  const findings = new Map<string, SkillFinding>();
  for (const finding of groups.flat()) {
    const previous = findings.get(finding.fingerprint);
    // One rule/count per execution; the immutable audit retains every observed step.
    const steps = [...new Set([...(previous?.steps ?? (previous ? [previous.step] : [])), ...(finding.steps ?? [finding.step])])];
    findings.set(finding.fingerprint, { ...finding, steps });
  }
  return [...findings.values()];
}
export function skillSnapshot(mode: WorkflowMode, codes: string[]): SkillSnapshot {
  const rules = [...new Set(codes)].filter((c): c is SkillCode => Object.hasOwn(SKILL_RULES, c)).sort();
  const skill = skillForMode(mode);
  return { skill, version: digest(JSON.stringify([SKILL_METHOD_VERSION, RUNTIME_KNOWLEDGE_VERSION, skill, rules])).slice(0, 20), rules, runtimeVersion: RUNTIME_KNOWLEDGE_VERSION, methodVersion: SKILL_METHOD_VERSION };
}
export function lektorSkillCodes(notes: Array<{ kind: string; blocking: boolean }>): SkillCode[] {
  return [...new Set(notes.filter(note => note.blocking).flatMap(note =>
    note.kind === "coverage_gap" ? ["coverage" as const] : note.kind === "source_conflict" ? ["source_fidelity" as const] : []))];
}
export function auditWorkflow(view: WorkflowView): SkillAudit {
  const definition = workflowDefinition(view.definition.mode);
  const complete = view.state === "done" || view.state === "ready";
  const checks = {
    sequence: definition.steps.every(step => view.visits.some(v => v.step === step.id && v.state === "done"))
      && view.visits.every((visit, index) => {
        const step = definition.steps.find(s => s.id === visit.step);
        const previous = view.visits[index - 1];
        return Boolean(step && (step.after.includes(previous?.step ?? "start") || (previous?.step === visit.step && previous.state !== "done")
          // Spec 2026-10-15-tetelgyar T0.4b: a naplózott, kifejezett folytatási visszaél (pl. kapu → lektor) igazolt átmenet.
          || (previous?.state === "error" && (view.resumeEdges ?? []).some(e => e.from === previous.step && e.to === visit.step))));
      }),
    gate: view.visits.some(v => v.step === "gate" && v.state === "done"),
    readback: Boolean(view.result?.id && view.visits.at(-1)?.step === "readback" && view.visits.at(-1)?.state === "done"),
  };
  const errors = view.state === "error" || view.state === "interrupted"
    ? findingsFromError(view.error, view.visits.at(-1)?.step ?? "start") : [];
  return { version: view.skill?.methodVersion ?? "legacy-unversioned", execution: view.executions ?? 0, at: Date.now(), checks,
    outcome: complete && Object.values(checks).every(Boolean) ? "passed" : complete ? "incomplete" : "stopped",
    findings: mergeFindings(view.skillFindings ?? [], errors) };
}

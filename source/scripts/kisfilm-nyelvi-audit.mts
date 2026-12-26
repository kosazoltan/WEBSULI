/**
 * KISFILM-NYELVI-NATIV-HANG audit (docs/specs/2026-12-03-kisfilm-nyelvi-nativ-hang.md; owner 12-03: „ellenőrizd hogy az elkészült
 * nyelvi filmek helyesek-e és javítsd”). READ-ONLY: every ready clip of a foreign-language lesson (subject → `clipForeignLang`,
 * not a regex on the text). One cheap model call per clip (OpenRouter, the clip text model; cost from the provider's usage):
 *   1. foreign segments in the narration (→ the Hungarian voice read them = WRONG), marked [en]…[/en] — the re-voice input;
 *   2. foreign-language correctness (grammar, spelling) and content correctness for the lesson topic;
 *   3. screen text ↔ narration agreement.
 * Resumable (<out>/audit.json), cost cap, concurrency 4. Output: <out>/audit.json + <out>/AUDIT.md.
 *
 *   bash D:/tmp/withlivedb.sh bash D:/tmp/withrenderkeys.sh npx tsx scripts/kisfilm-nyelvi-audit.mts [--cap 3] [--max n] [--out D:/tmp/kisfilm-nyelvi]
 *   npx tsx scripts/kisfilm-nyelvi-audit.mts --report-only   (AUDIT.md from audit.json, no DB / model)
 *   bash D:/tmp/withrenderkeys.sh npx tsx scripts/kisfilm-nyelvi-audit.mts --repair-marks [--cap <USD of THIS run, default 1>]
 *     (no DB: re-marks the stored units the nyelvkapu rejects; paid, capped)
 * Before the first overwrite the audit file is copied to <out>/audit.json.bak-<UTC timestamp>. The audit's own --cap (default 3)
 * is cumulative: it counts the audit file's totalUsd.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { LESSON_ROUTER_MODELS } from "../server/ai/models";
import path from "node:path";
import { clipForeignLang, parseLangMarks, stripLangMarks } from "../shared/clip-lang";
import { LANG_GATE } from "../shared/clip-lang-gate";
import { acquireLock, auditLangGate, auditReport, backupAudit, checkAudit, clipUnits, repairHint, repairIndex, runCapped, sameNarration, type AuditFile, type AuditIssue } from "./kisfilm-nyelvi-lib";

const SYSTEM = `You audit short narrated lesson clips for Hungarian school children learning a foreign language. The narration is
Hungarian and was read ENTIRELY by a Hungarian text-to-speech voice. Answer with ONE JSON object only, no prose:
{"units":[{"i":<unit index>,"marked":"<the unit's narration with EVERY foreign-language word, phrase or sentence wrapped as [xx]…[/xx]>"}],
 "issues":[{"i":<unit index>,"type":"nyelvhelyesseg|tartalom|kepernyo-elteres|egyeb","detail":"<short, in Hungarian>","fix":"<corrected full narration of that unit, foreign parts marked; omit if no text fix>"}]}
Rules:
- xx is the given language code. List in "units" ONLY the units that contain at least one foreign-language word (a grammar term
  that is a Hungarian word is NOT foreign; foreign example words, phrases, sentences, and foreign grammar names like "Present Simple",
  "Perfekt" or "passé composé" ARE).
- "marked" must be the unit's narration CHARACTER FOR CHARACTER, only with the [xx] and [/xx] tags inserted. Never change, add or drop text there.
- Mark only the foreign text itself; Hungarian words and punctuation between foreign parts stay outside the tags.
- "issues": real errors only — wrong foreign-language grammar or spelling ("nyelvhelyesseg"), a wrong or misleading explanation of the
  lesson's grammar / vocabulary ("tartalom"), the screen text contradicting or not matching the narration ("kepernyo-elteres").
  Do not report style. Keep "fix" within the same length (±15%) and keep the screen words spoken.`;

function args() {
  const a = process.argv.slice(2);
  const get = (k: string) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
  return { cap: Number(get("--cap") ?? (a.includes("--repair-marks") ? 1 : 3)), max: Number(get("--max") ?? Infinity), out: get("--out") ?? "D:/tmp/kisfilm-nyelvi", reportOnly: a.includes("--report-only"), repairMarks: a.includes("--repair-marks"), only: get("--only") };
}

function parseJsonObject(text: string): unknown {
  const start = text.indexOf("{"), end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(text.slice(start, end + 1)); } catch { return null; }
}

const REPAIR_SYSTEM = `Insert [xx]…[/xx] tags around every foreign-language word, phrase or sentence of the given Hungarian text (xx is the
given language code). Output ONLY the text, character for character identical to the input except for the inserted tags — never fix,
translate, add or drop anything. If there is no foreign text, output the input unchanged.`;

export async function auditChat(key: string, user: string, system = SYSTEM): Promise<{ model: string; text: string; usd: number }> {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST", signal: AbortSignal.timeout(120_000),
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "HTTP-Referer": "https://websuli.vip", "X-Title": "WebSuli clip language audit" },
      body: JSON.stringify({ models: LESSON_ROUTER_MODELS, reasoning: { effort: "medium" }, max_tokens: 3000, usage: { include: true }, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
    });
    if ((res.status === 429 || res.status >= 500) && attempt < 3) { await new Promise((r) => setTimeout(r, 3000 * attempt)); continue; }
    if (!res.ok) throw new Error(`audit-modell: HTTP ${res.status}`);
    const json = await res.json() as { model?: string; choices?: Array<{ message?: { content?: string } }>; usage?: { cost?: number } };
    return { model: json.model ?? LESSON_ROUTER_MODELS[0], text: json.choices?.[0]?.message?.content ?? "", usd: Number(json.usage?.cost ?? 0) };
  }
}

/**
 * A rejected unit (the model changed the text while marking, or the marking fails the nyelvkapu — owner rule 2026-12-05, accent ban)
 * gets ONE focused marking call naming the problems; accepted only if it is the original text plus tags AND passes the gate. What
 * still fails stays in `markProblems` — the re-voice skips such a clip (never a voice on the wrong language).
 */
async function repairMarks(checked: { marked: Array<string | null>; problems: string[] }, units: ReadonlyArray<{ say: string }>, code: string, key: string, meter: Meter): Promise<{ problems: string[] }> {
  const problems: string[] = [];
  const tried = new Set<number>();
  for (const problem of checked.problems) {
    // every indexed parse / marking / gate problem of a unit gets the focused retry (not only changed text and gate errors)
    const i = repairIndex(problem);
    if (i === null || i >= units.length) { problems.push(problem); continue; }
    if (tried.has(i)) continue;
    tried.add(i);
    const own = checked.problems.filter((p) => p.startsWith(`${i}: `));
    const hint = repairHint(own);
    const system = hint ? `${REPAIR_SYSTEM}\nThe previous marking of this text was rejected (problems, in Hungarian): ${hint}` : REPAIR_SYSTEM;
    const answer = await ask(meter, key, `Language code: ${code}\n\n${units[i].say}`, system);
    const again = checkAudit({ units: [{ i, marked: answer.text.trim() }] }, units, code);
    if (again.problems.some((p) => p.startsWith(`${i}: `))) { problems.push(...own); continue; }
    checked.marked[i] = again.marked[i];
  }
  return { problems };
}

/**
 * A text fix is re-marked by the same focused call (the audit answer may leave a foreign word of the fix unmarked); a fix that cannot
 * be marked without changing it is dropped (the clip keeps its original text, marked).
 */
async function markFixes(issues: AuditIssue[], code: string, key: string, meter: Meter): Promise<void> {
  for (const issue of issues) {
    if (!issue.fix || issue.fixMarked) continue;
    const plain = stripLangMarks(issue.fix).trim();
    const answer = await ask(meter, key, `Language code: ${code}\n\n${plain}`, REPAIR_SYSTEM);
    const parsed = parseLangMarks(answer.text.trim(), code);
    if ("error" in parsed || parsed.say !== plain) { delete issue.fix; continue; }
    issue.fix = answer.text.trim();
    issue.fixMarked = true;
  }
}

/** The cost of one item, accumulated at every paid call (also when a later call fails); `check` runs before each call (the cap). */
type Meter = { usd: number; check?: () => void };
async function ask(meter: Meter, key: string, user: string, system = SYSTEM): Promise<{ model: string; text: string; usd: number }> {
  meter.check?.();
  const answer = await auditChat(key, user, system);
  meter.usd += answer.usd;
  return answer;
}
const round4 = (n: number) => Math.round(n * 10000) / 10000;

async function main(): Promise<void> {
  const opt = args();
  mkdirSync(opt.out, { recursive: true });
  const file = path.join(opt.out, "audit.json");
  // one process per audit file: each saves its own full snapshot, a second writer would discard the first one's clips and costs
  try { acquireLock(file); } catch (error) { console.error(`[audit] ${error instanceof Error ? error.message : String(error)}`); process.exit(3); }
  const audit: AuditFile = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { updatedAt: "", totalUsd: 0, clips: {} };
  // KISFILM-NYELVI-UJRAHANG: the audit file is the re-voice input — a copy is kept before the first overwrite of a run.
  let backedUp = false;
  const save = () => {
    if (!backedUp) { const bak = backupAudit(file); backedUp = true; if (bak) console.log(`[audit] mentés: ${bak}`); }
    audit.updatedAt = new Date().toISOString(); writeFileSync(file, JSON.stringify(audit, null, 2)); writeFileSync(path.join(opt.out, "AUDIT.md"), auditReport(audit));
  };
  const gateSummary = () => { const g = Object.values(audit.clips).map(auditLangGate).filter((p) => p.length); return `${LANG_GATE}-sértés ${g.length} kisfilm, ${g.reduce((n, p) => n + p.length, 0)} hiba`; };
  if (opt.reportOnly) { save(); console.log(`[audit] AUDIT.md kész (${Object.keys(audit.clips).length} kisfilm; ${gateSummary()})`); return; }
  const key = process.env.OPENROUTER_API_KEY?.trim();
  if (!key) { console.error("Hiányzik az OPENROUTER_API_KEY."); process.exit(1); }
  if (!Number.isFinite(opt.cap) || opt.cap < 0) { console.error(`Érvénytelen --cap érték (véges, nemnegatív USD-szám kell, pl. 0.5): ${opt.cap}`); process.exit(2); }
  if (opt.repairMarks) {
    // the stored audit's rejected marks get the focused marking call (no DB needed: the unit texts are in the audit)
    const todo = Object.values(audit.clips).flatMap((c) => {
      const lang = clipForeignLang(c.subject);
      if (!lang || (opt.only && !c.key.startsWith(opt.only))) return [];
      // nyelvkapu on the stored marking too (an older audit has no such problems recorded): violating units join the re-marking.
      // (not written into the audit here: an item the cap does not let start leaves the audit untouched)
      const gate = c.error ? [] : checkAudit({ units: c.texts.map((say, i) => ({ i, marked: c.marked[i] ?? say })) }, c.texts.map((say) => ({ say })), lang.code).problems.filter((p) => p.includes(`: ${LANG_GATE}: `));
      const problems = [...new Set([...c.markProblems, ...gate])];
      return problems.length || c.issues.some((x) => x.fix && !x.fixMarked) ? [{ c, lang, problems }] : [];
    });
    console.log(`[audit] jelölés-javítás: ${todo.length} kisfilm, plafon ${opt.cap} USD (e futásra)`);
    // KISFILM-NYELVI-UJRAHANG: a cost cap on this run; the state is saved after every clip (an interrupted run keeps its work).
    let spent = 0;
    const run = await runCapped(todo, opt.cap, async ({ c, lang, problems }) => {
      const meter: Meter = { usd: 0, check: () => { if (spent + meter.usd >= opt.cap) throw new Error(`költségplafon (${opt.cap} USD)`); } };
      c.markProblems = problems;
      try {
        const repaired = await repairMarks({ marked: c.marked, problems: c.markProblems }, c.texts.map((say) => ({ say })), lang.code, key, meter);
        await markFixes(c.issues, lang.code, key, meter);
        c.markProblems = repaired.problems; c.foreignUnits = c.marked.filter(Boolean).length;
      } catch (error) {
        console.log(`[audit] ${c.key}: javítás megszakadt (${error instanceof Error ? error.message : String(error)}); a már kifizetett hívások költsége rögzítve`);
      }
      // the cost of every call is kept, also of a failed item (a resume must not forget it)
      c.usd = round4(c.usd + meter.usd); audit.totalUsd = round4(audit.totalUsd + meter.usd); spent += meter.usd;
      save();
      return meter.usd;
    });
    // nothing processed (e.g. `--cap 0`): the audit file is not rewritten
    if (run.done) save();
    console.log(`[audit] jelölés-javítás kész: ${run.done}/${todo.length} kisfilm, e futás ${run.usd.toFixed(3)} USD${run.stoppedBy ? `, megállt: ${run.stoppedBy}` : ""}; még hibás ${Object.values(audit.clips).filter((c) => c.markProblems.length).length} kisfilm, összesen ${audit.totalUsd.toFixed(3)} USD`);
    process.exit(0);
  }
  const { sql } = await import("drizzle-orm");
  const { db } = await import("../server/db");
  const { lessonSchema } = await import("../shared/lesson-schema");
  const { clipSource } = await import("../shared/lesson-clip");
  const { rows: lessons } = await db.execute(sql`SELECT id, json FROM lessons`);
  const langLessons = (lessons as Array<{ id: unknown; json: unknown }>).flatMap((r) => {
    const parsed = lessonSchema.safeParse(r.json);
    if (!parsed.success) return [];
    const lang = clipForeignLang(parsed.data.subject);
    return lang && (!opt.only || String(r.id).startsWith(opt.only)) ? [{ id: String(r.id), lesson: parsed.data, lang }] : [];
  });
  const todo: Array<{ l: (typeof langLessons)[number]; idx: number; clip: Record<string, unknown> }> = [];
  for (const l of langLessons) {
    const { rows } = await db.execute(sql`SELECT section_index, clip FROM lesson_clips WHERE lesson_id = ${l.id} AND status = 'ready' ORDER BY section_index`);
    for (const r of rows as Array<{ section_index: unknown; clip: unknown }>) {
      const k = `${l.id}:${Number(r.section_index)}`;
      const clip = r.clip as Record<string, unknown>;
      // an entry is kept only while the clip's narration is the audited one (a regenerated / changed clip is audited again)
      if (audit.clips[k] && !audit.clips[k].error && sameNarration(audit.clips[k].texts, clipUnits(clip).units.map((u) => u.say))) continue;
      todo.push({ l, idx: Number(r.section_index), clip });
    }
  }
  console.log(`[audit] ${langLessons.length} nyelvi lecke, ${todo.length} vizsgálandó kisfilm (eddig ${Object.keys(audit.clips).length}, ${audit.totalUsd.toFixed(3)} USD)`);
  let n = 0, stopped = "";
  const inflight = new Set<Meter>();
  const work = async (item: (typeof todo)[number]) => {
    const { l, idx, clip } = item;
    const { kind, units } = clipUnits(clip);
    const heading = l.lesson.sections[idx]?.heading ?? "";
    const source = (clipSource(l.lesson, idx) ?? "").slice(0, 1800);
    const user = `Language code: ${l.lang.code} (${l.lang.locale}). Lesson: ${l.lesson.title} — grade ${l.lesson.classroom}, subject ${l.lesson.subject}.
Chapter: ${heading}
Chapter text (the lesson's source):
${source}

Clip units (i: narration | screen texts):
${units.map((u, i) => `${i}: ${u.say} | ${u.screen.join(" · ") || "-"}`).join("\n")}`;
    const k = `${l.id}:${idx}`;
    const base = { key: k, lessonId: l.id, sectionIndex: idx, lessonTitle: l.lesson.title, subject: l.lesson.subject, classroom: l.lesson.classroom, heading, kind, texts: units.map((u) => u.say), model: String(LESSON_ROUTER_MODELS[0]) };
    // the cost is accumulated at every paid call: a later failing call of the clip keeps the earlier calls' cost (also on the error record)
    const meter: Meter = { usd: 0, check: () => { if (audit.totalUsd + [...inflight].reduce((s, m) => s + m.usd, 0) >= opt.cap) throw new Error(`költségplafon (${opt.cap} USD)`); } };
    inflight.add(meter);
    try {
      try {
        const { text, model } = await ask(meter, key, user);
        base.model = model;
        const checked = checkAudit(parseJsonObject(text), units, l.lang.code);
        const repaired = await repairMarks(checked, units, l.lang.code, key, meter);
        await markFixes(checked.issues, l.lang.code, key, meter);
        audit.clips[k] = { ...base, marked: checked.marked, foreignUnits: checked.marked.filter(Boolean).length, issues: checked.issues, markProblems: repaired.problems, usd: round4(meter.usd) };
      } catch (error) {
        audit.clips[k] = { ...base, marked: [], foreignUnits: 0, issues: [], markProblems: [], usd: round4(meter.usd), error: error instanceof Error ? error.message : String(error) };
      }
      audit.totalUsd = round4(audit.totalUsd + meter.usd);
    } finally { inflight.delete(meter); }
    n++;
    // Codex #882: every finished clip is paid work — saved at once, an interrupted run never pays for it again.
    save();
    if (n % 10 === 0) { console.log(`[audit] ${n}/${todo.length} — ${audit.totalUsd.toFixed(3)} USD`); }
  };
  const queue = [...todo];
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (queue.length) {
      // the slot is reserved synchronously (before the first await): `--max` and the cap count the clips already running
      if (n + inflight.size >= opt.max) { stopped = `--max ${opt.max}`; return; }
      // reserve the worst seen clip cost (min 0.02 USD) for this clip and every clip already running
      const worst = Math.max(0.02, ...Object.values(audit.clips).map((c) => c.usd));
      const running = [...inflight].reduce((s, m) => s + m.usd, 0);
      if (audit.totalUsd + running + worst * (inflight.size + 1) > opt.cap) { stopped = `költségplafon (${opt.cap} USD)`; return; }
      await work(queue.shift()!);
    }
  }));
  save();
  const clips = Object.values(audit.clips);
  console.log(`[audit] vége: ${clips.length} kisfilm, idegen szegmenses ${clips.filter((c) => c.foreignUnits).length}, hibás vizsgálat ${clips.filter((c) => c.error).length}, ${gateSummary()}, ${audit.totalUsd.toFixed(3)} USD${stopped ? `, megállt: ${stopped}` : ""}`);
  process.exit(0);
}

if (process.argv[1] && /kisfilm-nyelvi-audit\.mts$/.test(process.argv[1].replace(/\\/g, "/"))) void main().catch((error) => { console.error("[audit] hiba:", error instanceof Error ? error.message : String(error)); process.exit(1); });

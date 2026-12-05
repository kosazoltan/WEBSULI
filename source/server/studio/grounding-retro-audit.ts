import { checkCoverageGate, SUPPORTING_THRESHOLD, type MapConcept } from "./coverage";
import { groundingReport } from "./grounding";
import { lessonSchema, type Lesson } from "../../shared/lesson-schema";
import { checkLessonArc } from "../../shared/lesson-arc";
import { experienceProblems } from "../../shared/lesson-experience-validation";
import { verifyLessonSkillBank } from "../../shared/lesson-skill-checks";
import { DEFAULT_REWARD_POLICY } from "../../shared/reward-policy";

/**
 * GROUNDING-RETRO-AUDIT (docs/specs/2026-12-05-grounding-retro-audit.md).
 *
 * The coverage gate learned to bind a concept label to the block's own text on 2026-09-06 (#196), but lessons published
 * before that were never measured again — the 2dc12886 lesson taught grade-4 arithmetic under grade-7 geometry labels and
 * stayed live for three months. This module re-runs TODAY's deterministic gates (imported, never copied) on every published
 * lesson against its own map. No model call, no write: the loader opens a READ ONLY transaction and always rolls back.
 */

export type AuditQuery = (text: string, params?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>;

export type LessonAuditInput = {
  lessonId: string;
  htmlFileId: string | null;
  fileTitle: string | null;
  fileClassroom: number | null;
  mapId: string;
  mapTitle: string | null;
  mapClassroom: number | null;
  mapSubject: string | null;
  publishedAt: string | null;
  views: number;
  attempts: number;
  concepts: MapConcept[];
  json: unknown;
  /** `lessons.coverage` — the snapshot stored at publish time (compared with today's measurement). */
  storedCoverage?: unknown;
  /** Live map concepts created/edited after the lesson was published (explains a coverage drift). */
  conceptsChangedAfterPublish?: number;
};

export const AUDIT_CATEGORIES = [
  "CIMKE_HAMIS",
  "CIMKE_RESZBEN",
  "FEDETTSEG",
  "EVFOLYAM_ELTERES",
  "KARTYA_EVFOLYAM",
  "SEMA_HIBA",
  "NINCS_BANK",
  "BANK_HIBA",
  "PROBA_KEVES_KERDES",
  "IV_HIBA",
] as const;
export type AuditCategory = (typeof AUDIT_CATEGORIES)[number];

/** Categories that today's publishing gate (or the grade check) would refuse outright. */
const FAIL_CATEGORIES = new Set<AuditCategory>(["CIMKE_HAMIS", "CIMKE_RESZBEN", "FEDETTSEG", "EVFOLYAM_ELTERES"]);

/** Below this share of grounded labels the lesson did not work from its source at all (the 2dc12886 pattern). */
export const FALSE_LABEL_RATIO = 0.5;

export type SectionQuestions = { index: number; heading: string; probaEnabled: boolean; checks: number; bankQuiz: number; low: boolean };

export type LessonAuditRow = {
  lessonId: string;
  htmlFileId: string | null;
  title: string;
  subject: string | null;
  lessonClassroom: number | null;
  fileClassroom: number | null;
  mapId: string;
  mapTitle: string | null;
  mapClassroom: number | null;
  mapSubject: string | null;
  publishedAt: string | null;
  views: number;
  attempts: number;
  verdict: "pass" | "report" | "fail";
  categories: AuditCategory[];
  reasons: string[];
  schemaOk: boolean;
  gate: { ok: boolean; reasons: string[]; missingCore: number; unknownIds: number; coreRatio: number | null; supportingRatio: number | null };
  grounding: { measurable: number; ungrounded: number; ratio: number | null; sample: string[] };
  sectionQuestions: SectionQuestions[];
  hasBank: boolean;
  bankProblems: number;
  bankSample: string[];
  storedCoverage: { core: number | null; supporting: number | null } | null;
  conceptsChangedAfterPublish: number;
  gradeMismatch: { lessonVsMap: number | null; fileVsLesson: number | null };
  severity: number;
};

const asNumber = (v: unknown): number | null => (v === null || v === undefined || v === "" || Number.isNaN(Number(v)) ? null : Number(v));
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Loads every published lesson with its map, live concepts, views and attempts — strictly read-only. */
export async function loadPublishedLessons(query: AuditQuery): Promise<LessonAuditInput[]> {
  await query("BEGIN TRANSACTION READ ONLY");
  try {
    const { rows } = await query(
      `SELECT l.id AS lesson_id, l.html_file_id, f.title AS file_title, f.classroom AS file_classroom, l.map_id,
              m.title AS map_title, m.classroom AS map_classroom, m.subject AS map_subject, l.published_at, l.json, l.coverage,
              (SELECT count(*) FROM material_views v WHERE v.material_id = l.html_file_id) AS views,
              (SELECT count(*) FROM lesson_attempts a WHERE a.lesson_id = l.id) AS attempts
         FROM lessons l
         LEFT JOIN html_files f ON f.id = l.html_file_id
         LEFT JOIN knowledge_maps m ON m.id = l.map_id
        WHERE l.published_at IS NOT NULL
        ORDER BY l.published_at`,
    );
    const mapIds = [...new Set(rows.map((r) => String(r.map_id)))];
    const conceptRows = mapIds.length
      ? (await query(
          `SELECT id, map_id, local_id, exam_weight, term, definition, quote, created_at, updated_at
             FROM km_concepts
            WHERE map_id = ANY($1) AND review_state <> 'rejected'`,
          [mapIds],
        )).rows
      : [];
    const byMap = new Map<string, MapConcept[]>();
    const touched = new Map<string, number[]>();
    const time = (v: unknown) => (v instanceof Date ? v.getTime() : v == null ? NaN : Date.parse(String(v)));
    for (const c of conceptRows) {
      const t = Math.max(time(c.created_at), time(c.updated_at));
      if (!Number.isNaN(t)) touched.set(String(c.map_id), [...(touched.get(String(c.map_id)) ?? []), t]);
      const list = byMap.get(String(c.map_id)) ?? [];
      list.push({
        id: String(c.id),
        localId: String(c.local_id),
        examWeight: String(c.exam_weight) as MapConcept["examWeight"],
        term: typeof c.term === "string" ? c.term : undefined,
        definition: typeof c.definition === "string" ? c.definition : undefined,
        quote: typeof c.quote === "string" ? c.quote : undefined,
      });
      byMap.set(String(c.map_id), list);
    }
    // Same ordering as the repair path's loadSource (structured-improvement.ts).
    for (const list of byMap.values()) list.sort((a, b) => a.localId.localeCompare(b.localId));
    return rows.map((r) => {
      const published = time(r.published_at);
      return {
      lessonId: String(r.lesson_id),
      htmlFileId: r.html_file_id == null ? null : String(r.html_file_id),
      fileTitle: r.file_title == null ? null : String(r.file_title),
      fileClassroom: asNumber(r.file_classroom),
      mapId: String(r.map_id),
      mapTitle: r.map_title == null ? null : String(r.map_title),
      mapClassroom: asNumber(r.map_classroom),
      mapSubject: r.map_subject == null ? null : String(r.map_subject),
      publishedAt: r.published_at instanceof Date ? r.published_at.toISOString() : r.published_at == null ? null : String(r.published_at),
      views: asNumber(r.views) ?? 0,
      attempts: asNumber(r.attempts) ?? 0,
      concepts: byMap.get(String(r.map_id)) ?? [],
      json: r.json,
      storedCoverage: r.coverage ?? null,
      conceptsChangedAfterPublish: Number.isNaN(published) ? 0 : (touched.get(String(r.map_id)) ?? []).filter((t) => t > published).length,
    };
    });
  } finally {
    await query("ROLLBACK");
  }
}

/** Runs today's deterministic gates on one lesson. Never throws on malformed stored JSON — that is itself a finding. */
export function auditLesson(input: LessonAuditInput): LessonAuditRow {
  const raw = isObject(input.json) ? input.json : {};
  const parsed = lessonSchema.safeParse(input.json);
  const hasSections = Array.isArray(raw.sections) && raw.sections.every((s) => isObject(s) && Array.isArray(s.blocks));
  // A stored lesson that today's schema rejects is still measured when its shape allows (old lessons predate new fields).
  const lesson: Lesson | null = parsed.success ? parsed.data : hasSections ? (raw as unknown as Lesson) : null;
  const categories = new Set<AuditCategory>();
  const reasons: string[] = [];
  if (!parsed.success) {
    categories.add("SEMA_HIBA");
    reasons.push(`A mai séma nem fogadja el (${parsed.error.issues.length} lelet): ${parsed.error.issues.slice(0, 2).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  }

  const lessonClassroom = asNumber(raw.classroom);
  const subject = typeof raw.subject === "string" ? raw.subject : null;
  const title = (typeof raw.title === "string" && raw.title) || input.fileTitle || input.lessonId;

  let gate: LessonAuditRow["gate"] = { ok: false, reasons: ["A lecke JSON-ja nem mérhető (nincs fejezet/blokk)."], missingCore: 0, unknownIds: 0, coreRatio: null, supportingRatio: null };
  let grounding: LessonAuditRow["grounding"] = { measurable: 0, ungrounded: 0, ratio: null, sample: [] };
  let sectionQuestions: SectionQuestions[] = [];
  let bankProblems = 0;
  let bankSample: string[] = [];
  const hasBank = isObject(raw.experience);

  if (lesson) {
    const safe = <T,>(fn: () => T, fallback: T, label: string): T => {
      try { return fn(); } catch (err) { reasons.push(`${label} nem futott: ${(err as Error).message.slice(0, 120)}`); return fallback; }
    };
    const cov = safe(() => checkCoverageGate(lesson, input.concepts), null, "checkCoverageGate");
    if (cov) {
      gate = {
        ok: cov.ok,
        reasons: cov.reasons,
        missingCore: cov.missingCore.length,
        unknownIds: cov.unknownIds.length,
        coreRatio: cov.coverage.core.ratio,
        supportingRatio: cov.coverage.supporting.ratio,
      };
      if (input.concepts.length === 0 || cov.missingCore.length > 0 || cov.unknownIds.length > 0 || cov.coverage.supporting.ratio < SUPPORTING_THRESHOLD) {
        categories.add("FEDETTSEG");
      }
      // Same call shape as checkCoverageGate, to read the measurable count it does not return.
      const blocks = lesson.sections.flatMap((s) => s.blocks as unknown as Array<Record<string, unknown>>);
      const sectionOf = lesson.sections.flatMap((s, i) => s.blocks.map(() => i));
      const report = safe(() => groundingReport(blocks, input.concepts, sectionOf), null, "groundingReport");
      if (report) {
        const ratio = report.measurable === 0 ? null : (report.measurable - report.ungrounded.length) / report.measurable;
        grounding = {
          measurable: report.measurable,
          ungrounded: report.ungrounded.length,
          ratio,
          sample: report.ungrounded.slice(0, 3).map((u) => `${u.conceptId} „${u.term}” ← ${u.kind}: ${u.excerpt.slice(0, 60)}`),
        };
        if (report.ungrounded.length > 0) categories.add(ratio !== null && ratio < FALSE_LABEL_RATIO ? "CIMKE_HAMIS" : "CIMKE_RESZBEN");
      }
      reasons.push(...cov.reasons);
    }

    const min = DEFAULT_REWARD_POLICY.minCorrectForCoupon;
    const quiz = hasBank && Array.isArray((raw.experience as Record<string, unknown>).quiz) ? ((raw.experience as Record<string, unknown>).quiz as unknown[]) : [];
    sectionQuestions = lesson.sections.map((s, index) => {
      const checks = s.blocks.filter((b) => b.kind === "check").length;
      const bankQuiz = quiz.filter((q) => isObject(q) && q.sectionIndex === index).length;
      const probaEnabled = s.probaEnabled !== false;
      return { index, heading: String(s.heading ?? ""), probaEnabled, checks, bankQuiz, low: checks + bankQuiz < min };
    });
    if (sectionQuestions.some((s) => s.probaEnabled && s.checks > 0 && s.checks < min)) categories.add("PROBA_KEVES_KERDES");

    const arc = safe(() => checkLessonArc(lesson), null, "checkLessonArc");
    if (arc && arc.findings.some((f) => f.code !== "proba_unreachable")) categories.add("IV_HIBA");

    if (!hasBank) {
      categories.add("NINCS_BANK");
    } else {
      const exp = safe(() => experienceProblems(lesson), [] as string[], "experienceProblems");
      const skill = safe(() => verifyLessonSkillBank(lesson.experience ?? raw.experience, lesson.subject, lesson.sections), null, "verifyLessonSkillBank");
      const all = [...new Set([...exp, ...(skill?.problems ?? [])])];
      bankProblems = all.length;
      bankSample = all.slice(0, 3).map((p) => p.slice(0, 200));
      if (bankProblems > 0) categories.add("BANK_HIBA");
    }
  }

  const lessonVsMap = lessonClassroom !== null && input.mapClassroom !== null ? lessonClassroom - input.mapClassroom : null;
  const fileVsLesson = lessonClassroom !== null && input.fileClassroom !== null ? input.fileClassroom - lessonClassroom : null;
  if (lessonVsMap !== null && lessonVsMap !== 0) {
    categories.add("EVFOLYAM_ELTERES");
    reasons.push(`Évfolyam: lecke ${lessonClassroom}, térkép ${input.mapClassroom}.`);
  }
  if (fileVsLesson !== null && fileVsLesson !== 0) {
    // Card 0 is the "Programozási alapismeretek" shelf (shared/classrooms.ts) — a placement, not necessarily a wrong grade.
    categories.add("KARTYA_EVFOLYAM");
    reasons.push(`A fájlkártya évfolyama ${input.fileClassroom}, a leckéé ${lessonClassroom}${input.fileClassroom === 0 ? " (0 = programozási polc)" : ""}.`);
  }
  const sc = isObject(input.storedCoverage) ? input.storedCoverage : null;
  const ratioOf = (v: unknown) => (isObject(v) ? asNumber(v.ratio) : null);
  const storedCoverage = sc ? { core: ratioOf(sc.core), supporting: ratioOf(sc.supporting) } : null;
  if (categories.has("FEDETTSEG") && input.concepts.length > 0) {
    const drift = input.conceptsChangedAfterPublish ?? 0;
    // Today's gate counts the WHOLE map; a stored 100% with an unchanged map means the lesson was built from a narrowed part.
    reasons.unshift(drift > 0
      ? `Fedettség: a térkép ${drift} fogalma a publikálás után változott/került be.`
      : storedCoverage?.core === 1 ? "Fedettség: publikáláskor 100% volt, a térkép azóta nem változott → a lecke a térkép szűkített részéből készült (kézi átnézés)." : "Fedettség: a publikáláskori pillanatkép sem volt teljes.");
  }

  const ordered = AUDIT_CATEGORIES.filter((c) => categories.has(c));
  const verdict: LessonAuditRow["verdict"] = !lesson || ordered.some((c) => FAIL_CATEGORIES.has(c)) || !gate.ok ? "fail" : ordered.length ? "report" : "pass";
  const severity =
    (ordered.includes("CIMKE_HAMIS") ? 100 : 0) +
    (ordered.includes("EVFOLYAM_ELTERES") ? 40 + 5 * Math.abs(lessonVsMap ?? 0) : 0) +
    (ordered.includes("KARTYA_EVFOLYAM") ? (input.fileClassroom === 0 ? 2 : 8) : 0) +
    (ordered.includes("CIMKE_RESZBEN") ? 20 + 30 * (1 - (grounding.ratio ?? 1)) : 0) +
    (ordered.includes("FEDETTSEG") ? 15 + Math.min(20, gate.missingCore + 2 * gate.unknownIds) : 0) +
    (!lesson ? 60 : 0) +
    (ordered.includes("NINCS_BANK") ? 3 : 0) +
    (ordered.includes("BANK_HIBA") ? 2 : 0) +
    (ordered.includes("PROBA_KEVES_KERDES") ? 1 : 0) +
    Math.log10(1 + input.views) * 5;

  return {
    lessonId: input.lessonId,
    htmlFileId: input.htmlFileId,
    title,
    subject,
    lessonClassroom,
    fileClassroom: input.fileClassroom,
    mapId: input.mapId,
    mapTitle: input.mapTitle,
    mapClassroom: input.mapClassroom,
    mapSubject: input.mapSubject,
    publishedAt: input.publishedAt,
    views: input.views,
    attempts: input.attempts,
    verdict,
    categories: ordered,
    reasons,
    schemaOk: parsed.success,
    gate,
    grounding,
    sectionQuestions,
    hasBank,
    bankProblems,
    bankSample,
    storedCoverage,
    conceptsChangedAfterPublish: input.conceptsChangedAfterPublish ?? 0,
    gradeMismatch: { lessonVsMap, fileVsLesson },
    severity: Math.round(severity * 10) / 10,
  };
}

export type AuditSummary = {
  total: number;
  verdicts: Record<LessonAuditRow["verdict"], number>;
  categories: Record<AuditCategory, number>;
  /** Views on lessons per category — the exposure of each failure kind. */
  categoryViews: Record<AuditCategory, number>;
  measuredRatio: { lessonsWithLabels: number; medianRatio: number | null };
  /** Lessons with at least one chapter under 5 questions (lesson `check` + bank quiz) — informational. */
  lowQuestionLessons: number;
  worst: LessonAuditRow[];
};

export function summarizeAudit(rows: LessonAuditRow[], top = 20): AuditSummary {
  const categories = Object.fromEntries(AUDIT_CATEGORIES.map((c) => [c, 0])) as Record<AuditCategory, number>;
  const categoryViews = Object.fromEntries(AUDIT_CATEGORIES.map((c) => [c, 0])) as Record<AuditCategory, number>;
  const verdicts = { pass: 0, report: 0, fail: 0 };
  for (const r of rows) {
    verdicts[r.verdict] += 1;
    for (const c of r.categories) { categories[c] += 1; categoryViews[c] += r.views; }
  }
  const ratios = rows.map((r) => r.grounding.ratio).filter((x): x is number => x !== null).sort((a, b) => a - b);
  return {
    total: rows.length,
    verdicts,
    categories,
    categoryViews,
    lowQuestionLessons: rows.filter((r) => r.sectionQuestions.some((q) => q.low)).length,
    measuredRatio: { lessonsWithLabels: ratios.length, medianRatio: ratios.length ? ratios[Math.floor(ratios.length / 2)] : null },
    worst: [...rows].filter((r) => r.verdict !== "pass").sort((a, b) => b.severity - a.severity || b.views - a.views).slice(0, top),
  };
}

const CATEGORY_LABEL: Record<AuditCategory, string> = {
  CIMKE_HAMIS: "a címkék többségét a szöveg nem támasztja alá (Kristóf-típus)",
  CIMKE_RESZBEN: "van megalapozatlan címke (a mai kapu nem engedné ki)",
  FEDETTSEG: "hiányzó kulcsfogalom / kiegészítő < 90% / ismeretlen id / üres térkép",
  EVFOLYAM_ELTERES: "lecke ≠ térkép évfolyam",
  KARTYA_EVFOLYAM: "a fájlkártya évfolyama ≠ lecke (0 = programozási polc)",
  SEMA_HIBA: "a mai lecke-séma nem fogadja el",
  NINCS_BANK: "nincs gyakorlóbank (experience)",
  BANK_HIBA: "a gyakorlóbank mai ellenőrzése leletet ad",
  PROBA_KEVES_KERDES: "Próbás fejezet 1–4 kérdéssel",
  IV_HIBA: "tanítási ív lelet (sorrend/drill/összefoglaló)",
};

const CATEGORY_ACTION: Record<AuditCategory, string> = {
  CIMKE_HAMIS: "Elrejtés azonnal (0 USD), majd újragyártás a forrásból ÚJ gyártással (nem remake/from-map — a régi térkép évfolyamát örökli). 0 USD-s bankpótlás itt nem működik: a kapu a rossz címkén a modellhívás előtt megáll.",
  CIMKE_RESZBEN: "Kézi címkejavítás vagy strukturált leckejavítás (fizetős, kis kör) — a bankpótlás csak a címkék rendbetétele után fut át.",
  FEDETTSEG: "Nem hallucináció (a címkék megalapozottak): a mai kapu a TELJES térképet kéri, ezek a leckék a térkép szűkített részéből vagy a publikálás után bővült térképből készültek. Kézi átnézés; ha a hiányzó fogalom kell, leckejavítás (fizetős) — elrejtés nem indokolt.",
  EVFOLYAM_ELTERES: "A térkép évfolyama utólag nem javítható (STUDIO-TERKEP-EVFOLYAM-JAVITAS kell), utána újragyártás; addig kézi átnézés.",
  KARTYA_EVFOLYAM: "Kézi átnézés: 0-s (programozási polc) kártya szándékos lehet; egyébként a kártya vagy a térkép évfolyama rossz — kártyán javítás 0 USD, térképnél lásd fent.",
  SEMA_HIBA: "Régi formátum: a lejátszó még viszi; javítás csak következő leckejavításkor — tömeges teendő nem kell.",
  NINCS_BANK: "0 USD-s / olcsó bankpótlás (csak-bank javító út) — ha a címkék rendben vannak.",
  BANK_HIBA: "Csak-bank javító út (bankOnly, olcsó) a hibás tételekre — a címkék rendben, így itt működik; a leletek a JSON bankSample mezőjében.",
  PROBA_KEVES_KERDES: "0 USD determinisztikus: disableUnreachableProba (Próba ki) vagy bankpótlás kérdésekkel.",
  IV_HIBA: "Alacsony prioritás; következő leckejavításkor.",
};

const pct = (x: number | null) => (x === null ? "–" : `${Math.round(x * 100)}%`);
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** The ≤ 10 KB owner-facing summary (Hungarian). The full per-lesson data lives in eredmeny.json. */
export function renderSummaryMd(summary: AuditSummary, opts: { generatedAt: string; budgetBytes?: number }): string {
  const budget = opts.budgetBytes ?? 10 * 1024;
  const head = [
    "# GROUNDING-RETRO-AUDIT — összegző",
    "",
    `Futás: ${opts.generatedAt} · 0 USD (modellhívás nélkül) · csak olvasás (READ ONLY tranzakció, ROLLBACK) · a mai kód: checkCoverageGate + groundingReport + checkLessonArc + experienceProblems + verifyLessonSkillBank.`,
    "",
    `**Publikált leckék: ${summary.total}** · fail: **${summary.verdicts.fail}** · report: ${summary.verdicts.report} · pass: ${summary.verdicts.pass}` +
      ` · címkés leckék medián egyezési aránya: ${pct(summary.measuredRatio.medianRatio)} (${summary.measuredRatio.lessonsWithLabels} mérhető lecke)`,
    "",
    `Fejezet 5-nél kevesebb kérdéssel (lecke-check + bank-kvíz együtt): ${summary.lowQuestionLessons} leckében (tájékoztató; Próba-hibát csak a PROBA_KEVES_KERDES jelent).`,
    "",
    "## Kategóriák (egy lecke több kategóriában is lehet)",
    "",
    "| Kategória | Leckék | Megtekintés | Jelentés |",
    "|---|---:|---:|---|",
    ...AUDIT_CATEGORIES.map((c) => `| ${c} | ${summary.categories[c]} | ${summary.categoryViews[c]} | ${CATEGORY_LABEL[c]} |`),
    "",
    "## Javasolt teendő kategóriánként",
    "",
    ...AUDIT_CATEGORIES.filter((c) => summary.categories[c] > 0).map((c) => `- **${c}** (${summary.categories[c]}): ${CATEGORY_ACTION[c]}`),
    "",
    `## Legsúlyosabb ${summary.worst.length} eset`,
    "",
    "| # | Cím | Évf. (lecke/térkép/kártya) | Kategória | Mi a baj | Egyezés | Megt./kitölt. | Lecke |",
    "|---:|---|---|---|---|---:|---:|---|",
  ];
  const tail = ["", "Korlát: az évfolyam-ellenőrzés a tárolt mezőket veti össze (lecke/térkép/kártya); ha a térkép évfolyama maga rossz (2dc12886: térkép 4, tartalom 7–8.), azt csak a címke–szöveg egyezés (CIMKE_HAMIS) fogja meg.", "Részletek leckénként (okok, megalapozatlan címke-minták, fejezetenkénti kérdésszám): `eredmeny.json`."];
  let out = head.join("\n");
  const tailText = tail.join("\n");
  for (const [i, r] of summary.worst.entries()) {
    const line = `\n| ${i + 1} | ${cut(r.title.replace(/\|/g, "/"), 48)} | ${r.lessonClassroom ?? "–"}/${r.mapClassroom ?? "–"}/${r.fileClassroom ?? "–"} | ${r.categories.filter((c) => c !== "SEMA_HIBA" && c !== "IV_HIBA").join(", ")} | ${cut((r.reasons[0] ?? r.bankSample[0] ?? "").replace(/\|/g, "/").replace(/\s+/g, " "), 90)} | ${pct(r.grounding.ratio)} | ${r.views}/${r.attempts} | ${r.lessonId.slice(0, 8)} |`;
    if (Buffer.byteLength(out + line + tailText, "utf8") > budget) { out += "\n| … | (a 10 KB-os keret miatt levágva) | | | | | | |"; break; }
    out += line;
  }
  return `${out}${tailText}\n`;
}

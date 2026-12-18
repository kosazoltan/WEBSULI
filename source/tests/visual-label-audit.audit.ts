import { expect, test } from "@playwright/test";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { figureLabelAuditStatus, measureFigureLabels, type FigureLabelReport } from "./helpers/figure-label-geometry";

/**
 * HALMAZ-ABRA-FELIRAT-ATFEDES (docs/specs/2026-12-07-halmaz-abra-felirat.md): the live figure-label audit (config:
 * playwright.visual-audit.config.ts). Input: VISUAL_AUDIT_IN — the published lessons' animate blocks exported read-only from the
 * database; output: VISUAL_AUDIT_OUT/audit-<width>.jsonl (one line per figure) and, with VISUAL_AUDIT_SHOTS=1, a screenshot of every
 * defective figure in VISUAL_AUDIT_OUT/kepek. Every figure is rendered by the real lesson runtime, grade by grade (the grade picks
 * the lesson font), so the measured boxes are what a learner sees.
 */
type Item = { lesson_id: string; title: string; classroom: number | null; section_idx: number; block_idx: number; heading: string | null; anim_kind: string; params: Record<string, unknown>; caption: string | null };

const IN = process.env.VISUAL_AUDIT_IN;
const OUT = process.env.VISUAL_AUDIT_OUT ?? "test-results/visual-audit";
const SHOTS = process.env.VISUAL_AUDIT_SHOTS === "1";
const WIDTHS = (process.env.VISUAL_AUDIT_WIDTHS ?? "360,1366").split(",").map(Number);
const KINDS = process.env.VISUAL_AUDIT_KINDS?.split(",");
// Before/after evidence: these figures are photographed even when they are clean (a file of ids, one per line).
const SHOT_IDS = new Set(process.env.VISUAL_AUDIT_SHOT_IDS ? readFileSync(process.env.VISUAL_AUDIT_SHOT_IDS, "utf8").split(/\s+/).filter(Boolean) : []);
// A forgatható 3D-jelenet (WebGL-vászon) és a kivágott forráskép (bitkép) nem SVG-felirat — külön mérés tárgya.
const SKIP = new Set(["scene3d", "sourceImage"]);
const CHUNK = 40;
// A dokumentált szigorúbb illusztrációmérés (4,5:1) se futhasson véletlenül az alapértékkel.
const MIN_CONTRAST = Number(process.env.VISUAL_AUDIT_MIN_CONTRAST ?? 3);
if (!Number.isFinite(MIN_CONTRAST) || MIN_CONTRAST < 3 || MIN_CONTRAST > 21) {
  throw new Error("VISUAL_AUDIT_MIN_CONTRAST: 3 és 21 közötti kontrasztarány szükséges.");
}

const items: Item[] = IN ? (JSON.parse(readFileSync(IN, "utf8")) as Item[]).filter((i) => !SKIP.has(i.anim_kind) && (!KINDS || KINDS.includes(i.anim_kind))) : [];
const idOf = (i: Item) => `${i.lesson_id.slice(0, 8)}-s${i.section_idx}-b${i.block_idx}`;
const chunks: Item[][] = [];
for (const grade of [...new Set(items.map((i) => i.classroom ?? 7))].sort((a, b) => a - b)) {
  const ofGrade = items.filter((i) => (i.classroom ?? 7) === grade);
  for (let k = 0; k < ofGrade.length; k += CHUNK) chunks.push(ofGrade.slice(k, k + CHUNK));
}

for (const width of WIDTHS) {
  test(`ábra-felmérés ${width} px (${items.length} ábra)`, async ({ page }) => {
    if (!IN) throw new Error("VISUAL_AUDIT_IN: az élő ábra-export útvonala kötelező (a felmérő csak kézi futtatásra való).");
    mkdirSync(`${OUT}/kepek`, { recursive: true });
    const outFile = `${OUT}/audit-${width}.jsonl`;
    const missing: string[] = [];
    writeFileSync(outFile, "");
    await page.setViewportSize({ width, height: 2400 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const chunk of chunks) {
      await page.unroute("**/tmp/visual-audit.json");
      await page.route("**/tmp/visual-audit.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify({ classroom: chunk[0].classroom ?? 7, items: chunk.map((i) => ({ heading: i.heading, animKind: i.anim_kind, params: i.params, caption: i.caption ?? "" })) }) }));
      await page.goto("/__lesson-runtime-probe?visual-audit=1");
      await page.waitForFunction((n) => document.querySelectorAll('[data-testid^="lesson-section-"]').length === n, chunk.length, { timeout: 60_000 });
      await page.evaluate(() => document.fonts.ready);
      const reports: FigureLabelReport[] = await page.evaluate(measureFigureLabels, { minPx: 11, minContrast: MIN_CONTRAST });
      for (const r of reports) {
        const item = chunk[r.section];
        const id = idOf(item);
        const status = figureLabelAuditStatus(r);
        const defect = status !== "ok";
        if (status === "missing") missing.push(id);
        let shot: string | null = null;
        if ((defect && SHOTS) || SHOT_IDS.has(id)) {
          shot = `kepek/${id}-${width}.png`;
          const section = page.getByTestId(`lesson-section-${r.section}`);
          const target = r.rendered ? section.locator('[data-block="animate"]') : section;
          await target.screenshot({ path: `${OUT}/${shot}`, animations: "disabled" }).catch(() => { shot = null; });
        }
        appendFileSync(outFile, JSON.stringify({ id, lesson_id: item.lesson_id, title: item.title, classroom: item.classroom, section_idx: item.section_idx, block_idx: item.block_idx, heading: item.heading, anim_kind: item.anim_kind, viewport: width, defect, shot, ...r }) + "\n");
      }
    }
    expect(missing, `Nem rajzolódott ki minden ábra (${width} px)`).toEqual([]);
  });
}

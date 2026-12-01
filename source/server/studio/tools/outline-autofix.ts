import { OUTLINE_MAX_SECTIONS } from "../step-io";
import { OUTLINE_LIMITS } from "../step-io";
import { VISUAL_WORLD_IDS } from "../../../shared/lesson-visuals";

/**
 * Eszköz (2026-09-19): a tervkészítő vázlatának determinisztikus tisztítása a séma- és
 * fedettség-ellenőrzés ELŐTT, hogy formai hiba ne indítson új Opus-hívást.
 * Csak elhagy, egyértelműsít és összevon; fogalmat vagy fejezetet nem talál ki.
 */

export type OutlineAutofixResult = { outline: unknown; fixes: string[] };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const isStrArr = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === "string");
const key = (s: string) => s.normalize("NFC").trim().toLocaleLowerCase("hu");

/**
 * Spec 2026-11-18-tananyag-gyartas-minoseg (S1b / SK1): a terv forrás-vizuális hivatkozásainak determinisztikus tisztítása a séma ELŐTT.
 * `visualIds`: a térkép vizuális leltárának azonosítói. A fejezetek `sourceVisualIds` mezőjéből a nem létező / ismétlődő azonosító, a
 * `skippedVisuals` listából a nem létező azonosítójú vagy hibás alakú kihagyás törlődik; üres leltárnál mindkét mező eltűnik (a terv a
 * leltár előtti alakú). Az ok érvényességét NEM ez, hanem a forrás-fedettségi kapu ítéli meg.
 */
export function autofixOutlineVisuals(raw: unknown, visualIds: ReadonlySet<string>): OutlineAutofixResult {
  if (!isObj(raw) || !Array.isArray(raw.sections)) return { outline: raw, fixes: [] };
  const fixes: string[] = [];
  const outline = structuredClone(raw);
  for (const [i, section] of (outline.sections as unknown[]).entries()) {
    if (!isObj(section) || section.sourceVisualIds === undefined) continue;
    const given = Array.isArray(section.sourceVisualIds) ? section.sourceVisualIds as unknown[] : [];
    const kept = [...new Set(given.filter((v): v is string => typeof v === "string" && visualIds.has(v)))];
    if (kept.length !== given.length || !Array.isArray(section.sourceVisualIds)) fixes.push(`fejezet ${i + 1}: nem létező / ismétlődő forrás-vizuális azonosító elhagyva`);
    if (kept.length) section.sourceVisualIds = kept; else delete section.sourceVisualIds;
  }
  if (outline.skippedVisuals !== undefined) {
    const given = Array.isArray(outline.skippedVisuals) ? outline.skippedVisuals as unknown[] : [];
    const kept = given.filter((s) => isObj(s) && typeof s.id === "string" && typeof s.reason === "string" && visualIds.has(s.id)
      && (s.duplicateOf === undefined || typeof s.duplicateOf === "string"));
    if (kept.length !== given.length || !Array.isArray(outline.skippedVisuals)) fixes.push("nem létező azonosítójú vagy hibás alakú forrás-vizuális kihagyás elhagyva");
    if (kept.length) outline.skippedVisuals = kept; else delete outline.skippedVisuals;
  }
  return { outline, fixes };
}

/**
 * P-029 S4b (docs/specs/2026-12-01-p029-s4b-javitokor-megelozes.md): a terv `visual.world` mezője zárt lista (`VISUAL_WORLD_IDS`). A listán
 * kívüli (vagy hibás alakú) érték a séma ELŐTT a javasolt világra cserélődik; javaslat nélkül (az egyfutásos motor nem javasol világot
 * és a mezőt nem olvassa) a kéretlen `visual` mező elhagyódik — javító forduló helyett.
 */
export function autofixOutlineWorld(raw: unknown, suggested?: string): OutlineAutofixResult {
  if (!isObj(raw) || raw.visual === undefined) return { outline: raw, fixes: [] };
  const world = isObj(raw.visual) ? raw.visual.world : undefined;
  if (typeof world === "string" && (VISUAL_WORLD_IDS as readonly string[]).includes(world)) return { outline: raw, fixes: [] };
  const outline = structuredClone(raw);
  const given = typeof world === "string" ? `„${world.slice(0, 60)}”` : "hibás alakú";
  if (suggested !== undefined && (VISUAL_WORLD_IDS as readonly string[]).includes(suggested)) {
    outline.visual = { world: suggested };
    return { outline, fixes: [`listán kívüli vizuális világ (${given}) → ${suggested}`] };
  }
  delete outline.visual;
  return { outline, fixes: [`listán kívüli vizuális világ (${given}) elhagyva`] };
}

export function autofixOutline(raw: unknown, concepts: ReadonlyArray<{ localId: string }>, maxSections = OUTLINE_MAX_SECTIONS): OutlineAutofixResult {
  if (!isObj(raw) || !Array.isArray(raw.sections)) return { outline: raw, fixes: [] };
  const known = new Set(concepts.map(c => c.localId));
  const fixes: string[] = [];
  const outline = structuredClone(raw);
  const sections: Obj[] = [];
  for (const [i, section] of (outline.sections as unknown[]).entries()) {
    if (!isObj(section)) continue;
    if (isStrArr(section.conceptIds)) {
      const kept = [...new Set(section.conceptIds.filter(id => known.has(id)))];
      if (kept.length !== section.conceptIds.length) {
        if (!kept.length) { fixes.push(`fejezet ${i + 1}: csak ismeretlen fogalom, elhagyva`); continue; }
        fixes.push(`fejezet ${i + 1}: ismeretlen/ismétlődő fogalom-azonosító elhagyva`);
        section.conceptIds = kept;
      }
    }
    if (isStrArr(section.animationSuggestions)) {
      const original = section.animationSuggestions;
      const clipped = original.map(s => s.trim()).filter(Boolean).map(s => (s.length > OUTLINE_LIMITS.animationSuggestion ? s.slice(0, OUTLINE_LIMITS.animationSuggestion - 3).trimEnd() + "…" : s));
      if (clipped.length !== original.length || clipped.some((s, n) => s !== original[n])) {
        section.animationSuggestions = clipped; fixes.push(`fejezet ${i + 1}: ábra-javaslat rövidítve`);
      }
    }
    sections.push(section);
  }
  const headings = new Map<string, number>();
  for (const [i, section] of sections.entries()) {
    if (typeof section.heading !== "string") continue;
    const k = key(section.heading);
    const n = headings.get(k) ?? 0;
    headings.set(k, n + 1);
    if (n > 0) { section.heading = `${section.heading.trim()} (${n + 1})`; fixes.push(`fejezet ${i + 1}: ismétlődő cím egyértelműsítve`); }
  }
  if (sections.length > maxSections) {
    const last = sections[maxSections - 1];
    for (const extra of sections.slice(maxSections)) {
      last.conceptIds = [...new Set([...(isStrArr(last.conceptIds) ? last.conceptIds : []), ...(isStrArr(extra.conceptIds) ? extra.conceptIds : [])])];
      last.plannedBlocks = [...(isStrArr(last.plannedBlocks) ? last.plannedBlocks : []), ...(isStrArr(extra.plannedBlocks) ? extra.plannedBlocks : [])];
      last.animationSuggestions = [...(isStrArr(last.animationSuggestions) ? last.animationSuggestions : []), ...(isStrArr(extra.animationSuggestions) ? extra.animationSuggestions : [])].slice(0, 4);
      // S1b: a beolvasztott fejezet forrás-vizuális tételei nem vesznek el.
      if (isStrArr(last.sourceVisualIds) || isStrArr(extra.sourceVisualIds)) last.sourceVisualIds = [...new Set([...(isStrArr(last.sourceVisualIds) ? last.sourceVisualIds : []), ...(isStrArr(extra.sourceVisualIds) ? extra.sourceVisualIds : [])])];
    }
    fixes.push(`${sections.length - maxSections} fejezet a(z) ${maxSections}. fejezetbe olvasztva`);
    sections.length = maxSections;
  }
  outline.sections = sections;
  if (Array.isArray(outline.misconceptions)) {
    const kept = (outline.misconceptions as unknown[]).filter(m => isObj(m) && typeof m.conceptId === "string" && known.has(m.conceptId));
    if (kept.length !== outline.misconceptions.length) { fixes.push("tévhit ismeretlen fogalommal elhagyva"); outline.misconceptions = kept; }
  }
  return { outline, fixes };
}

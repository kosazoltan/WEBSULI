/**
 * P-030-FAJTA-EGYHANGU (docs/specs/2026-11-30-p030-fajta-egyhangu.md): célzott ábrafajta-javítás. Ha egy fajta a lecke saját ábráinak
 * több mint 40%-a, EGY javító forduló csak a túlreprezentált, kijelölt ábrák újrarajzolását kéri a következő illő fajtával — nem a
 * lecke újragenerálását. A program csak a kért blokk cseréjét (`replace`) és csak megengedett, a túlreprezentálttól eltérő fajtát fogad
 * el; az illesztés a szokásos ábrafolt-ellenőrzésen megy (a hívó `fit`-je: applyVisualPatch + séma + checkAnimatorResult).
 */
import type { Lesson } from "../../shared/lesson-schema";
import { kindRebalanceTargets, type KindRebalanceTarget, type VisualKindPlan } from "../../shared/visual-kind-plan";

export const KIND_REBALANCE_STATION = "ábrafajta-arány";

export type KindRebalanceResult = { lesson: Lesson; targets: number; replaced: number; failure?: string };

/** A javító kérés: a kijelölt ábrák (fejezet index, blokk i, mostani és kért fajta) és az aktuális blokksor. */
export function buildKindRebalanceRequest(lesson: Lesson, targets: ReadonlyArray<KindRebalanceTarget>): string {
  return [
    `A PROGRAM ELLENŐRZÉSE (${KIND_REBALANCE_STATION}): a lecke saját ábráinak több mint 40%-a egyetlen fajta — a változatosság célja legfeljebb 40%.`,
    "Rajzold újra CSAK az alábbi ábrákat a megadott fajtával (ha az a fejezet tartalmát nem mutatja meg, a zárójeles tartalékkal), ugyanarra a tartalomra, a 4. állomás szabályai és paraméteralakjai szerint:",
    ...targets.map((t) => `- ${t.section + 1}. fejezet (index ${t.section}), blokk i=${t.block}: most „${t.from}” → kért fajta „${t.to}”${t.alternatives.length ? ` (tartalék: ${t.alternatives.join(", ")})` : ""}`),
    "Minden ábrát \"replace\": <i> alakban adj vissza (a fenti i). Más ábra és más blokk nem változhat; a nem kért cserét és a régi fajtát a program elhagyja.",
    "A lecke fejezetei és blokkjai sorszámmal (ADAT):",
    JSON.stringify(lesson.sections.map((sec, index) => ({ index, heading: sec.heading, blocks: sec.blocks.map((b, i) => ({ i, kind: b.kind, ...(b.kind === "animate" ? { animKind: b.animKind, caption: b.caption } : {}), ...("coversConceptIds" in b ? { coversConceptIds: b.coversConceptIds } : {}) })) }))),
    "Válaszolj kizárólag az ábrafolt JSON-jával: { \"sections\": [ { \"index\": 0, \"visuals\": [ { \"replace\": 4, \"animKind\": \"…\", \"params\": { }, \"caption\": \"…\", \"coversConceptIds\": [\"…\"] } ] } ] }",
  ].join("\n");
}

/**
 * A válaszból csak a kért cserék maradnak: `replace` = egy cél blokkja, a fajta a cél kért fajtája vagy tartaléka (nem a régi).
 * `null`: nem ábrafolt alakú válasz; üres folt: nincs elfogadható csere.
 */
export function onlyTargetedReplacements(json: unknown, targets: ReadonlyArray<KindRebalanceTarget>): { sections: Array<{ index: number; visuals: unknown[] }> } | null {
  if (!json || typeof json !== "object" || !Array.isArray((json as { sections?: unknown }).sections)) return null;
  const sections: Array<{ index: number; visuals: unknown[] }> = [];
  for (const raw of (json as { sections: unknown[] }).sections) {
    if (!raw || typeof raw !== "object") continue;
    const index = (raw as { index?: unknown }).index;
    const visuals = (raw as { visuals?: unknown }).visuals;
    if (typeof index !== "number" || !Array.isArray(visuals)) continue;
    const seen = new Set<number>();
    const kept = visuals.filter((v) => {
      if (!v || typeof v !== "object") return false;
      const { replace, after, animKind } = v as { replace?: unknown; after?: unknown; animKind?: unknown };
      if (after !== undefined || typeof replace !== "number" || typeof animKind !== "string" || seen.has(replace)) return false;
      const target = targets.find((t) => t.section === index && t.block === replace);
      if (!target || animKind === target.from || ![target.to, ...target.alternatives].includes(animKind)) return false;
      seen.add(replace);
      return true;
    });
    if (kept.length) sections.push({ index, visuals: kept });
  }
  return { sections };
}

/**
 * Egy célzott javító forduló. Nincs cél → nincs hívás. Levágott / nem JSON / nem illeszthető válasz → az eredeti lecke marad
 * (`failure`), a fajta-arány jelzés a hívónál megmarad.
 */
export async function rebalanceVisualKinds(args: {
  lesson: Lesson;
  plan: VisualKindPlan | null;
  sourceIds?: ReadonlySet<string>;
  send: (request: string) => Promise<{ text: string; truncated?: boolean }>;
  parse: (text: string) => unknown;
  fit: (base: Lesson, json: unknown) => Lesson | null;
}): Promise<KindRebalanceResult> {
  const targets = kindRebalanceTargets(args.lesson, args.plan, args.sourceIds);
  if (!targets.length) return { lesson: args.lesson, targets: 0, replaced: 0 };
  const reply = await args.send(buildKindRebalanceRequest(args.lesson, targets));
  if (reply.truncated) return { lesson: args.lesson, targets: targets.length, replaced: 0, failure: "a válasz levágódott" };
  let json: unknown;
  try { json = args.parse(reply.text); } catch { json = null; }
  const restricted = onlyTargetedReplacements(json, targets);
  const replaced = restricted ? restricted.sections.reduce((n, s) => n + s.visuals.length, 0) : 0;
  if (!restricted || !replaced) return { lesson: args.lesson, targets: targets.length, replaced: 0, failure: "nincs elfogadható csere" };
  const fitted = args.fit(args.lesson, restricted);
  if (!fitted) return { lesson: args.lesson, targets: targets.length, replaced: 0, failure: "a folt nem illeszthető" };
  // A ténylegesen lecserélt célok (az illesztő a hibás ábrát elhagyhatja — ott a régi marad).
  const changed = targets.filter((t) => { const b = fitted.sections[t.section]?.blocks[t.block]; return b?.kind === "animate" && b.animKind !== t.from; }).length;
  return { lesson: fitted, targets: targets.length, replaced: changed };
}

import type { OwnerRequestView } from "@shared/owner-instruction";

/**
 * GYARTAS-KEZDO-KERES (docs/specs/2026-12-02-gyartas-kezdo-keres.md): the step card shows that the production received the
 * owner's request — its deterministic brief (goals, emphasis, things to avoid, grade, style) — and, after review, the
 * reviewer's verdict on whether it was fulfilled.
 */
export function OwnerRequestCard({ view }: { view: OwnerRequestView }) {
  const { brief, check } = view;
  const rows: Array<[string, string]> = [
    ...brief.goals.map((g): [string, string] => ["Cél", g]),
    ...brief.emphasis.map((e): [string, string] => ["Hangsúly", e]),
    ...brief.avoid.map((a): [string, string] => ["Kerülendő", a]),
    ...(brief.grade !== undefined ? [["Évfolyam", `${brief.grade}. osztály`] as [string, string]] : []),
    ...(brief.style.length ? [["Stílus", brief.style.join(", ")] as [string, string]] : []),
  ];
  return (
    <div className="rounded-md border border-sky-200 bg-sky-50/60 p-2 text-xs space-y-1" data-testid="one-step-owner-request">
      <p className="font-medium">A kérésed átvéve — minden gyártási lépés (terv, tananyag, ábrák, gyakorlóbank, lektor) megkapja:</p>
      <ul className="list-disc pl-4 space-y-0.5">
        {rows.map(([label, value], i) => <li key={i}><span className="font-medium">{label}:</span> {value}</li>)}
      </ul>
      {check && (
        <p data-testid="one-step-owner-request-check" className={check.met ? "text-emerald-700" : "text-amber-700"}>
          {check.met ? "A lektor szerint a kérés teljesült ✔" : `A lektor szerint nem teljesült teljesen: ${check.unmet.join("; ") || "részletezés nélkül"}`}
        </p>
      )}
    </div>
  );
}

import { splitCostEstimate, type LessonSplitProposal } from "@shared/lesson-split";

const usd = (x: number) => `${x.toFixed(2).replace(".", ",")} USD`;

/**
 * GYARTAS-TOBB-LECKE (docs/specs/2026-12-02-gyartas-tobb-lecke.md): the step card proposes splitting a multi-lesson request — per
 * lesson a title and its own sub-request, the cost estimate (N × one lesson) — and nothing starts until the owner clicks: approve →
 * N separate productions with the same source, reject → one lesson with the original request.
 */
export function LessonSplitCard({ proposal, onApprove, onReject, pending }: {
  proposal: LessonSplitProposal; onApprove: () => void; onReject: () => void; pending: boolean;
}) {
  const n = proposal.items.length;
  const cost = splitCostEstimate(n);
  const one = splitCostEstimate(1);
  return (
    <div className="rounded-md border border-amber-300 bg-amber-50/60 p-3 text-sm space-y-2" data-testid="one-step-split">
      <p className="font-medium">A kérésed {n} külön leckét kér — jóváhagyod a bontást? Jóváhagyás nélkül nem indul gyártás.</p>
      {proposal.conditional && (
        <p className="text-xs text-amber-800" data-testid="one-step-split-conditional">
          A kérés feltételes („{proposal.reason}”) — a forrás ismeretében te döntöd el, kell-e a bontás.
        </p>
      )}
      {proposal.capped && <p className="text-xs text-amber-800">Egyszerre legfeljebb {n} lecke indítható — a többit külön kérd.</p>}
      <ol className="list-decimal pl-5 space-y-1">
        {proposal.items.map((item, i) => (
          <li key={i} data-testid="one-step-split-item">
            <span className="font-medium">{item.title}</span>
            <details className="text-xs text-muted-foreground">
              <summary>A lecke saját kérése</summary>
              <p className="whitespace-pre-wrap">{item.instructions}</p>
            </details>
          </li>
        ))}
      </ol>
      <p className="text-xs" data-testid="one-step-split-cost">
        Becsült költség: {n} × {usd(one.meanUsd)} ≈ {usd(cost.meanUsd)} (felső becslés: {usd(cost.p95Usd)}) — a mért élő átlag leckénként.
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="min-h-11 rounded-md bg-primary px-3 text-primary-foreground disabled:opacity-50" disabled={pending}
          onClick={onApprove} data-testid="one-step-split-approve">
          Jóváhagyom — {n} külön gyártás indul
        </button>
        <button type="button" className="min-h-11 rounded-md border px-3 disabled:opacity-50" disabled={pending}
          onClick={onReject} data-testid="one-step-split-reject">
          Nem, egy lecke készüljön
        </button>
      </div>
    </div>
  );
}

/** Előfizetés F14 (docs/specs/2026-12-27-elofizetes-f14-elesitesi-ellenorzo.md): mi hiányzik még a fizetés bekapcsolásához. */
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Circle, HelpCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ReadinessItem, ReadinessOwner, ReadinessView } from "@shared/billing-readiness";

const OWNER: Record<ReadinessOwner, string> = { te: "Te", konyvelo: "Könyvelő", ugyved: "Ügyvéd", fejlesztes: "Fejlesztés" };
const STATE = { kesz: { Icon: CheckCircle2, label: "Kész", tone: "text-emerald-700" }, teendo: { Icon: Circle, label: "Teendő", tone: "text-amber-700" }, ismeretlen: { Icon: HelpCircle, label: "Most nem ellenőrizhető", tone: "text-muted-foreground" } } as const;

function Row({ item }: { item: ReadinessItem }) {
  const { Icon, label, tone } = STATE[item.state];
  return (
    <li className="flex items-start gap-3 py-3 text-sm" data-testid={`readiness-${item.id}`} data-state={item.state}>
      <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${tone}`} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="font-medium"><span className="sr-only">{label}: </span>{item.title}{item.state !== "kesz" && <span className="ml-2 whitespace-nowrap rounded border px-1.5 py-0.5 text-xs font-normal">{OWNER[item.owner]}</span>}</p>
        <p className="break-words text-muted-foreground">{item.next}</p>
      </div>
    </li>
  );
}

export function BillingReadinessCard() {
  const { data, isLoading, isError, isFetching, refetch } = useQuery<ReadinessView>({ queryKey: ["/api/admin/billing-readiness"] });
  const items = data?.items ?? [], open = items.filter((i) => i.state !== "kesz"), done = items.filter((i) => i.state === "kesz");
  return (
    <section className="mb-3 space-y-3 rounded-lg border bg-card p-4 text-card-foreground" data-testid="readiness-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold">A fizetés bekapcsolásához</h3>
        {data && <Button type="button" variant="outline" size="sm" className="min-h-11" disabled={isFetching} onClick={() => void refetch()} data-testid="readiness-refresh">{isFetching ? "Ellenőrzés…" : "Újraellenőrzöm"}</Button>}
      </div>
      {isLoading ? <p className="text-sm">Betöltés…</p> : !data ? (
        <p role="alert" className="flex items-center gap-2 text-sm text-destructive">{isError && "Az ellenőrzőlista nem töltődött be."} <Button type="button" variant="outline" size="sm" className="min-h-11" onClick={() => void refetch()}>Újra</Button></p>
      ) : <>
        <p className="text-sm" data-testid="readiness-summary"><strong>{done.length} kész, {open.length} van hátra.</strong> {data.saleOpen ? "A szülők már előfizethetnek." : "Vásárolni most nem lehet."} {data.paywallOn ? "A fizetős tananyagok zárva vannak." : "Minden tananyag nyitva van."}</p>
        {open.length > 0 && <ul className="divide-y">{open.map((i) => <Row key={i.id} item={i} />)}</ul>}
        {done.length > 0 && <details open={!open.length}><summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium" data-testid="readiness-done">Kész ({done.length})</summary><ul className="divide-y">{done.map((i) => <Row key={i.id} item={i} />)}</ul></details>}
      </>}
    </section>
  );
}

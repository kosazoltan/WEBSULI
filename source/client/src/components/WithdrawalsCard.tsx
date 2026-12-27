/** Előfizetés F7 (docs/specs/2026-12-26-elofizetes-f7-elallas.md): beérkezett elállások és a visszatérítés jóváhagyása az admin felületen. */
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { PRODUCTS, type ProductCode } from "@shared/billing";

type Item = { id: string; name: string; product: ProductCode; receivedAt: string; refundBy: string; stoppedAt: string | null; approvedAt: string | null; failedAt: string | null; refundedAt: string | null; amountHuf: number; externalId: string };
const URL = "/api/admin/withdrawals", KEY = [URL];
const date = (iso: string) => new Date(iso).toLocaleDateString("hu-HU", { timeZone: "Europe/Budapest", year: "numeric", month: "long", day: "numeric" });
const huf = (amount: number) => `${amount.toLocaleString("hu-HU")} Ft`;
/** Mitől állt el. */
const subject = (product: ProductCode): string => { const p = PRODUCTS[product]; return "materials" in p ? `${p.materials} saját tananyag` : `${p.tier === "vip" ? "VIP" : "Alap"} csomag`; };
const status = (w: Item): string => (w.refundedAt ? `Visszatérítve: ${date(w.refundedAt)}` : w.failedAt ? "A visszatérítés nem sikerült" : w.approvedAt ? "Jóváhagyva, a visszatérítés folyamatban" : "Jóváhagyásra vár");

export function WithdrawalsCard() {
  const { data = [], isLoading, isError, refetch } = useQuery<Item[]>({ queryKey: KEY });
  const [picked, setPicked] = useState<Item | null>(null);
  const [error, setError] = useState<string | null>(null);
  const approve = useMutation({
    mutationFn: (id: string) => apiRequest("POST", `${URL}/${id}/approve`),
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: KEY }); setPicked(null); },
    onError: (e: unknown) => setError(e instanceof Error ? e.message : "A jóváhagyás nem sikerült"),
  });

  return (
    <section className="mb-3 space-y-3 rounded-lg border bg-card p-4 text-card-foreground" data-testid="withdrawals-card">
      <h3 className="text-base font-semibold">Elállások és visszatérítések</h3>
      {isLoading ? <p className="text-sm">Betöltés…</p> : isError ? (
        <p role="alert" className="flex items-center gap-2 text-sm text-destructive">A lista nem töltődött be. <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>Újra</Button></p>
      ) : !data.length ? <p className="ws-empty">Nincs beérkezett elállás.</p> : (
        <ul className="divide-y">
          {data.map((w) => {
            const waiting = !w.refundedAt && (!w.approvedAt || w.failedAt !== null);
            return (
              <li key={w.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm" data-testid={`withdrawal-${w.id}`}>
                <div className="min-w-0">
                  <p className="break-words font-medium">{w.name}, {subject(w.product)}, {huf(w.amountHuf)}</p>
                  <p>Beérkezett: {date(w.receivedAt)}{w.refundedAt ? "" : `, visszatérítés határideje: ${date(w.refundBy)}`}</p>
                  <p className={waiting ? "font-medium text-destructive" : ""}>{status(w)}{w.stoppedAt ? "" : " (a leállítása még folyamatban)"}</p>
                  <p className="break-all text-muted-foreground">A Stripe-ban: {w.externalId}</p>
                </div>
                {waiting && <Button type="button" className="min-h-11" onClick={() => { setError(null); setPicked(w); }} data-testid={`button-approve-${w.id}`}>{w.failedAt ? "Visszatérítés újra" : "Visszatérítés jóváhagyása"}</Button>}
              </li>
            );
          })}
        </ul>
      )}
      <AlertDialog open={picked !== null} onOpenChange={(open) => { if (!open && !approve.isPending) setPicked(null); }}>
        {picked && <AlertDialogContent className="text-foreground">
          <AlertDialogHeader>
            <AlertDialogTitle>{huf(picked.amountHuf)} visszatérítése</AlertDialogTitle>
            <AlertDialogDescription>{picked.name} visszakapja a teljes befizetett összeget ({subject(picked.product)}) arra a kártyára, amellyel fizetett. Az elindított visszatérítés nem vonható vissza.</AlertDialogDescription>
          </AlertDialogHeader>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11" disabled={approve.isPending}>Mégse</AlertDialogCancel>
            <Button className="min-h-11" disabled={approve.isPending} onClick={() => approve.mutate(picked.id)} data-testid="button-approve-confirm">{approve.isPending ? "Indítás…" : "Visszatérítem"}</Button>
          </AlertDialogFooter>
        </AlertDialogContent>}
      </AlertDialog>
    </section>
  );
}

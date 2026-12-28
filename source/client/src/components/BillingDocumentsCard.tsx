/** Előfizetés F6 (docs/specs/2026-12-27-elofizetes-f6-szamlazas.md): számlák és sztornók, a hibás vevőadat javítása az admin felületen. */
import { useId, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiRequest, queryClient } from "@/lib/queryClient";

type Buyer = { name: string; postalCode: string; city: string; address: string };
type Item = { id: string; kind: "invoice" | "storno"; amountHuf: number; buyer: Buyer; status: "waiting" | "attention" | "issued"; number: string | null; errorCode: string | null; paidAt: string; issuedAt: string | null };
type View = { ready: boolean; documents: Item[] };
const URL = "/api/admin/billing-documents", KEY = [URL];
const date = (iso: string) => new Date(iso).toLocaleDateString("hu-HU", { timeZone: "Europe/Budapest", year: "numeric", month: "long", day: "numeric" });
const huf = (amount: number) => `${amount.toLocaleString("hu-HU")} Ft`;
const KIND = { invoice: "Számla", storno: "Sztornó" } as const;
const REASONS: Record<string, string> = { BAD_ADDRESS: "hibás név vagy cím", AMOUNT_MISMATCH: "a számlázóban eltérő végösszeg áll", SZAMLAZZ_57: "a Számlázz.hu nem fogadta el az adatokat", SZAMLAZZ_71: "ezzel az azonosítóval már van számla", SZAMLAZZ_152: "ezzel az azonosítóval már van számla" };
const FIELDS = [["name", "Név", 200], ["postalCode", "Irányítószám", 4], ["city", "Település", 100], ["address", "Utca, házszám", 200]] as const;
const status = (d: Item): string => (d.status === "issued" ? `${d.number}, kiállítva: ${date(d.issuedAt!)}` : d.status === "attention" ? `Figyelmet kér: ${REASONS[d.errorCode ?? ""] ?? d.errorCode ?? "ismeretlen hiba"}` : "Kiállításra vár");

export function BillingDocumentsCard() {
  const { data, isLoading, isError, refetch } = useQuery<View>({ queryKey: KEY });
  const [picked, setPicked] = useState<Item | null>(null);
  const [error, setError] = useState<string | null>(null);
  const settle = {
    onSuccess: async () => { setError(null); await queryClient.invalidateQueries({ queryKey: KEY }); setPicked(null); },
    onError: (e: unknown) => setError(e instanceof Error ? e.message : "A művelet nem sikerült"),
  };
  const retry = useMutation({ mutationFn: (id: string) => apiRequest("POST", `${URL}/${id}/retry`), ...settle });
  const correct = useMutation({ mutationFn: ({ id, buyer }: { id: string; buyer: Buyer }) => apiRequest("PUT", `${URL}/${id}/buyer`, buyer), ...settle });
  const documents = data?.documents ?? [], open = documents.filter((d) => d.status !== "issued"), issued = documents.filter((d) => d.status === "issued");

  const row = (d: Item) => (
    <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm" data-testid={`document-${d.id}`}>
      <div className="min-w-0">
        <p className="break-words font-medium">{KIND[d.kind]}: {d.buyer.name}, {huf(d.amountHuf)}</p>
        <p>Fizetve: {date(d.paidAt)}</p>
        <p className={d.status === "attention" ? "font-medium text-destructive" : ""}>{status(d)}</p>
      </div>
      {d.status === "attention" && <div className="flex flex-wrap gap-2">
        {d.kind === "invoice" && <Button type="button" className="min-h-11" onClick={() => { setError(null); setPicked(d); }} data-testid={`button-correct-${d.id}`}>Vevő javítása</Button>}
        <Button type="button" variant="outline" className="min-h-11" disabled={retry.isPending} onClick={() => retry.mutate(d.id)} data-testid={`button-retry-${d.id}`}>Újra</Button>
      </div>}
    </li>
  );

  return (
    <section className="mb-3 space-y-3 rounded-lg border bg-card p-4 text-card-foreground" data-testid="billing-documents-card">
      <h3 className="text-base font-semibold">Számlák és sztornók</h3>
      {isLoading ? <p className="text-sm">Betöltés…</p> : isError || !data ? (
        <p role="alert" className="flex items-center gap-2 text-sm text-destructive">A lista nem töltődött be. <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>Újra</Button></p>
      ) : <>
        {!data.ready && <p className="text-sm" data-testid="documents-not-ready">A számlázóprogram még nincs bekötve, ezért számla nem készül. A befizetések számlái addig várakoznak.</p>}
        {!picked && error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {documents.length === 0 && <p className="ws-empty">Nincs még bizonylat.</p>}
        {open.length > 0 && <ul className="divide-y">{open.map(row)}</ul>}
        {issued.length > 0 && <details><summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium" data-testid="documents-issued">Elkészült bizonylatok ({issued.length})</summary><ul className="divide-y">{issued.map(row)}</ul></details>}
      </>}
      <Dialog open={picked !== null} onOpenChange={(next) => { if (!next && !correct.isPending) setPicked(null); }}>
        {picked && <BuyerForm key={picked.id} item={picked} busy={correct.isPending} error={error} onCancel={() => setPicked(null)} onSave={(buyer) => correct.mutate({ id: picked.id, buyer })} />}
      </Dialog>
    </section>
  );
}

function BuyerForm({ item, busy, error, onCancel, onSave }: { item: Item; busy: boolean; error: string | null; onCancel: () => void; onSave: (buyer: Buyer) => void }) {
  const id = useId(), { name, postalCode, city, address } = item.buyer;
  const [buyer, setBuyer] = useState<Buyer>({ name, postalCode, city, address });
  const submit = (e: FormEvent) => { e.preventDefault(); if (!busy) onSave(buyer); };
  return (
    <DialogContent className="text-foreground">
      <form onSubmit={submit} className="space-y-4">
        <DialogHeader>
          <DialogTitle>Vevő adatai a számlán</DialogTitle>
          <DialogDescription>Mentés után a számla újra elindul. Csak a szülő által megadott, helyes adatot írd be!</DialogDescription>
        </DialogHeader>
        {FIELDS.map(([key, label, max]) => (
          <div key={key} className="space-y-1.5">
            <Label htmlFor={`${id}-${key}`}>{label}</Label>
            <Input id={`${id}-${key}`} className="h-11 text-base md:text-base" value={buyer[key]} maxLength={max} required {...(key === "postalCode" ? { inputMode: "numeric" as const, pattern: "[1-9][0-9]{3}", title: "Négy számjegy" } : {})}
              onChange={(e) => setBuyer((b) => ({ ...b, [key]: e.target.value }))} data-testid={`buyer-${key}`} />
          </div>
        ))}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={onCancel}>Mégse</Button>
          <Button type="submit" className="min-h-11" disabled={busy} data-testid="button-buyer-save">{busy ? "Mentés…" : "Mentés és újraindítás"}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

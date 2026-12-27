/** Előfizetés F8 (docs/specs/2026-12-27-elofizetes-f8-sajat-tananyag.md): a családok saját tananyag kérései az admin felületen. */
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { OwnMaterialStatus } from "@shared/own-materials";

type Item = {
  id: string; grade: number; subject: string; topic: string; note: string; status: OwnMaterialStatus; submittedAt: string; closedAt: string | null; rejectReason: string | null;
  files: { id: string; mime: string }[]; materialId: string | null; ready: boolean; failed: boolean; phase: string | null; error: string | null; withdrawn: boolean;
};
type Asking = { kind: "start" | "deliver" | "reject"; item: Item };
const URL = "/api/admin/own-materials", KEY = [URL];
const date = (iso: string) => new Date(iso).toLocaleDateString("hu-HU", { timeZone: "Europe/Budapest", year: "numeric", month: "long", day: "numeric" });

function stateOf(r: Item): string {
  if (r.status === "waiting") return "Indításra vár";
  if (r.status === "done") return `Átadva: ${date(r.closedAt!)}`;
  if (r.status === "rejected") return `Elutasítva: ${date(r.closedAt!)}. ${r.rejectReason ?? ""}`;
  if (r.ready) return "Elkészült. Nézd át, utána add át a családnak!";
  if (r.failed) return `A készítés megállt${r.error ? `: ${r.error}` : "."}`;
  if (r.phase === "parked" || r.phase === "draft") return "A Stúdióban döntésre vár.";
  return "Készül…";
}
const ASK = {
  start: { title: "Elindítod a készítést?", text: "A gyártó a feltöltött lapokból leckét készít, ez modellhívásokkal jár. A lecke csak a családnak látszik majd, és csak az átadás után.", button: "Indítás" },
  deliver: { title: "Átadod a családnak?", text: "A család azonnal megnyithatja, és a szülő e-mailt kap. Előtte nézd végig a leckét!", button: "Átadás" },
  reject: { title: "Elutasítod a kérést?", text: "A szülő e-mailben megkapja az okot, a felhasznált kérése visszajár.", button: "Elutasítás" },
} as const;

export function OwnMaterialsAdminCard() {
  const { data = [], isLoading, isError, refetch } = useQuery<Item[]>({
    queryKey: KEY, refetchInterval: (query) => (query.state.data?.some((r) => r.status === "working" && !r.ready && !r.failed) ? 10_000 : false),
  });
  const [asking, setAsking] = useState<Asking | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const act = useMutation({
    mutationFn: ({ kind, item }: Asking) => apiRequest<Item[]>("POST", `${URL}/${item.id}/${kind}`, kind === "reject" ? { reason: reason.trim() } : {}),
    onSuccess: (list) => { queryClient.setQueryData(KEY, list); setAsking(null); },
    onError: (e: unknown) => setError(e instanceof Error ? e.message : "A művelet nem sikerült"),
  });
  const ask = (kind: Asking["kind"], item: Item) => { setError(null); setReason(""); setAsking({ kind, item }); };

  return (
    <section className="mb-3 space-y-3 rounded-lg border bg-card p-4 text-card-foreground" data-testid="own-materials-admin">
      <h3 className="text-base font-semibold">Saját tananyag kérések</h3>
      {isLoading ? <p className="text-sm">Betöltés…</p> : isError ? (
        <p role="alert" className="flex items-center gap-2 text-sm text-destructive">A lista nem töltődött be. <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>Újra</Button></p>
      ) : !data.length ? <p className="ws-empty">Nincs beérkezett kérés.</p> : (
        <ul className="divide-y">
          {data.map((r) => {
            const open = r.status === "waiting" || r.status === "working";
            return (
              <li key={r.id} className="space-y-2 py-3 text-sm" data-testid={`own-admin-${r.id}`}>
                <p className="break-words font-medium">{r.topic}</p>
                <p>{r.subject}, {r.grade}. osztály, beérkezett: {date(r.submittedAt)}</p>
                {r.note && <p className="whitespace-pre-line break-words">Megjegyzés: {r.note}</p>}
                <p className={r.failed ? "break-words font-medium text-destructive" : "break-words font-medium"} data-testid="own-admin-state">{stateOf(r)}</p>
                {r.withdrawn && open && <p className="font-medium text-destructive">A szülő közben elállt az előfizetéstől.</p>}
                <div className="flex flex-wrap gap-2">
                  {r.files.map((f, i) => <Button key={f.id} asChild variant="outline" className="min-h-11"><a href={`${URL}/${r.id}/files/${f.id}`} target="_blank" rel="noreferrer">{i + 1}. lap{f.mime === "application/pdf" ? " (PDF)" : ""}</a></Button>)}
                  {r.materialId && r.ready && <Button asChild variant="outline" className="min-h-11"><a href={`/preview/${r.materialId}`} target="_blank" rel="noreferrer" data-testid="own-admin-preview">Lecke megnézése</a></Button>}
                  {(r.status === "waiting" || (r.failed && !r.ready)) && <Button type="button" className="min-h-11" onClick={() => ask("start", r)} data-testid="own-admin-start">{r.failed ? "Készítés újra" : "Készítés indítása"}</Button>}
                  {r.status === "working" && r.ready && <Button type="button" className="min-h-11" onClick={() => ask("deliver", r)} data-testid="own-admin-deliver">Átadás a családnak</Button>}
                  {open && <Button type="button" variant="ghost" className="min-h-11" onClick={() => ask("reject", r)} data-testid="own-admin-reject">Elutasítás</Button>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <AlertDialog open={asking !== null} onOpenChange={(next) => { if (!next && !act.isPending) setAsking(null); }}>
        {asking && <AlertDialogContent className="text-foreground">
          <AlertDialogHeader>
            <AlertDialogTitle>{ASK[asking.kind].title}</AlertDialogTitle>
            <AlertDialogDescription>{asking.item.topic}. {ASK[asking.kind].text}</AlertDialogDescription>
          </AlertDialogHeader>
          {asking.kind === "reject" && <div className="space-y-1.5">
            <Label htmlFor="own-reject-reason">Az elutasítás oka (a szülő ezt olvassa)</Label>
            <Textarea id="own-reject-reason" className="min-h-24 text-base md:text-base" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} data-testid="own-reject-reason" />
          </div>}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11" disabled={act.isPending}>Mégse</AlertDialogCancel>
            <Button className="min-h-11" variant={asking.kind === "reject" ? "destructive" : "default"} disabled={act.isPending || (asking.kind === "reject" && reason.trim().length < 5)} onClick={() => act.mutate(asking)} data-testid="own-admin-confirm">{act.isPending ? "Folyamatban…" : ASK[asking.kind].button}</Button>
          </AlertDialogFooter>
        </AlertDialogContent>}
      </AlertDialog>
    </section>
  );
}

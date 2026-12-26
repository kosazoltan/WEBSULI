/** Előfizetés F9a (docs/specs/2026-12-26-elofizetes-f9a-ingyenes-jeloles.md): az ingyenes tananyagok kijelölése az admin felületen. */
import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { LockOpen } from "lucide-react";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { getClassroomLabel } from "@shared/classrooms";

type Access = { paywall: boolean; materials: { id: string; title: string; classroom: number; free: boolean }[] };
const URL = "/api/admin/material-access", KEY = [URL];

/** Összecsukva áll a fájllista fölött; a lista csak kinyitáskor töltődik. */
export function MaterialAccessPanel() {
  const [open, setOpen] = useState(false);
  return (
    <details className="mb-3 rounded-lg border bg-card text-card-foreground" onToggle={(e) => setOpen(e.currentTarget.open)} data-testid="material-access-panel">
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 px-4 text-base font-semibold"><LockOpen className="h-4 w-4" aria-hidden="true" />Ingyenes és fizetős tananyagok</summary>
      {open && <MaterialAccessCard />}
    </details>
  );
}

function MaterialAccessCard() {
  const { data, isLoading, isError, refetch } = useQuery<Access>({ queryKey: KEY });
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  const [filter, setFilter] = useState("");
  const [asking, setAsking] = useState<"save" | "open" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const materials = useMemo(() => data?.materials ?? [], [data]);
  const anyPaid = materials.some((m) => !m.free);
  // Amíg semmi nem fizetős, a kijelölés üresről indul: a „minden ingyenes” nem 285 pipa.
  const free = picked ?? new Set(anyPaid ? materials.filter((m) => m.free).map((m) => m.id) : []);
  // Minden beírt szónak szerepelnie kell, bármilyen sorrendben („5. naprendszer” → „5. … A Naprendszer bolygói”).
  const words = filter.trim().toLocaleLowerCase("hu").split(/\s+/).filter(Boolean);
  const shown = materials.filter((m) => { const text = `${m.classroom}. ${m.title}`.toLocaleLowerCase("hu"); return words.length ? words.every((w) => text.includes(w)) : free.has(m.id); });

  const save = useMutation({
    mutationFn: async (mode: "save" | "open") => (mode === "save" ? apiRequest("PUT", URL, { freeIds: [...free] }) : apiRequest("DELETE", URL)),
    onSuccess: async () => { setError(null); setAsking(null); await queryClient.invalidateQueries({ queryKey: KEY }); setPicked(null); },
    onError: (e: unknown) => setError(e instanceof Error ? e.message : "A mentés nem sikerült"),
  });
  const toggle = (id: string) => { const next = new Set(free); if (!next.delete(id)) next.add(id); setPicked(next); };

  return (
    <section className="space-y-3 p-4 pt-1" data-testid="material-access-card">
      {isLoading ? <p className="text-sm">Betöltés…</p> : isError || !data ? (
        <p role="alert" className="flex items-center gap-2 text-sm text-destructive">A lista nem töltődött be. <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>Újra</Button></p>
      ) : <>
        <p className="text-sm" data-testid="material-access-state">
          {anyPaid ? `Most ${materials.filter((m) => m.free).length} ingyenes és ${materials.filter((m) => !m.free).length} fizetős tananyag van.` : "Most minden tananyag ingyenes."}{" "}
          {data.paywall ? "A zár be van kapcsolva: a jelölés azonnal hat." : "A zár ki van kapcsolva: a jelölésnek még nincs hatása a látogatókra."}
        </p>
        <label className="block text-sm font-medium" htmlFor="material-access-filter">Keresés cím vagy évfolyam szerint</label>
        <Input id="material-access-filter" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="pl. 5. naprendszer" className="h-11 text-base" data-testid="input-material-access" />
        <p className="text-sm text-muted-foreground">{words.length ? `${shown.length} találat` : free.size ? "A kijelölt ingyenesek:" : "Még nincs kijelölve egy sem. Keress rá arra, amelyik ingyenes maradjon!"}</p>
        <ul className="max-h-80 divide-y overflow-y-auto">
          {shown.slice(0, 100).map((m) => (
            <li key={m.id}>
              <label className="flex min-h-11 cursor-pointer items-center gap-3 py-2 text-sm">
                <input type="checkbox" className="h-5 w-5 shrink-0 accent-primary" checked={free.has(m.id)} onChange={() => toggle(m.id)} data-testid={`material-free-${m.id}`} />
                <span className="min-w-0 break-words"><span className="text-muted-foreground">{getClassroomLabel(m.classroom)} · </span>{m.title}</span>
              </label>
            </li>
          ))}
        </ul>
        {!asking && error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="button" className="min-h-11" disabled={!free.size || picked === null || save.isPending} onClick={() => { setError(null); setAsking("save"); }} data-testid="button-material-access-save">Mentés ({free.size} ingyenes)</Button>
          {anyPaid && <Button type="button" variant="outline" className="min-h-11" disabled={save.isPending} onClick={() => { setError(null); setAsking("open"); }} data-testid="button-material-access-open">Legyen minden ingyenes</Button>}
        </div>
        <AlertDialog open={asking !== null} onOpenChange={(open) => { if (!open && !save.isPending) setAsking(null); }}>
          <AlertDialogContent className="text-foreground">
            <AlertDialogHeader>
              <AlertDialogTitle>{asking === "save" ? `${free.size} ingyenes, ${materials.length - free.size} fizetős` : "Minden tananyag ingyenes lesz"}</AlertDialogTitle>
              <AlertDialogDescription>{asking === "save" ? "Csak a kijelöltek maradnak ingyenesek, minden más fizetős lesz. Az ezután készülő új tananyag is fizetősként indul." : "Megszűnik a fizetős jelölés, és az új tananyagok is ingyenesként indulnak."}</AlertDialogDescription>
            </AlertDialogHeader>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <AlertDialogFooter>
              <AlertDialogCancel className="min-h-11" disabled={save.isPending}>Mégse</AlertDialogCancel>
              <Button className="min-h-11" disabled={save.isPending} onClick={() => asking && save.mutate(asking)} data-testid="button-material-access-confirm">{save.isPending ? "Mentés…" : "Rendben, mentem"}</Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </>}
    </section>
  );
}

/** Előfizetés F8 (docs/specs/2026-12-27-elofizetes-f8-sajat-tananyag.md) — saját tananyag kérése és a kérések állapota a családi oldalon. */
import { useId, useRef, useState, type FormEvent } from "react";
import { Link } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { Camera, FileText, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { BuyMore, Purchases } from "@/components/OwnMaterialPurchase";
import { useBilling } from "@/hooks/useBilling";
import type { FamilyChild } from "@/hooks/useFamily";
import { ownMaterialsKey, requestOwnMaterial, useOwnMaterials, withdrawOwnMaterial } from "@/hooks/useOwnMaterials";
import { PRODUCTS } from "@shared/billing";
import { OWN_MATERIAL_MAX_FILES, OWN_MATERIAL_SUBJECTS, OWN_MATERIAL_TYPES, type OwnMaterialStatus, type OwnMaterialView } from "@shared/own-materials";

const day = (iso: string) => new Date(iso).toLocaleDateString("hu-HU", { timeZone: "Europe/Budapest", year: "numeric", month: "long", day: "numeric" });
const STATUS: Record<OwnMaterialStatus, string> = { waiting: "Megkaptuk, sorra kerül", working: "Készítjük", done: "Elkészült", rejected: "Nem tudjuk elkészíteni" };
const SELECT = "h-12 w-full rounded-md border border-input bg-background px-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

/** VIP csomagnál, illetve amíg van felhasználható kérés, korábbi tananyag vagy friss vásárlás. */
export function OwnMaterials({ playerId, familyChildren }: { playerId: string | null; familyChildren: readonly FamilyChild[] }) {
  const { data } = useOwnMaterials(playerId), { data: billing } = useBilling(playerId);
  const [notice, setNotice] = useState("");
  const queryClient = useQueryClient();
  const vip = billing?.subscription && PRODUCTS[billing.subscription.product].tier === "vip";
  if (!data || (!vip && !data.credits.length && !data.requests.length && !billing?.purchases?.length)) return null;
  const done = async (message: string) => { await queryClient.invalidateQueries({ queryKey: ownMaterialsKey(playerId) }); setNotice(message); };
  return (
    <section aria-labelledby="own-materials" className="space-y-3" data-testid="own-materials">
      <h2 id="own-materials" className="text-lg font-bold">Saját tananyagok</h2>
      <p role="status" className={notice ? "text-sm font-medium text-emerald-800" : "sr-only"} data-testid="own-notice">{notice}</p>
      {data.credits.length ? <RequestForm credits={data.credits} familyChildren={familyChildren} onSent={() => done("Megkaptuk a kérésedet. E-mailben szólunk, amikor elkészült.")} />
        : <p className="rounded-md border p-4 text-base" data-testid="own-no-credit">{vip ? "Ezt a havi kérésedet már felhasználtad. A következő a csomagod következő hónapjában érkezik." : "Új tananyagot VIP csomaggal kérhetsz. Az eddig elkészültek a tiétek maradnak."}</p>}
      {vip && billing.enabled && billing.subscription!.state !== "suspended" && <BuyMore view={billing} />}
      {billing && <Purchases view={billing} playerId={playerId} />}
      {data.requests.length > 0 && <ul className="space-y-3">{data.requests.map((r) => <RequestItem key={r.id} request={r} onWithdrawn={() => done("Visszavontad a kérést, újra felhasználhatod.")} />)}</ul>}
    </section>
  );
}

function RequestItem({ request: r, onWithdrawn }: { request: OwnMaterialView; onWithdrawn: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const withdraw = async () => {
    setBusy(true);
    const failed = await withdrawOwnMaterial(r.id);
    setBusy(false);
    setError(failed);
    if (!failed) await onWithdrawn();
  };
  return (
    <li data-testid="own-request">
      <Card><CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="min-w-0 flex-1 basis-48">
          <p className="break-words text-base font-bold leading-tight">{r.topic}</p>
          <p className="text-sm text-muted-foreground">{r.subject}, {r.grade}. osztály, kérted: {day(r.submittedAt)}</p>
          <p className={`mt-1 text-sm font-medium ${r.status === "done" ? "text-emerald-800" : r.status === "rejected" ? "text-destructive" : ""}`} data-testid="own-status">{STATUS[r.status]}</p>
          {r.rejectReason && <p className="mt-1 break-words text-sm">{r.rejectReason} A kérésed visszajárt, újra felhasználhatod.</p>}
          {error && <p role="alert" className="mt-1 text-sm font-medium text-destructive">{error}</p>}
        </div>
        {r.materialId && <Button asChild className="min-h-11"><Link href={`/preview/${r.materialId}`} data-testid="own-open">Megnyitom</Link></Button>}
        {r.status === "waiting" && <Button variant="ghost" className="min-h-11" disabled={busy} onClick={() => void withdraw()} data-testid="own-withdraw">{busy ? "Visszavonás…" : "Visszavonom"}</Button>}
      </CardContent></Card>
    </li>
  );
}

function RequestForm({ credits, familyChildren, onSent }: { credits: { expiresAt: string }[]; familyChildren: readonly FamilyChild[]; onSent: () => Promise<void> }) {
  const id = useId(), picker = useRef<HTMLInputElement>(null);
  const [grade, setGrade] = useState(familyChildren.length === 1 ? String(familyChildren[0]!.grade) : "");
  const [subject, setSubject] = useState("");
  const [topic, setTopic] = useState("");
  const [note, setNote] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [sending, setSending] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ready = grade && subject && topic.trim().length >= 3 && files.length > 0, busy = sending !== null;

  const add = (picked: FileList | null) => {
    const next = [...files, ...(picked ?? [])];
    setError(next.length > OWN_MATERIAL_MAX_FILES ? `Egy kéréshez legfeljebb ${OWN_MATERIAL_MAX_FILES} lapot tölthetsz fel.` : null);
    setFiles(next.slice(0, OWN_MATERIAL_MAX_FILES));
    if (picker.current) picker.current.value = ""; // ugyanaz a fájl újra kiválasztható legyen
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !ready) return;
    setError(null);
    setSending(0);
    const failed = await requestOwnMaterial({ grade: Number(grade), subject, topic: topic.trim(), note: note.trim() }, files, setSending);
    setSending(null);
    setError(failed);
    if (failed) return;
    setTopic(""); setNote(""); setFiles([]);
    await onSent();
  };

  return (
    <Card>
      <CardHeader className="pb-4">
        <CardTitle className="text-xl">Kérj tananyagot a gyerek leckéjéből</CardTitle>
        <CardDescription className="text-base">Fotózd le a tankönyv vagy a füzet lapjait, mi gyakorló leckét készítünk belőlük. Csak a családotok látja.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={(e) => void submit(e)} className="space-y-4" data-testid="form-own-material">
          <p className="text-base" data-testid="own-credits"><strong>{credits.length === 1 ? "1 tananyagot" : `${credits.length} tananyagot`} kérhetsz.</strong> {credits.length === 1 ? "Felhasználható" : "Az első felhasználható"} eddig: {day(credits[0]!.expiresAt)}</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-grade`}>Évfolyam</Label>
              <select id={`${id}-grade`} className={SELECT} value={grade} onChange={(e) => setGrade(e.target.value)} required data-testid="own-grade">
                <option value="" disabled>Válassz…</option>
                {Array.from({ length: 12 }, (_, i) => i + 1).map((g) => <option key={g} value={g}>{g}. osztály</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-subject`}>Tantárgy</Label>
              <select id={`${id}-subject`} className={SELECT} value={subject} onChange={(e) => setSubject(e.target.value)} required data-testid="own-subject">
                <option value="" disabled>Válassz…</option>
                {OWN_MATERIAL_SUBJECTS.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-topic`}>Miről szóljon?</Label>
            <Input id={`${id}-topic`} className="h-12 text-base md:text-base" value={topic} maxLength={200} placeholder="Például: törtek összeadása" onChange={(e) => setTopic(e.target.value)} required data-testid="own-topic" />
          </div>
          <div className="space-y-2">
            <Label htmlFor={`${id}-files`}>Lapok (1–{OWN_MATERIAL_MAX_FILES} kép vagy PDF)</Label>
            {files.length > 0 && (
              <ul className="divide-y rounded-md border">
                {files.map((file, i) => (
                  <li key={`${file.name}-${i}`} className="flex min-h-12 items-center gap-3 pl-4 pr-1 text-sm">
                    <FileText className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="min-w-0 flex-1 truncate">{i + 1}. {file.name}</span>
                    <Button type="button" variant="ghost" className="min-h-11 min-w-11 px-3" disabled={busy} onClick={() => setFiles(files.filter((_, j) => j !== i))} aria-label={`${i + 1}. lap eltávolítása`}><X className="h-4 w-4" aria-hidden="true" /></Button>
                  </li>
                ))}
              </ul>
            )}
            <input ref={picker} id={`${id}-files`} type="file" accept={OWN_MATERIAL_TYPES.join(",")} multiple className="sr-only" onChange={(e) => add(e.target.files)} tabIndex={-1} data-testid="own-files" />
            {files.length < OWN_MATERIAL_MAX_FILES && <Button type="button" variant="outline" className="min-h-12 w-full gap-2 text-base" disabled={busy} onClick={() => picker.current?.click()} data-testid="own-add-file"><Camera className="h-5 w-5" aria-hidden="true" /> {files.length ? "Még egy lap" : "Lapok kiválasztása vagy fotózása"}</Button>}
            <p className="text-sm text-muted-foreground">Ne legyen rajtuk név, arc vagy más személyes adat. A feltöltött lapokat a lecke elkészülte után 30 nappal töröljük.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-note`}>Megjegyzés (nem kötelező)</Label>
            <Textarea id={`${id}-note`} className="min-h-24 text-base md:text-base" value={note} maxLength={1000} placeholder="Például: a közös nevezőt nem érti, pénteken dolgozatot ír" onChange={(e) => setNote(e.target.value)} data-testid="own-note" />
          </div>
          {error && <p role="alert" className="text-sm font-medium text-destructive" data-testid="own-error">{error}</p>}
          <Button type="submit" className="min-h-12 w-full text-base" disabled={busy || !ready} data-testid="own-submit">
            {sending === null ? "Kérem a tananyagot" : sending < files.length ? `Feltöltés: ${sending + 1}. lap, összesen ${files.length}…` : "Beküldés…"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

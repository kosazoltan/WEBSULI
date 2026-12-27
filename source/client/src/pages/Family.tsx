/**
 * Szülői oldal (`/csalad`, docs/specs/2026-12-26-elofizetes-s2b-szuloi-oldal.md): a családi fiók nyitása és a gyerekprofilok kezelése.
 * Kikapcsolt funkciónál „nem található”. A becenév mindenhol React-szövegcsomópont, HTML-ként soha.
 */
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, KeyRound, Pencil, Trash2, UserPlus } from "lucide-react";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ChildLoginDialog } from "@/components/ChildLoginDialog";
import { LegalLink } from "@/components/SiteFooter";
import { FamilyBilling } from "@/components/FamilyBilling";
import { OwnMaterials } from "@/components/OwnMaterials";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { familyKey, openFamily, removeChild, saveChild, setResultEmails, useFamily, type FamilyChild, type FamilyView } from "@/hooks/useFamily";
import { usePlayer } from "@/hooks/usePlayer";
import NotFound from "@/pages/not-found";
import { FAMILY_CONSENT_KINDS, type FamilyConsentKind } from "@shared/family";
import { PLAYER_NICK_MAX } from "@shared/player-nickname";

const CONSENT_TEXT: Record<FamilyConsentKind, ReactNode> = {
  terms: <>Elfogadom az <LegalLink to="/aszf">általános szerződési feltételeket</LegalLink>.</>,
  privacy: <>Elolvastam az <LegalLink to="/adatvedelem">adatkezelési tájékoztatót</LegalLink>.</>,
  guardian: "Kijelentem, hogy a felvett gyerekek törvényes képviselője vagyok, és hozzájárulok a profiljuk létrehozásához.",
};
const GRADES = Array.from({ length: 12 }, (_, i) => i + 1);

export default function Family() {
  const { enabled, player, isLoading } = usePlayer();
  const playerId = player?.id ?? null;
  const { data, isLoading: familyLoading, isError, refetch } = useFamily(playerId, enabled && !isLoading);

  if (isLoading || (enabled && familyLoading)) return <Shell><p className="text-muted-foreground" role="status" data-testid="family-loading">Betöltés…</p></Shell>;
  if (!enabled || data?.state === "off") return <NotFound />;
  if (isError || !data) {
    return <Shell><Notice title="Nem sikerült betölteni a családi oldalt" text="Nézd meg, van-e internet, és próbáld újra!">
      <Button className="min-h-11 w-full" onClick={() => void refetch()} data-testid="button-family-retry">Újrapróbálom</Button>
    </Notice></Shell>;
  }
  if (data.state === "signed-out") {
    return <Shell><Notice title="Lépj be szülőként" text="A gyerekprofilokat a saját fiókodból kezeled. A gyereknek nem kell e-mail-címet megadnia.">
      <Button asChild className="min-h-11 w-full"><Link href="/belepes?cel=csalad" data-testid="link-family-login">Szülői belépés</Link></Button>
    </Notice></Shell>;
  }
  if (data.state === "banned") {
    return <Shell><Notice title="Ez a fiók le van tiltva" text="Az adataidat letöltheted, és a fiókot törölheted.">
      <Button asChild className="min-h-11 w-full"><Link href="/fiok">Fiókom</Link></Button>
    </Notice></Shell>;
  }
  return <Shell>{data.family ? <Children key={playerId} view={data} playerId={playerId} /> : <OpenFamily key={playerId} view={data} playerId={playerId} />}</Shell>;
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-background text-foreground" data-testid="page-family">
      <main className="mx-auto w-full max-w-2xl px-4 pb-24 pt-4 sm:pt-8">
        <Button asChild variant="ghost" className="-ml-3 min-h-11 gap-1.5"><Link href="/"><ArrowLeft className="h-4 w-4" aria-hidden="true" /> Főoldal</Link></Button>
        <h1 className="mb-5 mt-2 text-3xl font-extrabold tracking-tight">Családom</h1>
        {children}
      </main>
    </div>
  );
}

function Notice({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return <Card><CardHeader><CardTitle className="text-xl">{title}</CardTitle><CardDescription>{text}</CardDescription></CardHeader><CardContent>{children}</CardContent></Card>;
}

const Problem = ({ text }: { text: string | null }) => text ? <p role="alert" className="text-sm font-medium text-destructive" data-testid="family-error">{text}</p> : null;

function OpenFamily({ view, playerId }: { view: FamilyView; playerId: string | null }) {
  const queryClient = useQueryClient();
  const [accepted, setAccepted] = useState<Partial<Record<FamilyConsentKind, boolean>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const draft = Object.values(view.consentVersions).includes("tervezet");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const failed = await openFamily();
    setBusy(false);
    setError(failed);
    if (!failed) await queryClient.invalidateQueries({ queryKey: familyKey(playerId) });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Nyisd meg a családi fiókot</CardTitle>
        <CardDescription>Utána legfeljebb {view.maxChildren} gyerekprofilt vehetsz fel, mindegyikhez csak egy becenév és az évfolyam kell.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={(e) => void submit(e)} className="space-y-4">
          {draft && <p className="rounded-md border border-amber-500/60 bg-amber-50 p-3 text-sm text-amber-950" data-testid="family-draft-note">Próbaüzem: az ÁSZF és az adatkezelési tájékoztató végleges szövege még készül.</p>}
          <div className="divide-y rounded-md border">
            {FAMILY_CONSENT_KINDS.map((kind) => (
              <label key={kind} className="flex min-h-14 cursor-pointer items-start gap-3 p-4 text-sm leading-snug">
                <Checkbox className="mt-0.5 h-5 w-5" checked={accepted[kind] === true} onCheckedChange={(on) => setAccepted((a) => ({ ...a, [kind]: on === true }))} data-testid={`consent-${kind}`} />
                <span>{CONSENT_TEXT[kind]}</span>
              </label>
            ))}
          </div>
          <Problem text={error} />
          <Button type="submit" className="min-h-11 w-full" disabled={busy || !FAMILY_CONSENT_KINDS.every((k) => accepted[k])} data-testid="button-open-family">{busy ? "Megnyitás…" : "Családi fiók nyitása"}</Button>
        </form>
      </CardContent>
    </Card>
  );
}

function Children({ view, playerId }: { view: FamilyView; playerId: string | null }) {
  const queryClient = useQueryClient();
  const children = view.family?.children ?? [];
  const [editing, setEditing] = useState<string | null>(null);
  const [removing, setRemoving] = useState<FamilyChild | null>(null);
  const [entering, setEntering] = useState<FamilyChild | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const done = async (message: string) => { await queryClient.invalidateQueries({ queryKey: familyKey(playerId) }); setEditing(null); setNotice(message); };

  const remove = async () => {
    if (!removing) return;
    setBusy(true);
    const failed = await removeChild(removing.id);
    setBusy(false);
    setError(failed);
    if (failed) return;
    setRemoving(null);
    await done(`${removing.name} profilját töröltük.`);
  };

  return (
    <div className="space-y-6">
      <p role="status" className={notice ? "text-sm font-medium text-emerald-800" : "sr-only"} data-testid="family-notice">{notice}</p>
      {children.length > 0 && (
        <section aria-labelledby="family-children">
          <h2 id="family-children" className="mb-3 text-lg font-bold">Gyerekprofilok <span className="font-normal text-muted-foreground" data-testid="family-count">{children.length} / {view.maxChildren}</span></h2>
          <ul className="space-y-3">
            {children.map((child) => (
              <li key={child.id} data-testid="family-child">
                <Card><CardContent className="p-4">
                  {editing === child.id ? <ChildForm child={child} onSaved={(name) => done(`${name} profilját elmentettük.`)} onCancel={() => setEditing(null)} /> : (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
                      <PlayerAvatar avatarKey={null} seed={child.id} size={48} className="shrink-0" title="" />
                      <div className="min-w-0 flex-1 basis-32">
                        <p className="break-words text-lg font-bold leading-tight">{child.name}</p>
                        <p className="text-sm text-muted-foreground">{child.grade}. osztály</p>
                      </div>
                      <div className="flex gap-1">
                        <Button className="min-h-11 gap-1.5" onClick={() => { setNotice(""); setEntering(child); }} aria-label={`${child.name} belépése`}><KeyRound className="h-4 w-4" aria-hidden="true" /> Belépés</Button>
                        <Button variant="ghost" className="min-h-11 min-w-11 px-3" onClick={() => { setNotice(""); setEditing(child.id); }} aria-label={`${child.name} módosítása`}><Pencil className="h-4 w-4" aria-hidden="true" /></Button>
                        <Button variant="ghost" className="min-h-11 min-w-11 px-3 text-destructive" onClick={() => { setNotice(""); setError(null); setRemoving(child); }} aria-label={`${child.name} törlése`}><Trash2 className="h-4 w-4" aria-hidden="true" /></Button>
                      </div>
                    </div>
                  )}
                </CardContent></Card>
              </li>
            ))}
          </ul>
        </section>
      )}
      {children.length < view.maxChildren && (
        <Card>
          <CardHeader className="pb-4">
            <CardTitle className="flex items-center gap-2 text-lg"><UserPlus className="h-5 w-5" aria-hidden="true" /> {children.length ? "Újabb gyerek felvétele" : "Vedd fel az első gyereket"}</CardTitle>
            <CardDescription>Becenevet írj, ne teljes nevet. Születési dátumot és iskolát nem kérünk.</CardDescription>
          </CardHeader>
          <CardContent><ChildForm key={children.length} child={null} onSaved={(name) => done(`${name} profilja elkészült.`)} /></CardContent>
        </Card>
      )}
      <OwnMaterials playerId={playerId} familyChildren={children} />
      <FamilyBilling playerId={playerId} />
      {children.length > 0 && <ResultEmails on={view.family?.resultEmails ?? true} onSaved={done} />}
      {entering && <ChildLoginDialog key={entering.id} child={entering} onClose={() => setEntering(null)} />}
      <AlertDialog open={removing !== null} onOpenChange={(open) => { if (!open && !busy) setRemoving(null); }}>
        <AlertDialogContent className="text-foreground">
          <AlertDialogHeader>
            <AlertDialogTitle>Törlöd {removing?.name} profilját?</AlertDialogTitle>
            <AlertDialogDescription>A profillal együtt az összes eredménye és haladása is végleg törlődik. Ez nem vonható vissza.</AlertDialogDescription>
          </AlertDialogHeader>
          <Problem text={error} />
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11" disabled={busy}>Mégse</AlertDialogCancel>
            <Button variant="destructive" className="min-h-11" disabled={busy} onClick={() => void remove()} data-testid="button-child-remove-confirm">{busy ? "Törlés…" : "Végleges törlés"}</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** S2d: a szülő itt kapcsolja ki vagy be a gyerekei eredményleveleit (a levél alja is ide mutat). */
function ResultEmails({ on, onSaved }: { on: boolean; onSaved: (message: string) => Promise<void> }) {
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const change = async (next: boolean) => {
    setBusy(true);
    const failed = await setResultEmails(next);
    setBusy(false);
    setError(failed);
    if (!failed) await onSaved(next ? "Az eredményleveleket bekapcsoltuk." : "Az eredményleveleket kikapcsoltuk.");
  };
  return (
    <Card>
      <CardContent className="space-y-2 p-4">
        <button type="button" role="switch" aria-checked={on} aria-describedby={`${id}-help`} disabled={busy} onClick={() => void change(!on)} data-testid="switch-result-emails"
          className="flex min-h-11 w-full items-center justify-between gap-4 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-60">
          <span className="text-base font-bold leading-snug">Levél a gyerekek eredményeiről</span>
          <span aria-hidden="true" className={`flex h-7 w-12 shrink-0 items-center rounded-full border-2 px-0.5 transition-colors ${on ? "justify-end border-primary bg-primary" : "justify-start border-muted-foreground bg-background"}`}>
            <span className={`h-5 w-5 rounded-full ${on ? "bg-primary-foreground" : "bg-muted-foreground"}`} />
          </span>
        </button>
        <p id={`${id}-help`} className="text-sm text-muted-foreground">Ha egy gyerek befejez egy feladatsort vagy kvízt, az eredményét a belépési e-mail-címedre küldjük.</p>
        <Problem text={error} />
      </CardContent>
    </Card>
  );
}

function ChildForm({ child, onSaved, onCancel }: { child: FamilyChild | null; onSaved: (name: string) => Promise<void>; onCancel?: () => void }) {
  const id = useId();
  const [name, setName] = useState(child?.name ?? "");
  const [grade, setGrade] = useState(child ? String(child.grade) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const failed = await saveChild(child?.id ?? null, { name: name.trim(), grade: Number(grade) });
    setBusy(false);
    setError(failed);
    if (!failed) await onSaved(name.trim());
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-4" data-testid={child ? "form-child-edit" : "form-child-new"}>
      <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-name`}>Becenév</Label>
          <Input id={`${id}-name`} className="h-12 text-base md:text-base" value={name} onChange={(e) => setName(e.target.value)} maxLength={PLAYER_NICK_MAX} autoComplete="off" required />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-grade`}>Évfolyam</Label>
          <select id={`${id}-grade`} className="h-12 w-full rounded-md border border-input bg-background px-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2" value={grade} onChange={(e) => setGrade(e.target.value)} required>
            <option value="" disabled>Válassz…</option>
            {GRADES.map((g) => <option key={g} value={g}>{g}. osztály</option>)}
          </select>
        </div>
      </div>
      <Problem text={error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className="min-h-11" disabled={busy || !name.trim() || !grade}>{busy ? "Mentés…" : child ? "Mentés" : "Gyerek felvétele"}</Button>
        {onCancel && <Button type="button" variant="ghost" className="min-h-11" onClick={onCancel} disabled={busy}>Mégse</Button>}
      </div>
    </form>
  );
}

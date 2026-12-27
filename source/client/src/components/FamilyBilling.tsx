/**
 * Előfizetés F4 (docs/specs/2026-12-26-elofizetes-f4-f5-szuloi-fizetes.md) — csomagválasztó, megrendelés, az előfizetés állapota és lemondása a
 * családi oldalon. Kikapcsolt fizetésnél és előfizetés nélkül nem látszik.
 */
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { LegalLink } from "@/components/SiteFooter";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { billingKey, cardUpdateUrl, setCancel, startCheckout, useBilling, useOrder, withdraw, type BillingAddress, type BillingView } from "@/hooks/useBilling";
import { PRODUCTS, type SubscriptionProduct } from "@shared/billing";

const huf = (amount: number) => `${amount.toLocaleString("hu-HU")} Ft`;
const day = (iso: string) => new Date(iso).toLocaleDateString("hu-HU", { timeZone: "Europe/Budapest", year: "numeric", month: "long", day: "numeric" });
const moment = (iso: string) => new Date(iso).toLocaleString("hu-HU", { timeZone: "Europe/Budapest", year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" });
const tierName = (product: SubscriptionProduct) => (PRODUCTS[product].tier === "vip" ? "VIP csomag" : "Alap csomag");
const period = (product: SubscriptionProduct) => (PRODUCTS[product].months === 12 ? "évente" : "havonta");

const CONSENTS = [
  ["terms", <>Elfogadom az <LegalLink to="/aszf">általános szerződési feltételeket</LegalLink>, és elolvastam az <LegalLink to="/adatvedelem">adatkezelési tájékoztatót</LegalLink>.</>],
  ["immediateStart", "Kérem, hogy az előfizetésem azonnal induljon."],
  ["withdrawalNotice", <>Elolvastam az <LegalLink to="/elallas">elállási tájékoztatót</LegalLink>: 14 napig indoklás nélkül elállhatok, és visszakapom a pénzem.</>],
] as const;
const FIELDS = [
  { key: "name", label: "Számlázási név", autoComplete: "name", max: 200, wide: true },
  { key: "postalCode", label: "Irányítószám", autoComplete: "postal-code", max: 4, wide: false },
  { key: "city", label: "Település", autoComplete: "address-level2", max: 100, wide: false },
  { key: "address", label: "Utca, házszám", autoComplete: "street-address", max: 200, wide: true },
] as const;

const PACKS = [
  { tier: "alap", name: "Alap", text: "Minden kész tananyag." },
  { tier: "vip", name: "VIP", text: "Minden kész tananyag, és havonta egy saját: a gyerek tankönyvi vagy füzetlapjaiból készítjük, csak a családotok látja." },
] as const;

const Problem = ({ text }: { text: string | null }) => (text ? <p role="alert" className="text-sm font-medium text-destructive" data-testid="billing-error">{text}</p> : null);

/** A Stripe-ról visszatérve a cím `?fizetes=<megrendelés>` vagy `?fizetes=megszakitva`; egyszer olvassuk ki, utána a címsorból eltűnik. */
function useReturn(): string | null {
  const [value] = useState(() => new URLSearchParams(window.location.search).get("fizetes"));
  useEffect(() => { if (value) window.history.replaceState(window.history.state, "", window.location.pathname); }, [value]);
  return value;
}

export function FamilyBilling({ playerId }: { playerId: string | null }) {
  const queryClient = useQueryClient();
  const { data: view } = useBilling(playerId);
  const back = useReturn(), orderId = back && back !== "megszakitva" ? back : null;
  const { data: order, isError: orderFailed, dataUpdatedAt } = useOrder(orderId);
  const settled = order !== undefined && order.status !== "pending";
  useEffect(() => { if (settled) void queryClient.invalidateQueries({ queryKey: billingKey(playerId) }); }, [settled, dataUpdatedAt, queryClient, playerId]);

  const { withdrawal } = view ?? {};
  // Az elállás a beérkezéskor érvényes; a leállításáig a szolgáltatónál még élhet az előfizetés.
  const subscription = withdrawal && !withdrawal.stopped ? null : view?.subscription;
  // Amíg az elállt előfizetés nincs leállítva, 5 másodpercenként frissül.
  const stopping = !!withdrawal && !withdrawal.stopped;
  useEffect(() => {
    if (!stopping) return;
    const timer = setInterval(() => void queryClient.invalidateQueries({ queryKey: billingKey(playerId) }), 5_000);
    return () => clearInterval(timer);
  }, [stopping, queryClient, playerId]);

  if (!view || (!view.enabled && !view.subscription && !withdrawal)) return null;
  const waiting = orderId !== null && !settled && !orderFailed && !view.subscription;
  return (
    <section aria-labelledby="family-billing" data-testid="family-billing">
      <h2 id="family-billing" className="mb-3 text-lg font-bold">Előfizetés</h2>
      <div role="status">
        {waiting && <Message testId="billing-waiting" title="A fizetés feldolgozás alatt van">Ez általában néhány másodperc. Nem kell újra fizetned, az oldal magától frissül.</Message>}
        {orderId && settled && order.status === "paid" && order.access && <Message testId="billing-thanks" title="Köszönjük, az előfizetésed él!">A gyerekek mostantól minden kész tananyagot megnyithatnak.</Message>}
        {(back === "megszakitva" || order?.status === "expired") && !subscription && <Message testId="billing-aborted" title="A fizetés nem fejeződött be">Nem terheltünk semmit. Ha szeretnéd, kezdd újra lent.</Message>}
      </div>
      {withdrawal && <Message testId="billing-withdrawal" title={withdrawal.refundedAt ? "Visszautaltuk a pénzed" : "Megkaptuk az elállásodat"}>
        Beérkezett: {moment(withdrawal.receivedAt)}. {withdrawal.refundedAt
          ? "A teljes befizetett összeget visszaküldtük ugyanoda, ahonnan fizettél. A bankodtól függően néhány napba telhet, mire megjelenik."
          : `A teljes befizetett összeget legkésőbb ${day(withdrawal.refundBy)} napjáig visszautaljuk ugyanoda, ahonnan fizettél. Az igazolást e-mailben is elküldjük.`}
      </Message>}
      {subscription ? <Current view={view} subscription={subscription} playerId={playerId} /> : view.enabled && !waiting && !stopping && <Order view={view} />}
    </section>
  );
}

function Message({ title, children, testId }: { title: string; children: ReactNode; testId: string }) {
  return <div className="mb-3 rounded-md border border-primary/40 bg-primary/5 p-4" data-testid={testId}><p className="font-bold">{title}</p><p className="text-sm">{children}</p></div>;
}

function Order({ view }: { view: BillingView }) {
  const id = useId();
  const [product, setProduct] = useState<SubscriptionProduct>("alap_ho");
  const { tier, months } = PRODUCTS[product], yearly = months === 12;
  const [address, setAddress] = useState<BillingAddress>({ name: view.address?.name ?? "", postalCode: view.address?.postalCode ?? "", city: view.address?.city ?? "", address: view.address?.address ?? "" });
  const [accepted, setAccepted] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Azonos űrlap ismételt küldése ugyanaz a megrendelés (dupla kattintás, hálózati hiba); módosított űrlapé új.
  const attempt = useRef<{ form: string; key: string } | null>(null);
  const ready = FIELDS.every(({ key }) => address[key].trim()) && CONSENTS.every(([key]) => accepted[key]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !ready) return;
    const form = JSON.stringify({ product, address });
    if (attempt.current?.form !== form) attempt.current = { form, key: crypto.randomUUID() };
    setBusy(true);
    setError(null);
    const result = await startCheckout({ product, ...address }, attempt.current.key);
    if ("url" in result) { window.location.assign(result.url); return; }
    if (!result.retry) attempt.current = null;
    setBusy(false);
    setError(result.problem);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Válassz csomagot</CardTitle>
        <CardDescription className="text-base">Mindkettő a család összes gyerekének szól.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={(e) => void submit(e)} className="space-y-5" data-testid="form-billing">
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Mit szeretnél?</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              {PACKS.map(({ tier: pack, name, text }) => (
                <label key={pack} className={`flex cursor-pointer items-start gap-3 rounded-md border-2 p-4 focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 ${tier === pack ? "border-primary bg-primary/5" : "border-input"}`}>
                  <input type="radio" name={`${id}-tier`} value={pack} checked={tier === pack} onChange={() => setProduct(`${pack}_${yearly ? "ev" : "ho"}`)} className="mt-1 h-5 w-5 shrink-0 accent-primary" data-testid={`tier-${pack}`} />
                  <span><span className="block text-lg font-bold leading-tight">{name}</span><span className="text-sm">{text}</span></span>
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Hogyan fizetnél?</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              {([`${tier}_ho`, `${tier}_ev`] as const).map((code) => (
                <label key={code} className={`flex min-h-16 cursor-pointer items-center gap-3 rounded-md border-2 p-4 focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 ${product === code ? "border-primary bg-primary/5" : "border-input"}`}>
                  <input type="radio" name={`${id}-product`} value={code} checked={product === code} onChange={() => setProduct(code)} className="h-5 w-5 accent-primary" data-testid={`product-${code}`} />
                  <span><span className="block text-lg font-bold leading-tight">{huf(PRODUCTS[code].huf)}</span><span className="text-sm">{period(code)}{PRODUCTS[code].months === 12 ? `, havi ${huf(PRODUCTS[code].huf / 12)}` : ""}</span></span>
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Kinek állítsuk ki a számlát?</legend>
            <div className="grid gap-4 sm:grid-cols-[9rem_1fr]">
              {FIELDS.map(({ key, label, autoComplete, max, wide }) => (
                <div key={key} className={`space-y-1.5 ${wide ? "sm:col-span-2" : ""}`}>
                  <Label htmlFor={`${id}-${key}`}>{label}</Label>
                  <Input id={`${id}-${key}`} className="h-12 text-base md:text-base" value={address[key]} maxLength={max} autoComplete={autoComplete} required
                    {...(key === "postalCode" ? { inputMode: "numeric" as const, pattern: "[1-9][0-9]{3}", title: "Négy számjegy" } : {})}
                    onChange={(e) => setAddress((a) => ({ ...a, [key]: e.target.value }))} data-testid={`billing-${key}`} />
                </div>
              ))}
            </div>
          </fieldset>
          <div className="divide-y rounded-md border">
            {CONSENTS.map(([key, text]) => (
              <label key={key} className="flex min-h-14 cursor-pointer items-start gap-3 p-4 text-sm leading-snug">
                <Checkbox className="mt-0.5 h-5 w-5" checked={accepted[key] === true} onCheckedChange={(on) => setAccepted((a) => ({ ...a, [key]: on === true }))} data-testid={`billing-consent-${key}`} />
                <span>{text}</span>
              </label>
            ))}
          </div>
          {view.termsVersion === "tervezet" && <p className="rounded-md border border-amber-500/60 bg-amber-50 p-3 text-sm text-amber-950" data-testid="billing-draft-note">Próbaüzem: a szerződési feltételek és az elállási tájékoztató végleges szövege még készül.</p>}
          <p className="text-base" data-testid="billing-summary">
            <strong>{tierName(product)}, {huf(PRODUCTS[product].huf)} {period(product)}.</strong> Ez a teljes, fizetendő ár. Automatikusan megújul, amíg le nem mondod. Ezen az oldalon bármikor lemondhatod.
          </p>
          <Problem text={error} />
          <Button type="submit" className="h-auto min-h-12 w-full whitespace-normal py-3 text-base" disabled={busy || !ready} data-testid="button-order">{busy ? "Átirányítás a fizetéshez…" : "Fizetési kötelezettséggel járó megrendelés"}</Button>
          <p className="text-sm text-muted-foreground">Bankkártyával, Apple Pay-jel vagy Google Pay-jel fizethetsz a Stripe biztonságos oldalán. A kártyaadataidat mi nem látjuk.</p>
        </form>
      </CardContent>
    </Card>
  );
}

function Current({ view, subscription: sub, playerId }: { view: BillingView; subscription: NonNullable<BillingView["subscription"]>; playerId: string | null }) {
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const change = async (cancel: boolean) => {
    setBusy(true);
    const failed = await setCancel(cancel);
    if (!failed) { await queryClient.invalidateQueries({ queryKey: billingKey(playerId) }); setAsking(false); }
    setBusy(false);
    setError(failed);
  };
  const card = async () => {
    setBusy(true);
    const result = await cardUpdateUrl();
    if ("url" in result) { window.location.assign(result.url); return; }
    setBusy(false);
    setError(result.problem);
  };
  const failing = sub.state === "past_due", live = sub.state === "active" || failing;

  return (
    <Card>
      <CardHeader className="pb-4">
        <CardTitle className="text-xl">{tierName(sub.product)}</CardTitle>
        <CardDescription className="text-base">{huf(PRODUCTS[sub.product].huf)} {period(sub.product)}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {failing && <p role="alert" className="rounded-md border border-destructive/60 bg-destructive/5 p-3 text-base" data-testid="billing-past-due"><strong>Nem sikerült a legutóbbi terhelés.</strong> Cseréld ki a kártyát{sub.graceUntil ? ` ${day(sub.graceUntil)} napjáig` : ""}, különben az előfizetés megszűnik.</p>}
        {!live && <p className="text-base" data-testid="billing-inactive">{sub.state === "suspended" ? "A bankodnál vitatott fizetés miatt a fizetős tananyagok a vita lezárásáig zárva vannak. Ha tévedés történt, jelezd a bankodnak!" : "Az előfizetésed most nem ad hozzáférést. A fizetés rendezése folyamatban van."}</p>}
        {sub.state === "active" && <p className="text-base" data-testid="billing-period">{sub.cancelAtPeriodEnd ? <>Lemondtad. A tananyagok <strong>{day(sub.periodEnd)}</strong> napjáig elérhetők, több terhelés nem lesz.</> : <>A következő terhelés napja: <strong>{day(sub.periodEnd)}</strong></>}</p>}
        {!asking && <Problem text={error} />}
        {live && <div className="flex flex-wrap gap-2">
          <Button variant={failing ? "default" : "outline"} className="min-h-11" disabled={busy} onClick={() => void card()} data-testid="button-card">Kártya cseréje</Button>
          {sub.cancelAtPeriodEnd
            ? <Button className="min-h-11" disabled={busy} onClick={() => void change(false)} data-testid="button-resume">Mégis folytatom</Button>
            : <Button variant="ghost" className="min-h-11" disabled={busy} onClick={() => { setError(null); setAsking(true); }} data-testid="button-cancel">Előfizetés lemondása</Button>}
        </div>}
        {view.payments.length > 0 && (
          <details className="text-sm">
            <summary className="flex min-h-11 cursor-pointer items-center font-medium" data-testid="billing-payments">Eddigi fizetések ({view.payments.length})</summary>
            <ul className="divide-y">{view.payments.map((p, i) => <li key={i} className="flex justify-between gap-4 py-2"><span>{day(p.paidAt)}<span className="block text-muted-foreground">{p.invoiceNumber ? `Számla: ${p.invoiceNumber}` : "A számla készül, e-mailben küldjük."}{p.stornoNumber ? `, sztornó: ${p.stornoNumber}` : ""}</span></span><span className="font-medium">{huf(p.amountHuf)}</span></li>)}</ul>
          </details>
        )}
        {view.withdrawUntil && <Withdraw until={view.withdrawUntil} billingName={view.address?.name ?? ""} playerId={playerId} />}
        <AlertDialog open={asking} onOpenChange={(open) => { if (!open && !busy) setAsking(false); }}>
          <AlertDialogContent className="text-foreground">
            <AlertDialogHeader>
              <AlertDialogTitle>Lemondod az előfizetést?</AlertDialogTitle>
              <AlertDialogDescription>Több terhelés nem lesz. A tananyagok {day(failing && sub.graceUntil ? sub.graceUntil : sub.periodEnd)} napjáig elérhetők maradnak, addig vissza is vonhatod.</AlertDialogDescription>
            </AlertDialogHeader>
            <Problem text={error} />
            <AlertDialogFooter>
              <AlertDialogCancel className="min-h-11" disabled={busy}>Mégse</AlertDialogCancel>
              <Button variant="destructive" className="min-h-11" disabled={busy} onClick={() => void change(true)} data-testid="button-cancel-confirm">{busy ? "Lemondás…" : "Lemondom"}</Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </CardContent>
    </Card>
  );
}

/** F7: külön a lemondástól — az elállás azonnal megszünteti az előfizetést, és a teljes összeg visszajár. */
function Withdraw({ until, billingName, playerId }: { until: string; billingName: string; playerId: string | null }) {
  const id = useId(), queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(billingName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    const failed = await withdraw(name.trim());
    if (!failed) await queryClient.invalidateQueries({ queryKey: billingKey(playerId) });
    setBusy(false);
    setError(failed);
    if (!failed) setOpen(false);
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
      {/* A határidő az utolsó nap végén éjfél, ezért az előző pillanat napját írjuk ki. */}
      <p className="text-sm" data-testid="billing-withdraw-until"><strong>{day(new Date(new Date(until).getTime() - 1).toISOString())}</strong> végéig indoklás nélkül elállhatsz, és visszakapod a teljes összeget.</p>
      <Button variant="outline" className="min-h-11" onClick={() => { setError(null); setOpen(true); }} data-testid="button-withdraw">Elállás a szerződéstől</Button>
      <AlertDialog open={open} onOpenChange={(next) => { if (!next && !busy) setOpen(false); }}>
        <AlertDialogContent className="text-foreground">
          <form onSubmit={(e) => void submit(e)} className="space-y-4">
            <AlertDialogHeader>
              <AlertDialogTitle>Elállás a szerződéstől</AlertDialogTitle>
              <AlertDialogDescription>Az előfizetés azonnal megszűnik, a fizetős tananyagok bezárulnak. A teljes befizetett összeget 14 napon belül visszautaljuk ugyanoda, ahonnan fizettél. Ez nem vonható vissza, de később újra előfizethetsz.</AlertDialogDescription>
            </AlertDialogHeader>
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-name`}>A neved</Label>
              <Input id={`${id}-name`} className="h-12 text-base md:text-base" value={name} maxLength={200} autoComplete="name" required onChange={(e) => setName(e.target.value)} data-testid="input-withdraw-name" />
            </div>
            <p className="text-sm">Kijelentem, hogy elállok a WebSuli előfizetésre kötött szerződéstől.</p>
            <Problem text={error} />
            <AlertDialogFooter>
              <AlertDialogCancel type="button" className="min-h-11" disabled={busy}>Mégse</AlertDialogCancel>
              <Button type="submit" variant="destructive" className="min-h-11" disabled={busy || !name.trim()} data-testid="button-withdraw-confirm">{busy ? "Küldés…" : "Elállás megerősítése"}</Button>
            </AlertDialogFooter>
          </form>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

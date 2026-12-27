/**
 * Előfizetés F4 (docs/specs/2026-12-26-elofizetes-f4-f5-szuloi-fizetes.md) — csomagválasztó, megrendelés, az előfizetés állapota és lemondása a
 * családi oldalon. Kikapcsolt fizetésnél és előfizetés nélkül nem látszik.
 */
import { useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CheckoutForm, Choice, day, huf, lastDay, Problem } from "@/components/CheckoutParts";
import { LegalLink } from "@/components/SiteFooter";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { billingKey, cardUpdateUrl, setCancel, useBilling, useOrder, withdraw, type BillingView } from "@/hooks/useBilling";
import { ownMaterialsKey } from "@/hooks/useOwnMaterials";
import { isPurchaseProduct, PRODUCTS, type SubscriptionProduct } from "@shared/billing";

const moment = (iso: string) => new Date(iso).toLocaleString("hu-HU", { timeZone: "Europe/Budapest", year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" });
const tierName = (product: SubscriptionProduct) => (PRODUCTS[product].tier === "vip" ? "VIP csomag" : "Alap csomag");
const period = (product: SubscriptionProduct) => (PRODUCTS[product].months === 12 ? "évente" : "havonta");

const CONSENTS = {
  terms: <>Elfogadom az <LegalLink to="/aszf">általános szerződési feltételeket</LegalLink>, és elolvastam az <LegalLink to="/adatvedelem">adatkezelési tájékoztatót</LegalLink>.</>,
  immediateStart: "Kérem, hogy az előfizetésem azonnal induljon.",
  withdrawalNotice: <>Elolvastam az <LegalLink to="/elallas">elállási tájékoztatót</LegalLink>: 14 napig indoklás nélkül elállhatok, és visszakapom a pénzem.</>,
};

const PACKS = [
  { tier: "alap", name: "Alap", text: "Minden kész tananyag." },
  { tier: "vip", name: "VIP", text: "Minden kész tananyag, és havonta egy saját: a gyerek tankönyvi vagy füzetlapjaiból készítjük, csak a családotok látja." },
] as const;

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
  useEffect(() => { if (settled) for (const key of [billingKey, ownMaterialsKey]) void queryClient.invalidateQueries({ queryKey: key(playerId) }); }, [settled, dataUpdatedAt, queryClient, playerId]);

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
  // F12: egyszeri vásárlásnál az előfizetés már él, ezért a megrendelés terméke dönt.
  const purchase = order !== undefined && isPurchaseProduct(order.product);
  const waiting = orderId !== null && !settled && !orderFailed && (purchase || !view.subscription);
  return (
    <section aria-labelledby="family-billing" data-testid="family-billing">
      <h2 id="family-billing" className="mb-3 text-lg font-bold">Előfizetés</h2>
      <div role="status">
        {waiting && <Message testId="billing-waiting" title="A fizetés feldolgozás alatt van">Ez általában néhány másodperc. Nem kell újra fizetned, az oldal magától frissül.</Message>}
        {settled && order.status === "paid" && purchase && <Message testId="billing-thanks" title="Köszönjük, megkaptuk a fizetést!">A „Saját tananyagok” résznél már kérheted a tananyagot.</Message>}
        {orderId && settled && order.status === "paid" && !purchase && order.access && <Message testId="billing-thanks" title="Köszönjük, az előfizetésed él!">A gyerekek mostantól minden kész tananyagot megnyithatnak.</Message>}
        {(back === "megszakitva" || order?.status === "expired" && (purchase || !subscription)) && <Message testId="billing-aborted" title="A fizetés nem fejeződött be">Nem terheltünk semmit. Ha szeretnéd, kezdd újra lent.</Message>}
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
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Válassz csomagot</CardTitle>
        <CardDescription className="text-base">Mindkettő a család összes gyerekének szól.</CardDescription>
      </CardHeader>
      <CardContent>
        <CheckoutForm view={view} product={product} consents={CONSENTS} testId="form-billing"
          summary={<><strong>{tierName(product)}, {huf(PRODUCTS[product].huf)} {period(product)}.</strong> Ez a teljes, fizetendő ár. Automatikusan megújul, amíg le nem mondod. Ezen az oldalon bármikor lemondhatod.</>}
          choices={<>
            <fieldset>
              <legend className="mb-2 text-sm font-medium">Mit szeretnél?</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                {PACKS.map(({ tier: pack, name, text }) => (
                  <Choice key={pack} name={`${id}-tier`} value={pack} checked={tier === pack} onChoose={() => setProduct(`${pack}_${yearly ? "ev" : "ho"}`)} testId={`tier-${pack}`}>
                    <span><span className="block text-lg font-bold leading-tight">{name}</span><span className="text-sm">{text}</span></span>
                  </Choice>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="mb-2 text-sm font-medium">Hogyan fizetnél?</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                {([`${tier}_ho`, `${tier}_ev`] as const).map((code) => (
                  <Choice key={code} name={`${id}-product`} value={code} checked={product === code} onChoose={() => setProduct(code)} testId={`product-${code}`}>
                    <span><span className="block text-lg font-bold leading-tight">{huf(PRODUCTS[code].huf)}</span><span className="text-sm">{period(code)}{PRODUCTS[code].months === 12 ? `, havi ${huf(PRODUCTS[code].huf / 12)}` : ""}</span></span>
                  </Choice>
                ))}
              </div>
            </fieldset>
          </>} />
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
      <p className="text-sm" data-testid="billing-withdraw-until"><strong>{lastDay(until)}</strong> végéig indoklás nélkül elállhatsz, és visszakapod a teljes összeget.</p>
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

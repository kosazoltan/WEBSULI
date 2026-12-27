/** Előfizetés F12 (docs/specs/2026-12-27-elofizetes-f12-tananyag-vasarlas.md) — további saját tananyagok vásárlása és elállás a vásárlástól. */
import { useId, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CheckoutForm, Choice, day, huf, lastDay, Problem } from "@/components/CheckoutParts";
import { LegalLink } from "@/components/SiteFooter";
import { billingKey, withdrawPurchase, type BillingView } from "@/hooks/useBilling";
import { ownMaterialsKey } from "@/hooks/useOwnMaterials";
import { PRODUCTS, SELLABLE_PURCHASES, type PurchaseProduct } from "@shared/billing";
import { PURCHASE_MONTHS } from "@shared/own-materials";

const CONSENTS = {
  terms: <>Elfogadom az <LegalLink to="/aszf">általános szerződési feltételeket</LegalLink>, és elolvastam az <LegalLink to="/adatvedelem">adatkezelési tájékoztatót</LegalLink>.</>,
  immediateStart: "Kérem, hogy a tananyagot a lapok beküldése után azonnal kezdjétek készíteni.",
  withdrawalNotice: <>Elolvastam az <LegalLink to="/elallas">elállási tájékoztatót</LegalLink>: 14 napig indoklás nélkül elállhatok, amíg nem kértem tananyagot a vásárlásból.</>,
};

export function BuyMore({ view }: { view: BillingView }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [product, setProduct] = useState<PurchaseProduct>("sajat_1");
  const single = PRODUCTS.sajat_1.huf, { huf: price, materials } = PRODUCTS[product];
  if (!open) return <Button variant="outline" className="h-auto min-h-12 w-full whitespace-normal py-3 text-base" onClick={() => setOpen(true)} data-testid="own-buy">További tananyag vásárlása, {huf(single)}-tól</Button>;
  return (
    <Card>
      <CardHeader className="pb-4">
        <CardTitle className="text-xl">További saját tananyag</CardTitle>
        <CardDescription className="text-base">Egyszeri fizetés, nem újul meg. A fizetéstől {PURCHASE_MONTHS} hónapig használhatod fel.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <CheckoutForm view={view} product={product} consents={CONSENTS} testId="form-own-purchase"
          summary={<><strong>{materials} saját tananyag, {huf(price)}.</strong> Ez a teljes, fizetendő ár. Egyszer fizeted ki, az előfizetésed ára nem változik.</>}
          choices={
            <fieldset>
              <legend className="mb-2 text-sm font-medium">Hány tananyagot szeretnél?</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                {SELLABLE_PURCHASES.map((code) => (
                  <Choice key={code} name={`${id}-product`} value={code} checked={product === code} onChoose={() => setProduct(code)} testId={`product-${code}`}>
                    <span><span className="block text-lg font-bold leading-tight">{PRODUCTS[code].materials} tananyag, {huf(PRODUCTS[code].huf)}</span>{PRODUCTS[code].materials > 1 && <span className="text-sm">darabja {huf(PRODUCTS[code].huf / PRODUCTS[code].materials)}</span>}</span>
                  </Choice>
                ))}
              </div>
            </fieldset>
          } />
        <Button variant="ghost" className="min-h-11 w-full" onClick={() => setOpen(false)} data-testid="own-buy-close">Mégse</Button>
      </CardContent>
    </Card>
  );
}

type Purchase = NonNullable<BillingView["purchases"]>[number];
export function Purchases({ view, playerId }: { view: BillingView; playerId: string | null }) {
  if (!view.purchases?.length) return null;
  return <ul className="divide-y rounded-md border text-sm" aria-label="Vásárlások">{view.purchases.map((p) => <PurchaseItem key={p.id} purchase={p} billingName={view.address?.name ?? ""} playerId={playerId} />)}</ul>;
}

function PurchaseItem({ purchase: p, billingName, playerId }: { purchase: Purchase; billingName: string; playerId: string | null }) {
  const id = useId(), queryClient = useQueryClient(), title = `${PRODUCTS[p.product].materials} saját tananyag, ${huf(PRODUCTS[p.product].huf)}`;
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(billingName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    const failed = await withdrawPurchase(p.id, name.trim());
    if (!failed) await Promise.all([billingKey, ownMaterialsKey].map((key) => queryClient.invalidateQueries({ queryKey: key(playerId) })));
    setBusy(false);
    setError(failed);
    if (!failed) setOpen(false);
  };
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 p-4" data-testid="own-purchase">
      <div className="min-w-0 flex-1 basis-56">
        <p className="font-medium">{title}</p>
        <p data-testid="own-purchase-state">{p.withdrawal
          ? p.withdrawal.refundedAt ? "Elálltál a vásárlástól, az árát visszautaltuk." : `Megkaptuk az elállásodat. A teljes árat legkésőbb ${day(p.withdrawal.refundBy)} napjáig visszautaljuk.`
          : p.used ? "Már kértél belőle tananyagot. Amíg a kérésed sorra vár, visszavonhatod, és utána elállhatsz a vásárlástól." : `${lastDay(p.withdrawUntil!)} végéig indoklás nélkül elállhatsz a vásárlástól.`}</p>
      </div>
      {!p.withdrawal && !p.used && <Button variant="outline" className="min-h-11" onClick={() => { setError(null); setOpen(true); }} data-testid="own-purchase-withdraw">Elállás a vásárlástól</Button>}
      <AlertDialog open={open} onOpenChange={(next) => { if (!next && !busy) setOpen(false); }}>
        <AlertDialogContent className="text-foreground">
          <form onSubmit={(e) => void submit(e)} className="space-y-4">
            <AlertDialogHeader>
              <AlertDialogTitle>Elállás a vásárlástól</AlertDialogTitle>
              <AlertDialogDescription>A megvett tananyagokat ezután nem kérheted. A teljes árat 14 napon belül visszautaljuk ugyanoda, ahonnan fizettél. Az előfizetésed marad. Ez nem vonható vissza.</AlertDialogDescription>
            </AlertDialogHeader>
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-name`}>A neved</Label>
              <Input id={`${id}-name`} className="h-12 text-base md:text-base" value={name} maxLength={200} autoComplete="name" required onChange={(e) => setName(e.target.value)} data-testid="input-purchase-name" />
            </div>
            <p className="text-sm">Kijelentem, hogy elállok ettől a vásárlástól: {title}.</p>
            <Problem text={error} />
            <AlertDialogFooter>
              <AlertDialogCancel type="button" className="min-h-11" disabled={busy}>Mégse</AlertDialogCancel>
              <Button type="submit" variant="destructive" className="min-h-11" disabled={busy || !name.trim()} data-testid="own-purchase-confirm">{busy ? "Küldés…" : "Elállás megerősítése"}</Button>
            </AlertDialogFooter>
          </form>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}

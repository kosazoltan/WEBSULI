/** Előfizetés F4, F12 — a megrendelés közös részei: számlázási adatok, nyilatkozatok, átlépés a fizetőoldalra. */
import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { startCheckout, type BillingAddress, type BillingView } from "@/hooks/useBilling";
import type { ProductCode } from "@shared/billing";

export const huf = (amount: number) => `${amount.toLocaleString("hu-HU")} Ft`;
export const day = (iso: string) => new Date(iso).toLocaleDateString("hu-HU", { timeZone: "Europe/Budapest", year: "numeric", month: "long", day: "numeric" });
/** A határidő az utolsó nap végén éjfél, ezért az előző pillanat napját írjuk ki. */
export const lastDay = (until: string) => day(new Date(new Date(until).getTime() - 1).toISOString());

const FIELDS = [
  { key: "name", label: "Számlázási név", autoComplete: "name", max: 200, wide: true },
  { key: "postalCode", label: "Irányítószám", autoComplete: "postal-code", max: 4, wide: false },
  { key: "city", label: "Település", autoComplete: "address-level2", max: 100, wide: false },
  { key: "address", label: "Utca, házszám", autoComplete: "street-address", max: 200, wide: true },
] as const;
export type Consents = Readonly<Record<"terms" | "immediateStart" | "withdrawalNotice", ReactNode>>;
const KEYS = ["terms", "immediateStart", "withdrawalNotice"] as const;

export const Problem = ({ text }: { text: string | null }) => (text ? <p role="alert" className="text-sm font-medium text-destructive" data-testid="billing-error">{text}</p> : null);

/** A választott terméket (`choices`) a hívó rajzolja; innen lefelé minden megrendelés egyforma. */
export function CheckoutForm({ view, product, consents, summary, choices, testId }: { view: BillingView; product: ProductCode; consents: Consents; summary: ReactNode; choices: ReactNode; testId: string }) {
  const id = useId();
  const [address, setAddress] = useState<BillingAddress>({ name: view.address?.name ?? "", postalCode: view.address?.postalCode ?? "", city: view.address?.city ?? "", address: view.address?.address ?? "" });
  const [accepted, setAccepted] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Azonos űrlap ismételt küldése ugyanaz a megrendelés (dupla kattintás, hálózati hiba); módosított űrlapé új.
  const attempt = useRef<{ form: string; key: string } | null>(null);
  const ready = FIELDS.every(({ key }) => address[key].trim()) && KEYS.every((key) => accepted[key]);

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
    <form onSubmit={(e) => void submit(e)} className="space-y-5" data-testid={testId}>
      {choices}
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
        {KEYS.map((key) => (
          <label key={key} className="flex min-h-14 cursor-pointer items-start gap-3 p-4 text-sm leading-snug">
            <Checkbox className="mt-0.5 h-5 w-5" checked={accepted[key] === true} onCheckedChange={(on) => setAccepted((a) => ({ ...a, [key]: on === true }))} data-testid={`billing-consent-${key}`} />
            <span>{consents[key]}</span>
          </label>
        ))}
      </div>
      {view.termsVersion === "tervezet" && <p className="rounded-md border border-amber-500/60 bg-amber-50 p-3 text-sm text-amber-950" data-testid="billing-draft-note">Próbaüzem: a szerződési feltételek és az elállási tájékoztató végleges szövege még készül.</p>}
      <p className="text-base" data-testid="billing-summary">{summary}</p>
      <Problem text={error} />
      <Button type="submit" className="h-auto min-h-12 w-full whitespace-normal py-3 text-base" disabled={busy || !ready} data-testid="button-order">{busy ? "Átirányítás a fizetéshez…" : "Fizetési kötelezettséggel járó megrendelés"}</Button>
      <p className="text-sm text-muted-foreground">Bankkártyával, Apple Pay-jel vagy Google Pay-jel fizethetsz a Stripe biztonságos oldalán. A kártyaadataidat mi nem látjuk.</p>
    </form>
  );
}

/** Egy választható csomag vagy darabszám. */
export function Choice({ name, value, checked, onChoose, testId, children }: { name: string; value: string; checked: boolean; onChoose: () => void; testId: string; children: ReactNode }) {
  return (
    <label className={`flex min-h-16 cursor-pointer items-center gap-3 rounded-md border-2 p-4 focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 ${checked ? "border-primary bg-primary/5" : "border-input"}`}>
      <input type="radio" name={name} value={value} checked={checked} onChange={onChoose} className="h-5 w-5 shrink-0 accent-primary" data-testid={testId} />
      {children}
    </label>
  );
}

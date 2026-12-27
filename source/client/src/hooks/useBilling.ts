/** Előfizetés F4 a kliensen (docs/specs/2026-12-26-elofizetes-f4-f5-szuloi-fizetes.md). A hozzáférésről mindig a szerver dönt. */
import { useQuery } from "@tanstack/react-query";
import { FAMILY_KEY, playerWrite, type WriteResult } from "@/hooks/usePlayer";
import type { ProductCode, PurchaseProduct, SubscriptionProduct, SubscriptionState } from "@shared/billing";

export const BILLING_KEY = FAMILY_KEY.replace(/\/family$/, "/billing");
export type BillingAddress = { name: string; postalCode: string; city: string; address: string };
export type BillingView = {
  enabled: boolean; termsVersion: string; address: BillingAddress | null; payments: { amountHuf: number; paidAt: string; invoiceNumber?: string | null; stornoNumber?: string | null }[];
  subscription: { product: SubscriptionProduct; state: SubscriptionState; periodEnd: string; graceUntil: string | null; cancelAtPeriodEnd: boolean } | null;
  /** Eddig a pillanatig lehet elállni; null: nincs mitől. */
  withdrawUntil: string | null;
  withdrawal: { receivedAt: string; refundBy: string; refundedAt: string | null; stopped: boolean } | null;
  /** F12: egyszeri vásárlások, amíg el lehet állni tőlük, illetve a friss elállások. Élesítés közben a régi kiszolgáló még nem küldi. */
  purchases?: { id: string; product: PurchaseProduct; paidAt: string; withdrawUntil: string | null; used: boolean; withdrawal: { receivedAt: string; refundBy: string; refundedAt: string | null } | null }[];
};
export const billingKey = (playerId: string | null) => [BILLING_KEY, playerId ?? "vendeg"] as const;

async function get<T>(url: string): Promise<T> {
  const res = await fetch(url, { credentials: "include", headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

export const useBilling = (playerId: string | null) => useQuery<BillingView>({ queryKey: billingKey(playerId), queryFn: () => get<BillingView>(BILLING_KEY), retry: 1 });

/** A fizetés utáni állapot: 2 másodpercenként kérdez, amíg a megrendelés függőben van; legfeljebb 2 percig. */
export const useOrder = (orderId: string | null) => useQuery<{ status: "pending" | "paid" | "expired"; product: ProductCode; access: boolean }>({
  queryKey: [BILLING_KEY, "orders", orderId], enabled: orderId !== null, retry: 2, queryFn: () => get(`${BILLING_KEY}/orders/${encodeURIComponent(orderId!)}`),
  refetchInterval: (query) => (query.state.data?.status === "pending" && query.state.dataUpdateCount < 60 ? 2_000 : false),
});

const MESSAGES: Record<string, string> = {
  ALREADY_SUBSCRIBED: "Már van élő előfizetésed. Frissítsd az oldalt!",
  VIP_ONLY: "További saját tananyagot élő VIP csomag mellé vásárolhatsz.",
  JUST_PAID: "Az előző fizetésed közben beérkezett. Frissítsd az oldalt, mielőtt újra vásárolsz!",
  NO_PURCHASE: "Ettől a vásárlástól itt már nem lehet elállni. Frissítsd az oldalt!",
  PURCHASE_USED: "Ebből a vásárlásból már kértél tananyagot. Ha a kérés még sorra vár, előbb vond vissza!",
  BAD_ADDRESS: "Nézd át a számlázási adatokat! Az irányítószám négy számjegy.",
  CONSENT_REQUIRED: "A megrendeléshez mindhárom nyilatkozat kell.",
  NO_FAMILY: "Előbb nyisd meg a családi fiókot!",
  NO_SUBSCRIPTION: "Nincs élő előfizetésed. Frissítsd az oldalt!",
  WITHDRAWAL_EXPIRED: "Az elállás határideje lejárt. Az előfizetést továbbra is bármikor lemondhatod.",
  PRICE_MISMATCH: "A fizetés most nem indítható. Már dolgozunk rajta, próbáld újra később!",
  PROVIDER_UNAVAILABLE: "A fizetési szolgáltató most nem érhető el. Próbáld újra egy kicsit később! Nem terheltünk semmit.",
  DISABLED: "Az előfizetés most nem elérhető.",
};
const problem = ({ status, data }: WriteResult): string => MESSAGES[String(data?.code)]
  ?? (status === 0 ? "Nem sikerült elérni a szervert. Nézd meg, van-e internet, és próbáld újra!" : status === 401 ? "Lejárt a belépésed. Lépj be újra!"
    : status === 429 ? "Túl sok kérés. Próbáld újra egy kicsit később!" : "Valami elromlott. Próbáld újra egy kicsit később!");

export type OrderForm = BillingAddress & { product: ProductCode };
/** `retry`: ugyanazzal a kulccsal megismételhető-e; különben új megrendelés kell. */
export async function startCheckout(form: OrderForm, idempotencyKey: string): Promise<{ url: string } | { problem: string; retry: boolean }> {
  const { product, ...address } = form;
  const result = await playerWrite(`${BILLING_KEY}/checkout`, { product, address, idempotencyKey, terms: true, immediateStart: true, withdrawalNotice: true });
  const url = result.data?.url;
  // Kizárólag a Stripe fizetőoldalára lépünk át.
  if (result.status === 200 && typeof url === "string" && url.startsWith("https://checkout.stripe.com/")) return { url };
  if (result.data?.code === "KEY_REUSED") return { problem: "Ez a megrendelés közben lezárult. Nyomd meg újra a gombot!", retry: false };
  return { problem: problem(result), retry: true };
}

export async function setCancel(cancel: boolean): Promise<string | null> {
  const result = await playerWrite(`${BILLING_KEY}/cancel`, { cancel });
  return result.status === 200 ? null : problem(result);
}

export async function withdraw(name: string): Promise<string | null> {
  const result = await playerWrite(`${BILLING_KEY}/withdraw`, { name, confirm: true });
  return result.status === 200 ? null : problem(result);
}

export async function withdrawPurchase(orderId: string, name: string): Promise<string | null> {
  const result = await playerWrite(`${BILLING_KEY}/withdraw-purchase`, { orderId, name, confirm: true });
  return result.status === 200 ? null : problem(result);
}

export async function cardUpdateUrl(): Promise<{ url: string } | { problem: string }> {
  const result = await playerWrite(`${BILLING_KEY}/card`, {}), url = result.data?.url;
  return result.status === 200 && typeof url === "string" && url.startsWith("https://billing.stripe.com/") ? { url } : { problem: problem(result) };
}

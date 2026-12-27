/**
 * Előfizetés F3 — a csomagok árának létrehozása a Stripe-ban, ismételhetően: a már jól álló ár marad, eltérő ár mellett hibával megáll.
 * Futtatás (a kulcs a környezetből, soha nem a parancssorból): npx tsx scripts/stripe-prices.ts
 */
import { PRICE_VERSION, PRODUCTS, SELLABLE_PRODUCTS, SELLABLE_PURCHASES, priceLookupKey, toProviderAmount } from "../shared/billing";
import { encodeForm, STRIPE_API_VERSION } from "../server/billing/stripe-client";
import { priceMatches } from "../server/billing/service";
import type { StripePrice } from "../server/billing/stripe-client";

const NAMES = { alap_ho: "WebSuli Alap – havi", alap_ev: "WebSuli Alap – éves", vip_ho: "WebSuli VIP – havi", vip_ev: "WebSuli VIP – éves", sajat_1: "WebSuli – 1 saját tananyag", sajat_3: "WebSuli – 3 saját tananyag" } as const;
const secret = (process.env.STRIPE_SECRET_KEY ?? "").trim();
if (!/^(sk|rk)_(test|live)_/.test(secret)) throw new Error("Hiányzik a STRIPE_SECRET_KEY környezeti változó.");
if (/_live_/.test(secret) && process.env.STRIPE_PRICES_LIVE !== "igen") throw new Error("Éles kulcs: a futtatáshoz STRIPE_PRICES_LIVE=igen is kell.");

async function call<T>(method: "GET" | "POST", path: string, params: Parameters<typeof encodeForm>[0], key?: string): Promise<T> {
  const form = encodeForm(params);
  const res = await fetch(`https://api.stripe.com/v1/${path}${method === "GET" ? `?${form}` : ""}`, {
    method, headers: { authorization: `Bearer ${secret}`, "stripe-version": STRIPE_API_VERSION, ...(key ? { "idempotency-key": key } : {}) }, ...(method === "POST" ? { body: form } : {}),
  });
  if (!res.ok) throw new Error(`Stripe-hiba: ${res.status} (${path})`);
  return await res.json() as T;
}

for (const code of [...SELLABLE_PRODUCTS, ...SELLABLE_PURCHASES]) {
  const listed = PRODUCTS[code];
  const lookup = priceLookupKey(code);
  const [found] = (await call<{ data: StripePrice[] }>("GET", "prices", { lookup_keys: [lookup], active: true })).data;
  if (found && !priceMatches(code, found)) throw new Error(`Eltérő ár a Stripe-ban: ${lookup}. Kézi ellenőrzés kell, nem írom felül.`);
  if (!found) {
    await call("POST", "prices", {
      currency: "huf", unit_amount: toProviderAmount("stripe", PRODUCTS[code].huf), ...("months" in listed ? { recurring: { interval: listed.months === 12 ? "year" : "month" } } : {}),
      lookup_key: lookup, metadata: { websuli_product: code }, product_data: { name: NAMES[code] },
    }, `price-${lookup}-${PRICE_VERSION}`);
  }
  console.log(`${found ? "rendben" : "létrehozva"}: ${lookup} – ${PRODUCTS[code].huf} Ft`);
}

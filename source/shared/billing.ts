/**
 * Előfizetés F2 (docs/specs/2026-12-26-elofizetes-f2-adatmodell.md): csomagok, összegek, állapotok, jogosultság. Tiszta függvények, az időt
 * mindig a hívó adja; szolgáltatói hívás nincs benne.
 */
export type AccessTier = "none" | "alap" | "vip";
export type BillingProvider = "stripe" | "paypal";
type Product = { huf: number; tier: Exclude<AccessTier, "none">; months: 1 | 12 } | { huf: number; materials: 1 | 3 };

/** Bruttó árak egész forintban. Árváltozásnál a változat is változik: a megrendelés mindkettőt rögzíti. */
export const PRICE_VERSION = "2026-12";
export const PRODUCTS = {
  alap_ho: { huf: 2_990, tier: "alap", months: 1 },
  alap_ev: { huf: 24_900, tier: "alap", months: 12 },
  vip_ho: { huf: 7_990, tier: "vip", months: 1 },
  vip_ev: { huf: 69_900, tier: "vip", months: 12 },
  sajat_1: { huf: 4_990, materials: 1 },
  sajat_3: { huf: 12_990, materials: 3 },
} as const satisfies Record<string, Product>;
export type ProductCode = keyof typeof PRODUCTS;
export type SubscriptionProduct = { [K in ProductCode]: (typeof PRODUCTS)[K] extends { tier: string } ? K : never }[ProductCode];
export const isSubscriptionProduct = (code: string): code is SubscriptionProduct => Object.hasOwn(PRODUCTS, code) && "tier" in PRODUCTS[code as ProductCode];

/** A Stripe a forintot két tizedessel várja (2 990 Ft = 299000), a PayPal tizedes nélkül. Az átváltás csak itt történhet. */
const MINOR_UNITS: Readonly<Record<BillingProvider, number>> = { stripe: 100, paypal: 1 };
const assertAmount = (value: number): void => { if (!Number.isSafeInteger(value) || value <= 0) throw new RangeError("Az összeg pozitív egész szám."); };

export function toProviderAmount(provider: BillingProvider, huf: number): number {
  assertAmount(huf);
  const amount = huf * MINOR_UNITS[provider];
  assertAmount(amount);
  return amount;
}

/** Nem egész forintnak megfelelő összeg hiba: kerekítéssel soha nem tüntetünk el eltérést. */
export function fromProviderAmount(provider: BillingProvider, amount: number): number {
  assertAmount(amount);
  const huf = amount / MINOR_UNITS[provider];
  assertAmount(huf);
  return huf;
}

export const SUBSCRIPTION_STATES = ["pending", "active", "past_due", "suspended", "expired", "ended", "revoked"] as const;
export type SubscriptionState = (typeof SUBSCRIPTION_STATES)[number];
/** Az élő állapotok; fiókonként egy ilyen sor lehet (az adatbázis részleges egyedi indexe is ezt a listát használja). */
export const LIVE_STATES = ["pending", "active", "past_due", "suspended"] as const satisfies readonly SubscriptionState[];

const NEXT: Readonly<Record<SubscriptionState, readonly SubscriptionState[]>> = {
  pending: ["active", "expired"],
  active: ["past_due", "ended", "revoked", "suspended"],
  past_due: ["active", "ended"],
  suspended: ["active", "ended"],
  expired: [], ended: [], revoked: [],
};
export const canTransition = (from: SubscriptionState, to: SubscriptionState): boolean => NEXT[from].includes(to);

/** A Stripe előfizetés-állapota a miénkre fordítva; ismeretlen állapot (pl. próbaidő, szünet – nem használjuk) → null, nem hozzáférés. */
export function stateFromStripe(status: string): SubscriptionState | null {
  switch (status) {
    case "incomplete": return "pending";
    case "incomplete_expired": return "expired";
    case "active": return "active";
    case "past_due": return "past_due";
    case "unpaid": case "canceled": return "ended";
    default: return null;
  }
}

const DAY_MS = 86_400_000;
/** A sikertelen megújítás türelmi ideje. */
export const GRACE_DAYS = 14;
/** Ennyit várunk a megújítás visszaigazolására (késő webhook, napi egyeztetés), mielőtt a kifizetett időszak vége után zárunk. */
export const RENEWAL_SLACK_DAYS = 3;
export const addDays = (from: Date, days: number): Date => new Date(from.getTime() + days * DAY_MS);

export type SubscriptionView = { product: SubscriptionProduct; state: SubscriptionState; periodEnd: Date; graceUntil: Date | null; cancelAtPeriodEnd: boolean };
export type Entitlement = { tier: AccessTier; until: Date | null };
const NO_ACCESS: Entitlement = { tier: "none", until: null };

/** Az EGYETLEN hely, amely az előfizetésből hozzáférést mond. A határidő pillanatában már nincs hozzáférés. */
export function entitlementOf(sub: SubscriptionView | null, now: Date): Entitlement {
  if (!sub) return NO_ACCESS;
  let until: Date | null = null;
  if (sub.state === "active") until = sub.cancelAtPeriodEnd ? sub.periodEnd : addDays(sub.periodEnd, RENEWAL_SLACK_DAYS);
  if (sub.state === "past_due") until = sub.graceUntil;
  return until && now < until ? { tier: PRODUCTS[sub.product].tier, until } : NO_ACCESS;
}

/** Ami ma megvásárolható. A VIP a saját tananyag feltöltésével és családon belüli láthatóságával kerül ide. */
export const SELLABLE_PRODUCTS: readonly SubscriptionProduct[] = ["alap_ho", "alap_ev"];

/** A megrendeléskor elfogadott szövegek változata; a jogilag jóváhagyott szöveg dátuma kerül ide. „tervezet” mellett élesben nincs vásárlás. */
export const BILLING_TERMS_VERSION: string = "tervezet";

/** A Stripe-ban ezzel a kulccsal áll az ár; árváltozásnál új kulcs, így a régi előfizető a régi árán marad. */
export const priceLookupKey = (product: SubscriptionProduct): string => `websuli_${product}_${PRICE_VERSION}`;

/** Ami a fizetés éles bekapcsolásáig hátravan. Amíg a lista nem üres, a fizetés és a tartalomzár élesben hatástalan. */
export const BILLING_LAUNCH_BLOCKERS: readonly string[] = [
  "a Stripe-kapcsolat próbája valódi próbafiókkal",
  "számlázás és áfabeállítás", "elállás és visszatérítés", "végleges jogi szövegek",
];

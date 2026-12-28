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
export type PurchaseProduct = Exclude<ProductCode, SubscriptionProduct>;
export const isSubscriptionProduct = (code: string): code is SubscriptionProduct => Object.hasOwn(PRODUCTS, code) && "tier" in PRODUCTS[code as ProductCode];

/** F12: egyszeri vásárlás (saját tananyag darabra). */
export const isPurchaseProduct = (code: string): code is PurchaseProduct => Object.hasOwn(PRODUCTS, code) && "materials" in PRODUCTS[code as ProductCode];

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
  past_due: ["active", "ended", "revoked", "suspended"],
  suspended: ["active", "past_due", "ended", "revoked"],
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

/** F6: az áfakezelés a könyvelő döntése szerint; alapérték szándékosan nincs. */
export const VAT_SETTINGS = ["27", "AAM"] as const;
export type VatSetting = (typeof VAT_SETTINGS)[number];

/** F7: az elállás és a pénz visszaadásának határideje napban. */
export const WITHDRAWAL_DAYS = 14;
export const refundDeadline = (receivedAt: Date): Date => addDays(receivedAt, WITHDRAWAL_DAYS);

const BUDAPEST = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Budapest", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const FIXED_HOLIDAYS = new Set(["01-01", "03-15", "05-01", "08-20", "10-23", "11-01", "12-25", "12-26"]);
/** Húsvétvasárnap a Gergely-naptárban (UTC éjfél). */
function easter(year: number): Date {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  return new Date(Date.UTC(year, Math.floor((h + l - 7 * m + 114) / 31) - 1, ((h + l - 7 * m + 114) % 31) + 1));
}
/** `date`: a naptári nap UTC éjfélként. Nagypéntek, húsvéthétfő, pünkösdhétfő is munkaszüneti nap. */
const isRestDay = (date: Date): boolean => [0, 6].includes(date.getUTCDay()) || FIXED_HOLIDAYS.has(date.toISOString().slice(5, 10))
  || [-2, 1, 50].some((offset) => addDays(easter(date.getUTCFullYear()), offset).getTime() === date.getTime());

/**
 * F7: eddig a pillanatig (ezt már nem beleértve) lehet elállni. A szerződéskötés napja nem számít; a 14. nap vége magyar idő szerint, és ha az
 * nem munkanap, a következő munkanap vége.
 */
export function withdrawalDeadline(contractAt: Date): Date {
  let last = addDays(new Date(`${BUDAPEST.format(contractAt).slice(0, 10)}T00:00:00Z`), WITHDRAWAL_DAYS);
  while (isRestDay(last)) last = addDays(last, 1);
  const midnight = addDays(last, 1), wanted = `${midnight.toISOString().slice(0, 10)} 00:00`;
  // Magyarországon a helyi éjfél 1 vagy 2 órával előzi meg az UTC éjfélt.
  return [2, 1].map((hours) => new Date(midnight.getTime() - hours * 3_600_000)).find((at) => BUDAPEST.format(at) === wanted)!;
}

/** Ami ma megvásárolható. */
export const SELLABLE_PRODUCTS: readonly SubscriptionProduct[] = ["alap_ho", "alap_ev", "vip_ho", "vip_ev"];
/** Élő VIP csomag mellett, egyszeri fizetéssel. */
export const SELLABLE_PURCHASES: readonly PurchaseProduct[] = ["sajat_1", "sajat_3"];

/** A megrendeléskor elfogadott szövegek változata; a jogilag jóváhagyott szöveg dátuma kerül ide. „tervezet” mellett élesben nincs vásárlás. */
export const BILLING_TERMS_VERSION: string = "tervezet";

/** A Stripe-ban ezzel a kulccsal áll az ár; árváltozásnál új kulcs, így a régi előfizető a régi árán marad. */
export const priceLookupKey = (product: ProductCode): string => `websuli_${product}_${PRICE_VERSION}`;

/** Ami a fizetés éles bekapcsolásáig hátravan. Amíg a lista nem üres, a fizetés és a tartalomzár élesben hatástalan. */
export const BILLING_LAUNCH_BLOCKERS: readonly string[] = [
  "a Stripe-kapcsolat próbája valódi próbafiókkal",
  "a számlázó próbája valódi Számlázz.hu-próbafiókkal", "végleges jogi szövegek",
];

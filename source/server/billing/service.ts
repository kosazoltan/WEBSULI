/**
 * Előfizetés F3 (docs/specs/2026-12-26-elofizetes-f3-stripe.md) — a fizetés menete. Hozzáférést csak a Stripe-tól lekért állapot ad; az esemény
 * tartalmát nem használjuk. Napló és értesítés: csak azonosító, típus és hibakód — név, cím, e-mail soha.
 */
import {
  PRICE_VERSION, PRODUCTS, addDays, entitlementOf, fromProviderAmount, isPurchaseProduct, isSubscriptionProduct, priceLookupKey, stateFromStripe, toProviderAmount,
  type ProductCode, type PurchaseProduct,
} from "@shared/billing";
import { FRONTEND_FAMILY_PATH } from "@shared/family";
import { buildBillingMail, buildPurchaseMail, dueMails } from "./mails";
import { StripeError, type StripeClient, type StripePrice, type StripeSession, type StripeSubscription } from "./stripe-client";
import type { BillingAddress, BillingStore, Order, StoredEvent } from "./store";
import { createWithdrawalRunner, type WithdrawalStore } from "./withdrawals";

const MINUTE_MS = 60_000;
/** A fizetőoldal élettartama (a Stripe legalább 30 percet kér; a határidő a megrendeléstől számít, így az ismétlés is azonos kérés). */
const CHECKOUT_TTL_MS = 60 * MINUTE_MS;
export const MAX_ATTEMPTS = 12;

export type CheckoutError = "ALREADY_SUBSCRIBED" | "VIP_ONLY" | "JUST_PAID" | "KEY_REUSED" | "PRICE_MISMATCH" | "PROVIDER_UNAVAILABLE";
export type CheckoutResult = { ok: true; url: string; orderId: string } | { ok: false; code: CheckoutError };
export type ChangeResult = { ok: true } | { ok: false; code: "NO_SUBSCRIPTION" | "PROVIDER_UNAVAILABLE" };

const OPEN_DISPUTE = ["needs_response", "under_review", "appeal_needs_response", "appeal_under_review"], CLOSED_DISPUTE = ["won", "prevented", "warning_closed"];

/** Nem ismételhető hiba: az esemény félre kerül, az admin értesítést kap. */
class SetAside extends Error { constructor(readonly code: string) { super(code); this.name = "SetAside"; } }

/** Az ár megfelel-e a saját listának (összeg, pénznem, időszak; az egyszeri vásárlásnak nincs időszaka). */
export function priceMatches(product: ProductCode, price: StripePrice): boolean {
  const listed = PRODUCTS[product];
  const period = "months" in listed ? price.recurring?.interval === (listed.months === 12 ? "year" : "month") && price.recurring.interval_count === 1 : price.recurring === null;
  return price.active && price.currency === "huf" && price.unit_amount === toProviderAmount("stripe", listed.huf) && period && price.metadata.websuli_product === product;
}

export type BillingDeps = {
  store: BillingStore; withdrawals: WithdrawalStore; stripe: StripeClient; baseUrl: () => string; termsVersion: string;
  /** Értesítés az adminnak; a hívó dolga, hogy a hibája ne állítsa meg a feldolgozást. */
  notify: (subject: string, detail: string) => void;
  log?: (message: string) => void;
  /** Levél a szülőnek; a hibája dobott kivétel (a következő futás pótolja). */
  mail: (ownerId: string, mail: { subject: string; html: string; text: string }, idempotencyKey: string) => Promise<void>;
  /** F12: a kifizetett egységek jóváírása, ismételhetően; hamis, ha a vevőnek már nincs családi fiókja. */
  grantPurchase: (order: { id: string; accountId: string; product: PurchaseProduct }, paidAt: Date) => Promise<boolean>;
};

export function createBillingService(deps: BillingDeps) {
  const { store, stripe } = deps;
  const log = deps.log ?? (() => undefined);

  async function syncOnce(externalId: string, now: Date): Promise<{ sub: StripeSubscription; accountId: string; duplicate: boolean }> {
    const sub = await stripe.getSubscription(externalId);
    const accountId = await store.accountIdByCustomer(sub.customer);
    if (!accountId) throw new SetAside("UNKNOWN_CUSTOMER");
    const [item, extra] = sub.items.data, product = item?.price.metadata.websuli_product ?? "";
    if (!item || extra || !isSubscriptionProduct(product)) throw new SetAside("UNKNOWN_PRODUCT");
    const state = stateFromStripe(sub.status);
    if (!state) throw new SetAside("UNKNOWN_STATE");
    const saved = await store.saveSubscription({
      accountId, provider: "stripe", externalId: sub.id, product, state, periodStart: new Date(item.current_period_start * 1000), periodEnd: new Date(item.current_period_end * 1000),
      cancelAtPeriodEnd: sub.cancel_at_period_end || sub.cancel_at !== null,
    }, now);
    if (saved.ok) return { sub, accountId, duplicate: false };
    if (saved.code === "ALREADY_LIVE") return { sub, accountId, duplicate: true };
    throw new SetAside(saved.code);
  }

  /** Az előfizetés sora a Stripe aktuális állapotából; előfizetésenként egyszerre egy futás (különben régebbi állapot írhatná felül az újat). */
  const syncSubscription = (externalId: string, now: Date) => store.withLock("sub", externalId, async () => {
    const first = await syncOnce(externalId, now);
    if (!first.duplicate) return first;
    // A fióknak már van élő előfizetése: a másodikat nem terheljük tovább. A befizetett összeget kézzel kell visszaadni.
    await stripe.cancelNow(externalId);
    deps.notify("Második előfizetés lemondva", `Egy szülő kétszer fizetett elő. A második előfizetést lemondtam, az összegét vissza kell adni. Stripe-azonosító: ${externalId}`);
    return syncOnce(externalId, now);
  });

  async function syncInvoice(invoiceId: string, now: Date): Promise<void> {
    const invoice = await stripe.getInvoice(invoiceId);
    const subscriptionId = invoice.parent?.subscription_details?.subscription;
    if (!subscriptionId) return; // nem előfizetés számlája (kézi tétel a Stripe-felületen)
    const { accountId, sub } = await syncSubscription(subscriptionId, now);
    if (invoice.status !== "paid" || invoice.amount_paid === 0) return;
    let amountHuf: number;
    try { amountHuf = fromProviderAmount("stripe", invoice.amount_paid); } catch { throw new SetAside("BAD_AMOUNT"); }
    if (invoice.currency !== "huf") throw new SetAside("BAD_AMOUNT");
    const fresh = await store.recordPayment({ accountId, provider: "stripe", externalId: invoice.id, subscriptionExternalId: sub.id, amountHuf, paidAt: new Date((invoice.status_transitions.paid_at ?? now.getTime() / 1000) * 1000) });
    const price = sub.items.data[0]?.price.unit_amount;
    if (fresh && price !== invoice.amount_paid) deps.notify("Eltérő összegű fizetés", `A befizetett összeg (${amountHuf} Ft) eltér a csomag árától. Számla a Stripe-ban: ${invoice.id}`);
  }

  /** Azonnali lemondás; ha a szolgáltatónál már nem él, az nem hiba. */
  async function cancelQuietly(externalId: string): Promise<void> {
    try { await stripe.cancelNow(externalId); } catch (error) { if (!(error instanceof StripeError) || error.status < 400 || error.status >= 500 || error.status === 429) throw error; }
  }

  async function stopNow(externalId: string, now: Date): Promise<StripeSubscription> {
    await cancelQuietly(externalId);
    const { sub } = await syncSubscription(externalId, now);
    if (stateFromStripe(sub.status) !== "ended") throw new StripeError(0, "still_live");
    return sub;
  }

  /** F6: vitatott fizetés. A vita állapotát a Stripe-tól kérdezzük, így az események sorrendje nem számít. */
  async function applyDispute(disputeId: string, now: Date): Promise<void> {
    const dispute = await stripe.getDispute(disputeId), open = OPEN_DISPUTE.includes(dispute.status), lost = dispute.status === "lost", over = CLOSED_DISPUTE.includes(dispute.status);
    let result = "a hozzáférés nem változott";
    if (dispute.payment_intent && (open || lost || over)) {
      for (const invoiceId of await stripe.invoicesOfIntent(dispute.payment_intent)) {
        const externalId = (await stripe.getInvoice(invoiceId)).parent?.subscription_details?.subscription;
        if (!externalId || !await store.setDispute(externalId, open ? now : null)) continue;
        if (lost) await stopNow(externalId, now); else await syncSubscription(externalId, now);
        result = open ? "a hozzáférés a vita végéig szünetel" : lost ? "az előfizetés megszűnt; a bizonylatról kérdezd a könyvelőt" : "a vita lezárult, a hozzáférés az előfizetés állapota szerint él";
      }
    }
    if (dispute.payment_intent && (open || lost || over) && await store.setOrderDispute(dispute.payment_intent, over ? null : now)) {
      result = over ? "a vita lezárult, a megvett tananyagok újra kérhetők" : "a vásárlásból még nem kért tananyagok nem használhatók fel";
    }
    deps.notify("Vitatott fizetés a Stripe-ban", `Vita: ${dispute.id}, állapot: ${dispute.status}; ${result}. A bizonyítékot a Stripe felületén, a megadott határidőig kell feltölteni.`);
  }

  const withdrawals = createWithdrawalRunner({
    store: deps.withdrawals, locks: store, stripe, baseUrl: deps.baseUrl, mail: deps.mail, notify: deps.notify, log,
    async stop(externalId, now) {
      const sub = await stopNow(externalId, now);
      if (sub.latest_invoice) await syncInvoice(sub.latest_invoice, now);
    },
  });

  /** F12: egyszeri vásárlás. Minden lépés ismételhető; a megrendelés zárul utoljára, így a megszakadt futást a következő befejezi. */
  async function applyPurchase(order: Order & { product: PurchaseProduct }, session: StripeSession, now: Date): Promise<void> {
    if (order.status !== "pending" || session.status === "open") return;
    if (session.status === "expired") return store.closeOrder(order.id, "expired");
    if (session.payment_status !== "paid") return; // a bank még dolgozik rajta: a függő megrendelést az egyeztetés újra lekérdezi
    let amountHuf: number;
    try { amountHuf = fromProviderAmount("stripe", session.amount_total ?? 0); } catch { throw new SetAside("BAD_AMOUNT"); }
    if (session.currency !== "huf" || !session.payment_intent) throw new SetAside("BAD_AMOUNT");
    const fresh = await store.recordPayment({ accountId: order.accountId, provider: "stripe", externalId: session.payment_intent, subscriptionExternalId: null, orderId: order.id, amountHuf, paidAt: now });
    if (fresh && amountHuf !== PRODUCTS[order.product].huf) deps.notify("Eltérő összegű fizetés", `A befizetett összeg (${amountHuf} Ft) eltér a lista árától. Fizetés a Stripe-ban: ${session.payment_intent}`);
    if (!await deps.grantPurchase(order, now)) deps.notify("Vásárlás családi fiók nélkül", `Saját tananyagot fizetett egy szülő, akinek már nincs családi fiókja. Az összeget vissza kell adni. Fizetés a Stripe-ban: ${session.payment_intent}`);
    await store.closeOrder(order.id, "paid");
  }

  /** A fizetőoldal állapotának átvezetése a megrendelésre; teljesült fizetésnél az előfizetésére is. */
  async function applySession(order: Order | null, session: StripeSession, now: Date): Promise<void> {
    if (order && isPurchaseProduct(order.product)) return applyPurchase({ ...order, product: order.product }, session, now);
    if (!order && session.mode === "payment" && session.status === "complete") throw new SetAside("UNKNOWN_ORDER");
    if (session.status === "complete" && session.subscription) {
      const { sub } = await syncSubscription(session.subscription, now);
      if (sub.latest_invoice) await syncInvoice(sub.latest_invoice, now);
    }
    if (order && session.status !== "open") await store.closeOrder(order.id, session.status === "complete" ? "paid" : "expired");
  }

  async function handle(event: StoredEvent, now: Date): Promise<void> {
    if (event.type.startsWith("customer.subscription.")) return void await syncSubscription(event.objectId, now);
    if (event.type.startsWith("checkout.session.")) return applySession(await store.orderByCheckout(event.objectId), await stripe.getSession(event.objectId), now);
    if (event.type.startsWith("invoice.")) return syncInvoice(event.objectId, now);
    if (event.type.startsWith("refund.") && (await withdrawals.onRefundEvent(event.objectId, now) || event.type === "refund.updated")) return;
    if (event.type.startsWith("charge.dispute.")) return applyDispute(event.objectId, now);
    // A Stripe felületén indított és meghiúsult visszatérítés: kézi teendő.
    deps.notify("Fizetési teendő a Stripe-ban", `Esemény: ${event.type}, azonosító: ${event.objectId}`);
  }

  /** Lezárja a megrendelés nyitott fizetőoldalát. `complete`: közben kifizették. */
  async function closeCheckout(order: Order, now: Date): Promise<"closed" | "complete"> {
    if (!order.checkoutId) { await store.closeOrder(order.id, "expired"); return "closed"; }
    let session = await stripe.getSession(order.checkoutId);
    if (session.status === "open") {
      try { session = await stripe.expireSession(order.checkoutId); } catch (error) {
        // A lekérdezés és a lezárás között fizethettek: a friss állapot dönt.
        session = await stripe.getSession(order.checkoutId);
        if (session.status === "open") throw error;
      }
    }
    await applySession(order, session, now);
    return session.status === "complete" ? "complete" : "closed";
  }

  const providerDown = (error: unknown): { ok: false; code: "PROVIDER_UNAVAILABLE" } => {
    if (!(error instanceof StripeError)) throw error;
    log(`[BILLING] a szolgáltató nem teljesítette a kérést: ${error.status} ${error.code}`);
    return { ok: false, code: "PROVIDER_UNAVAILABLE" };
  };

  async function cancelOrphans(now: Date): Promise<void> {
    const orders = (await store.pendingOrders({ createdBefore: new Date(0) })).filter((o) => o.orphan);
    for (const order of orders) await guarded("gazdátlan megrendelés", () => closeCheckout(order, now));
    for (const sub of (await store.subscriptionsToCheck(new Date(0))).filter((s) => s.orphan)) {
      await guarded("gazdátlan előfizetés", async () => {
        await cancelQuietly(sub.externalId);
        await syncSubscription(sub.externalId, now);
      });
    }
    await store.dropUnusedOrphans();
  }

  /** Egy tétel hibája nem állítja meg a többit; a következő futás pótolja. */
  async function guarded(what: string, work: () => Promise<unknown>): Promise<void> {
    try { await work(); } catch (error) {
      log(`[BILLING] ${what}: ${error instanceof StripeError || error instanceof SetAside ? error.message : error instanceof Error ? error.name : "hiba"}`);
    }
  }

  return {
    /** F7: elállás és visszatérítés. */
    withdrawals,

    async startCheckout(owner: { id: string; email: string }, input: { product: ProductCode; address: BillingAddress; idempotencyKey: string }, now: Date = new Date()): Promise<CheckoutResult> {
      return store.withLock("checkout", owner.id, async (): Promise<CheckoutResult> => {
        const accountId = await store.ensureAccount(owner.id, input.address);
        const live = await store.liveSubscriptionOf(owner.id), once = isPurchaseProduct(input.product);
        if (once ? entitlementOf(live, now).tier !== "vip" : live) return { ok: false, code: once ? "VIP_ONLY" : "ALREADY_SUBSCRIBED" };
        try {
          const price = (await stripe.pricesByLookupKey(priceLookupKey(input.product))).find((p) => priceMatches(input.product, p));
          if (!price) {
            deps.notify("A fizetés nem indul: eltérő ár", `A Stripe-ban álló ár nem egyezik a listával: ${input.product}. Futtasd az árak beállítását!`);
            return { ok: false, code: "PRICE_MISMATCH" };
          }
          const order = await store.createOrder({
            accountId, product: input.product, amountHuf: PRODUCTS[input.product].huf, priceVersion: PRICE_VERSION, termsVersion: deps.termsVersion, idempotencyKey: input.idempotencyKey, at: now,
          });
          if (order.accountId !== accountId || order.product !== input.product || order.status !== "pending") return { ok: false, code: "KEY_REUSED" };
          for (const old of await store.pendingOrders({ accountId })) {
            if (old.id === order.id || await closeCheckout(old, now) !== "complete" || isPurchaseProduct(old.product) !== once) continue;
            await store.closeOrder(order.id, "expired");
            return { ok: false, code: once ? "JUST_PAID" : "ALREADY_SUBSCRIBED" };
          }
          let customer = (await store.accountOf(owner.id))!.stripeCustomerId;
          if (!customer) {
            const { name, address, city, postalCode, country } = input.address;
            customer = (await stripe.createCustomer({ email: owner.email, name, address: { line1: address, city, postal_code: postalCode, country }, preferred_locales: ["hu"] }, `customer-${accountId}-${order.id}`)).id;
            await store.setCustomer(accountId, customer);
          }
          const back = `${deps.baseUrl()}${FRONTEND_FAMILY_PATH}`;
          const session = await stripe.createSession({
            mode: once ? "payment" : "subscription", customer, client_reference_id: order.id, locale: "hu", line_items: [{ price: price.id, quantity: 1 }],
            metadata: { order_id: order.id }, [once ? "payment_intent_data" : "subscription_data"]: { metadata: { order_id: order.id } }, expires_at: Math.floor((order.createdAt.getTime() + CHECKOUT_TTL_MS) / 1000),
            success_url: `${back}?fizetes=${order.id}`, cancel_url: `${back}?fizetes=megszakitva`,
          }, `order-${order.id}`);
          await store.setCheckout(order.id, session.id);
          if (!session.url) return { ok: false, code: "PROVIDER_UNAVAILABLE" };
          log(`[BILLING] fizetőoldal elindítva: ${order.id} (${input.product})`);
          return { ok: true, url: session.url, orderId: order.id };
        } catch (error) { return providerDown(error); }
      });
    },

    /** Lemondás az időszak végére, illetve annak visszavonása. */
    async setCancel(ownerId: string, on: boolean, now: Date = new Date()): Promise<ChangeResult> {
      const live = await store.liveExternalIdOf(ownerId);
      if (!live) return { ok: false, code: "NO_SUBSCRIPTION" };
      try {
        await stripe.setCancelAtPeriodEnd(live.externalId, on);
        await syncSubscription(live.externalId, now);
        return { ok: true };
      } catch (error) { return providerDown(error); }
    },

    /** A Stripe kártyacsere-oldala. */
    async cardUpdateUrl(ownerId: string): Promise<{ ok: true; url: string } | { ok: false; code: "NO_SUBSCRIPTION" | "PROVIDER_UNAVAILABLE" }> {
      const customer = await store.liveExternalIdOf(ownerId) ? (await store.accountOf(ownerId))?.stripeCustomerId : null;
      if (!customer) return { ok: false, code: "NO_SUBSCRIPTION" };
      try { return { ok: true, url: (await stripe.cardUpdateSession(customer, `${deps.baseUrl()}${FRONTEND_FAMILY_PATH}`)).url }; } catch (error) { return providerDown(error); }
    },

    /** Az esedékes események feldolgozása; visszaadja, hányat vett sorra. */
    async processEvents(now: Date = new Date()): Promise<number> {
      const events = await store.claimEvents(now);
      for (const event of events) {
        try {
          await handle(event, now);
          await store.finishEvent(event.id, now, null);
        } catch (error) {
          const code = error instanceof SetAside ? error.code : error instanceof StripeError ? `STRIPE_${error.status}` : "INTERNAL";
          const final = error instanceof SetAside || event.attempts >= MAX_ATTEMPTS;
          log(`[BILLING] esemény ${event.type} (${event.id}): ${code}${final ? ", félretéve" : ""}`);
          if (final) {
            await store.finishEvent(event.id, now, code);
            deps.notify("Feldolgozatlan fizetési esemény", `Típus: ${event.type}, objektum: ${event.objectId}, ok: ${code}`);
          } else await store.retryEvent(event.id, new Date(now.getTime() + Math.min(2 ** event.attempts, 360) * MINUTE_MS), code);
        }
      }
      return events.length;
    },

    cancelOrphans,

    /** Az esedékes levelek; egy levél hibája nem állítja meg a többit. */
    async sendMails(now: Date = new Date()): Promise<void> {
      await store.forgetCancelMails();
      for (const order of await store.claimPurchaseMails(now)) await guarded("vásárlás levele", async () => {
        await deps.mail(order.ownerId, buildPurchaseMail(order, deps.baseUrl()), `purchase-${order.id}`);
        await store.purchaseMailed(order.id, now);
      });
      for (const sub of await store.mailCandidates()) for (const due of dueMails(sub, now)) {
        if (!await store.claimMail(sub.id, due, now)) continue;
        await guarded("levél", async () => {
          let payUrl: string | null = null;
          if (due.kind.startsWith("failed")) {
            const { latest_invoice: invoice } = await stripe.getSubscription(sub.externalId);
            const url = invoice ? (await stripe.getInvoice(invoice)).hosted_invoice_url : null;
            payUrl = url?.startsWith("https://invoice.stripe.com/") ? url : null;
          }
          await deps.mail(sub.ownerId, buildBillingMail(due.kind, sub, { baseUrl: deps.baseUrl(), payUrl }), `billing-${sub.id}-${due.kind}-${due.periodKey}`);
          await store.mailSent(sub.id, due, now);
        });
      }
    },

    /** Óránként: a kimaradt webhookok pótlása, a törölt és tiltott fiókok előfizetéseinek leállítása. */
    async reconcile(now: Date = new Date()): Promise<void> {
      await cancelOrphans(now);
      for (const order of await store.pendingOrders({ createdBefore: new Date(now.getTime() - 10 * MINUTE_MS) })) {
        await guarded("függő megrendelés", async () => {
          const stale = now.getTime() - order.createdAt.getTime() > 2 * CHECKOUT_TTL_MS;
          if (stale || !order.checkoutId) return stale ? closeCheckout(order, now) : undefined;
          return applySession(order, await stripe.getSession(order.checkoutId), now);
        });
      }
      for (const sub of await store.subscriptionsToCheck(addDays(now, -1))) {
        if (sub.orphan) continue;
        await guarded("előfizetés egyeztetése", async () => {
          if (sub.banned && !sub.cancelAtPeriodEnd) await stripe.setCancelAtPeriodEnd(sub.externalId, true);
          const { sub: fresh } = await syncSubscription(sub.externalId, now);
          if (fresh.latest_invoice) await syncInvoice(fresh.latest_invoice, now);
        });
      }
    },
  };
}
export type BillingService = ReturnType<typeof createBillingService>;

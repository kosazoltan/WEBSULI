/** Stripe-utánzat a tesztekhez: a használt végpontok, a valódi válaszok alakjával, ismétlésvédő kulccsal és kéréslistával. */
import { PRODUCTS, priceLookupKey, toProviderAmount, type ProductCode } from "../../shared/billing";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- a szolgáltató szabad alakú válaszai
export type Recorded = { method: string; path: string; body: string; idempotencyKey: string | null; version: string | null };

export class FakeStripe {
  requests: Recorded[] = [];
  /** Igaz: minden kérés hálózati hibával végződik. */
  down = false;
  prices: Json[] = (Object.keys(PRODUCTS) as ProductCode[]).map((code) => ({
    id: `price_${code}`, active: true, currency: "huf", unit_amount: toProviderAmount("stripe", PRODUCTS[code].huf), lookup_key: priceLookupKey(code),
    recurring: "months" in PRODUCTS[code] ? { interval: PRODUCTS[code].months === 12 ? "year" : "month", interval_count: 1 } : null, metadata: { websuli_product: code },
  }));
  sessions = new Map<string, Json>();
  subscriptions = new Map<string, Json>();
  invoices = new Map<string, Json>();
  refunds: Json[] = [];
  disputes = new Map<string, Json>();
  /** Az új visszatérítések állapota. */
  refundStatus = "succeeded";
  private replies = new Map<string, Json>();
  private n = 0;
  constructor(readonly start = Math.floor(Date.now() / 1000)) {}

  private next = (prefix: string) => `${prefix}_${++this.n}`;

  /** Egyszeri fizetés (F12) a fizetőoldalon; `settled` nélkül a bank még dolgozik rajta. */
  payOnce(sessionId: string, settled = true): string {
    const session = this.sessions.get(sessionId)!;
    session.payment_intent ??= this.next("pi_once");
    Object.assign(session, { status: "complete", payment_status: settled ? "paid" : "unpaid" });
    if (settled) this.once.set(session.payment_intent as string, session.amount_total as number);
    return session.payment_intent as string;
  }
  private once = new Map<string, number>();
  /** A szülő fizet a fizetőoldalon: előfizetés és kifizetett számla keletkezik. */
  pay(sessionId: string): { subscription: string; invoice: string } {
    const session = this.sessions.get(sessionId)!;
    const made = this.subscribe(session.customer as string, session.price as string);
    Object.assign(session, { status: "complete", payment_status: "paid", subscription: made.subscription });
    return made;
  }
  subscribe(customer: string, priceId: string, amount?: number): { subscription: string; invoice: string } {
    const price = this.prices.find((p) => p.id === priceId)!;
    const id = this.next("sub"), length = price.recurring.interval === "year" ? 365 : 30;
    this.subscriptions.set(id, {
      id, status: "active", customer, cancel_at_period_end: false, cancel_at: null, latest_invoice: null,
      items: { data: [{ id: this.next("si"), current_period_start: this.start, current_period_end: this.start + length * 86_400, price }] },
    });
    return { subscription: id, invoice: this.bill(id, amount ?? price.unit_amount) };
  }
  bill(subscription: string, amount: number, status = "paid"): string {
    const id = this.next("in"), sub = this.subscriptions.get(subscription)!;
    this.invoices.set(id, { id, status, customer: sub.customer, currency: "huf", amount_paid: status === "paid" ? amount : 0, status_transitions: { paid_at: status === "paid" ? this.start : null }, parent: { subscription_details: { subscription } } });
    sub.latest_invoice = id;
    return id;
  }

  fetch: typeof fetch = async (input, init) => {
    const url = new URL(String(input)), method = init?.method ?? "GET", headers = new Headers(init?.headers);
    const path = url.pathname.replace("/v1/", ""), body = String(init?.body ?? ""), key = headers.get("idempotency-key");
    this.requests.push({ method, path: path + url.search, body, idempotencyKey: key, version: headers.get("stripe-version") });
    if (this.down) throw new TypeError("fetch failed");
    if (key && this.replies.has(key)) return Response.json(this.replies.get(key));
    const reply = this.route(method, path, new URLSearchParams(method === "GET" ? url.search : body));
    if (!reply) return Response.json({ error: { type: "invalid_request_error", code: "resource_missing", message: "No such object: Minta Szülő" } }, { status: 404 });
    if (reply.error) return Response.json(reply, { status: 400 });
    if (key) this.replies.set(key, structuredClone(reply));
    return Response.json(reply);
  };

  private route(method: string, path: string, q: URLSearchParams): Json | null {
    const [kind, a, b, c] = path.split("/");
    if (method === "GET" && kind === "prices") return { data: this.prices.filter((p) => p.active && p.lookup_key === q.get("lookup_keys[0]")) };
    if (method === "POST" && path === "customers") return { id: this.next("cus") };
    if (kind === "checkout" && a === "sessions") {
      if (method === "POST" && !b) {
        const id = this.next("cs");
        this.sessions.set(id, { id, url: `https://checkout.stripe.com/c/${id}`, status: "open", payment_status: "unpaid", subscription: null, client_reference_id: q.get("client_reference_id"), customer: q.get("customer"), price: q.get("line_items[0][price]"),
          mode: q.get("mode"), payment_intent: null, currency: "huf", amount_total: this.prices.find((p) => p.id === q.get("line_items[0][price]"))?.unit_amount ?? null });
        return this.sessions.get(id)!;
      }
      const session = this.sessions.get(b!);
      if (!session) return null;
      if (c === "expire") { if (session.status !== "open") return { error: { type: "invalid_request_error" } }; session.status = "expired"; }
      return session;
    }
    if (kind === "subscriptions") {
      const sub = this.subscriptions.get(a!);
      if (!sub) return null;
      if (method === "DELETE") { if (sub.status === "canceled") return null; sub.status = "canceled"; }
      if (method === "POST") sub.cancel_at_period_end = q.get("cancel_at_period_end") === "true";
      return sub;
    }
    if (kind === "invoices") return this.invoices.get(a!) ?? null;
    if (kind === "disputes") return this.disputes.get(a!) ?? null;
    if (path === "invoice_payments" && q.get("payment[type]") === "payment_intent") {
      const invoice = this.invoices.get(q.get("payment[payment_intent]")!.slice(3));
      return { data: invoice ? [{ invoice: invoice.id }] : [] };
    }
    if (path === "invoice_payments") {
      const invoice = this.invoices.get(q.get("invoice")!);
      return { data: invoice?.status === "paid" ? [{ id: `inpay_${invoice.id}`, status: "paid", amount_paid: invoice.amount_paid, payment: { type: "payment_intent", payment_intent: `pi_${invoice.id}` } }] : [] };
    }
    if (path === "refunds") {
      const intent = q.get("payment_intent")!, of = this.refunds.filter((r) => r.payment_intent === intent);
      if (method === "GET") return { data: of };
      const amount = Number(q.get("amount")), paid = this.once.get(intent) ?? this.invoices.get(intent.slice(3))!.amount_paid as number;
      if (amount > paid - of.filter((r) => !["failed", "canceled"].includes(r.status as string)).reduce((sum, r) => sum + (r.amount as number), 0)) return { error: { type: "invalid_request_error", code: "charge_already_refunded" } };
      const made = { id: this.next("re"), payment_intent: intent, amount, status: this.refundStatus };
      this.refunds.push(made);
      return made;
    }
    if (path === "billing_portal/sessions") return { url: `https://billing.stripe.com/p/${q.get("customer")}` };
    return null;
  }
}

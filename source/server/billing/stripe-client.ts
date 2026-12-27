/**
 * Előfizetés F3 — vékony Stripe-kliens: csak a használt hívások, rögzített API-változattal. A hiba soha nem viszi tovább a kérés adatait
 * (név, cím, e-mail) vagy a kulcsot: csak az állapotkódot és a Stripe hibakódját.
 */
export const STRIPE_API_VERSION = "2026-12-16.endive";
const TIMEOUT_MS = 15_000;

export type FormValue = string | number | boolean | undefined | { [key: string]: FormValue } | FormValue[];

/** A Stripe űrlapformátuma: `a[b][0][c]=…`; a hiányzó érték kimarad. */
export function encodeForm(input: Record<string, FormValue>): URLSearchParams {
  const out = new URLSearchParams();
  const add = (key: string, value: FormValue): void => {
    if (value === undefined) return;
    if (typeof value === "object") for (const [k, v] of Object.entries(value)) add(`${key}[${k}]`, v);
    else out.append(key, String(value));
  };
  for (const [k, v] of Object.entries(input)) add(k, v);
  return out;
}

export class StripeError extends Error {
  constructor(readonly status: number, readonly code: string) { super(`Stripe-hiba: ${status || "nincs válasz"} ${code}`.trim()); this.name = "StripeError"; }
}

export type StripePrice = { id: string; active: boolean; currency: string; unit_amount: number | null; recurring: { interval: string; interval_count: number } | null; metadata: Record<string, string> };
export type StripeSession = { id: string; url: string | null; status: "open" | "complete" | "expired"; payment_status: string; subscription: string | null; client_reference_id: string | null; mode: "payment" | "subscription" | "setup"; payment_intent: string | null; amount_total: number | null; currency: string | null };
export type StripeSubscription = {
  id: string; status: string; customer: string; cancel_at_period_end: boolean; cancel_at: number | null; latest_invoice: string | null;
  items: { data: { id: string; current_period_start: number; current_period_end: number; price: StripePrice }[] };
};
export type StripeInvoice = {
  id: string; status: string | null; customer: string; currency: string; amount_paid: number; status_transitions: { paid_at: number | null }; hosted_invoice_url?: string | null;
  parent: { subscription_details: { subscription: string } | null } | null;
};

export type StripeInvoicePayment = { id: string; status: string; amount_paid: number | null; payment: { type: string; payment_intent?: string | null } };
/** `warning_*`: a bank érdeklődése, nem vita. */
export type StripeDispute = { id: string; status: string; payment_intent: string | null };
export type StripeRefund = { id: string; status: string | null; amount: number };

export function createStripeClient(opts: { secretKey: string; fetch?: typeof fetch; baseUrl?: string }) {
  const send = opts.fetch ?? fetch, base = opts.baseUrl ?? "https://api.stripe.com";
  async function call<T>(method: "GET" | "POST" | "DELETE", path: string, params: Record<string, FormValue> = {}, idempotencyKey?: string): Promise<T> {
    const form = encodeForm(params);
    let status: number, body: unknown;
    try {
      const res = await send(`${base}/v1/${path}${method === "GET" && form.size ? `?${form}` : ""}`, {
        method, signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: {
          authorization: `Bearer ${opts.secretKey}`, "stripe-version": STRIPE_API_VERSION, ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}),
          ...(method === "POST" ? { "content-type": "application/x-www-form-urlencoded" } : {}),
        },
        ...(method === "POST" ? { body: form.toString() } : {}),
      });
      status = res.status;
      body = await res.json();
    } catch { throw new StripeError(0, "network"); }
    if (status >= 200 && status < 300) return body as T;
    const error = (body as { error?: { code?: unknown; type?: unknown } } | null)?.error;
    const code = [error?.code, error?.type].find((c): c is string => typeof c === "string" && /^[a-z0-9_]{1,64}$/.test(c));
    throw new StripeError(status, code ?? "unknown");
  }
  const id = encodeURIComponent;
  return {
    pricesByLookupKey: (key: string) => call<{ data: StripePrice[] }>("GET", "prices", { lookup_keys: [key], active: true }).then((r) => r.data),
    createCustomer: (params: Record<string, FormValue>, key: string) => call<{ id: string }>("POST", "customers", params, key),
    createSession: (params: Record<string, FormValue>, key: string) => call<StripeSession>("POST", "checkout/sessions", params, key),
    getSession: (session: string) => call<StripeSession>("GET", `checkout/sessions/${id(session)}`),
    expireSession: (session: string) => call<StripeSession>("POST", `checkout/sessions/${id(session)}/expire`),
    getSubscription: (sub: string) => call<StripeSubscription>("GET", `subscriptions/${id(sub)}`),
    setCancelAtPeriodEnd: (sub: string, on: boolean) => call<StripeSubscription>("POST", `subscriptions/${id(sub)}`, { cancel_at_period_end: on }),
    cancelNow: (sub: string) => call<StripeSubscription>("DELETE", `subscriptions/${id(sub)}`),
    getInvoice: (invoice: string) => call<StripeInvoice>("GET", `invoices/${id(invoice)}`),
    invoicePayments: (invoice: string) => call<{ data: StripeInvoicePayment[] }>("GET", "invoice_payments", { invoice, status: "paid", limit: 100 }).then((r) => r.data),
    getDispute: (dispute: string) => call<StripeDispute>("GET", `disputes/${id(dispute)}`),
    invoicesOfIntent: (paymentIntent: string) =>
      call<{ data: { invoice: string }[] }>("GET", "invoice_payments", { payment: { type: "payment_intent", payment_intent: paymentIntent }, status: "paid", limit: 100 }).then((r) => r.data.map((p) => p.invoice)),
    refundsOf: (paymentIntent: string) => call<{ data: StripeRefund[] }>("GET", "refunds", { payment_intent: paymentIntent, limit: 100 }).then((r) => r.data),
    createRefund: (params: Record<string, FormValue>, key: string) => call<StripeRefund>("POST", "refunds", params, key),
    cardUpdateSession: (customer: string, returnUrl: string) =>
      call<{ url: string }>("POST", "billing_portal/sessions", { customer, return_url: returnUrl, locale: "hu", flow_data: { type: "payment_method_update" } }),
  };
}
export type StripeClient = ReturnType<typeof createStripeClient>;

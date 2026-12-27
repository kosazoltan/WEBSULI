/** Előfizetés F3 (docs/specs/2026-12-26-elofizetes-f3-stripe.md) P4, P8: kapcsolók, aláírás, kliens, ár-összevetés. Adatbázis nélkül. */
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, it } from "node:test";

process.env.SESSION_SECRET ??= "billing-stripe-test-secret";
process.env.DATABASE_URL ??= "postgres://127.0.0.1:1/none";
const { billingEnabled, launchReady, stripeConfig, vatSetting } = await import("../server/billing/config");
const { StripeError, createStripeClient, encodeForm } = await import("../server/billing/stripe-client");
const { handleStripeWebhook, verifyStripeSignature } = await import("../server/billing/stripe-webhook");
const { priceMatches } = await import("../server/billing/service");
const { addressSchema } = await import("../server/billing/routes");
const { FakeStripe } = await import("./support/fake-stripe");
const { FakeInvoicer } = await import("./support/fake-invoicer");

// A kulcsok kitalált, a Stripe alakját követő minták; darabokból, hogy a titokkeresők ne nézzék valódinak.
const TEST_KEY = ["sk", "test", "minta"].join("_"), LIVE_KEY = ["sk", "live", "minta"].join("_"), HOOK = "whsec_minta";
const NOW = 1_800_000_000;
const sign = (body: string, at = NOW, secret = HOOK) => `t=${at},v1=${createHmac("sha256", secret).update(`${at}.${body}`).digest("hex")}`;

describe("Előfizetés F3 — kapcsolók és Stripe-kapcsolat", () => {
  it("Éles kulcs csak éles szerveren, próbakulcs csak azon kívül", () => {
    const env = (key: string, node?: string) => ({ STRIPE_SECRET_KEY: key, STRIPE_WEBHOOK_SECRET: HOOK, ...(node ? { NODE_ENV: node } : {}) });
    assert.deepEqual(stripeConfig(env(TEST_KEY)), { secretKey: TEST_KEY, webhookSecret: HOOK, live: false });
    assert.equal(stripeConfig(env(LIVE_KEY, "production"))?.live, true);
    assert.equal(stripeConfig(env(TEST_KEY, "production")), null);
    assert.equal(stripeConfig(env(LIVE_KEY)), null);
    assert.equal(stripeConfig({ STRIPE_SECRET_KEY: TEST_KEY }), null, "webhooktitok nélkül nincs fizetés");
    assert.equal(stripeConfig({}), null);
  });

  it("A vásárlás alapból KI; élesben tervezet szöveg vagy nyitott akadály mellett hatástalan", () => {
    const base = { STRIPE_SECRET_KEY: TEST_KEY, STRIPE_WEBHOOK_SECRET: HOOK, PLAYER_ACCOUNTS: "on", FAMILY_ACCOUNTS: "on" };
    assert.equal(billingEnabled(base), false);
    assert.equal(billingEnabled({ ...base, BILLING_ENABLED: "on" }), true);
    for (const missing of ["STRIPE_SECRET_KEY", "PLAYER_ACCOUNTS", "FAMILY_ACCOUNTS"]) assert.equal(billingEnabled({ ...base, BILLING_ENABLED: "on", [missing]: "" }), false, missing);
    const live = { ...base, BILLING_ENABLED: "on", STRIPE_SECRET_KEY: LIVE_KEY, NODE_ENV: "production" };
    assert.equal(billingEnabled({ ...live, BILLING_VAT: "27" }), false, "ma nyitott akadályok vannak");
    const FINAL = "2027-02-01", ready = (vat?: string, blockers: string[] = [], terms = FINAL, invoicer: InstanceType<typeof FakeInvoicer> | null = new FakeInvoicer()) => launchReady({ BILLING_VAT: vat }, blockers, terms, invoicer);
    assert.deepEqual([ready("27"), ready(" aam ")], [true, true]);
    assert.deepEqual([ready("27", ["x"]), ready("27", [], "tervezet"), ready("27", [], FINAL, null)], [false, false, false]);
    for (const vat of [undefined, "", "0", "5", "igen", "27%"]) assert.equal(ready(vat), false, String(vat)); // F6 (B6)
    assert.equal(vatSetting({}), null);
  });

  it("P4: csak az érvényes, friss, v1 aláírás megy át", () => {
    const body = '{"a":1}', check = (header: string | undefined, nowSec = NOW, secret = HOOK, b = body) => { const r = verifyStripeSignature({ secret, header, body: b, nowSec }); return r.ok ? 200 : r.status; };
    assert.equal(check(sign(body)), 200);
    assert.equal(check(`${sign(body)},v1=${"0".repeat(64)}`), 200, "titokcsere közben több aláírás is jöhet");
    assert.equal(check(sign(body), NOW + 300), 200);
    assert.equal(check(sign(body), NOW + 301), 400);
    assert.equal(check(sign(body), NOW - 301), 400);
    assert.equal(check(sign(body), NOW, HOOK, '{"a":2}'), 401);
    assert.equal(check(sign(body, NOW, "whsec_mas")), 401);
    assert.equal(check(sign(body).replace("v1=", "v0=")), 401);
    for (const bad of [undefined, "", "t=,v1=", `t=${NOW}`, "v1=zz", sign(body).replace(`t=${NOW}`, `t=${NOW + 1}`)]) assert.equal(check(bad), 401, String(bad));
  });

  it("P4: a webhook csak a saját módú, ismert eseményt menti", async () => {
    const saved: unknown[] = [];
    const config = { secretKey: TEST_KEY, webhookSecret: HOOK, live: false };
    const post = async (event: unknown, signature?: string, conf: typeof config | null = config) => {
      const body = typeof event === "string" ? event : JSON.stringify(event);
      return (await handleStripeWebhook({ signature: signature ?? sign(body), body }, { config: conf, save: async (e) => { saved.push(e); }, now: () => NOW * 1000 })).status;
    };
    const event = { id: "evt_1", type: "invoice.paid", livemode: false, data: { object: { id: "in_1", customer_email: "x" } } };
    assert.equal(await post(event, undefined, null), 503);
    assert.equal(await post(event, "t=1,v1=x"), 401);
    assert.equal(await post("nem json"), 400);
    for (const other of [{ ...event, livemode: true }, { ...event, type: "customer.created" }, { ...event, id: 5 }, { ...event, data: {} }, null]) assert.equal(await post(other), 200);
    assert.deepEqual(saved, []);
    assert.equal(await post(event), 200);
    assert.deepEqual(saved, [{ eventId: "evt_1", type: "invoice.paid", objectId: "in_1" }]);
  });

  it("A kliens az űrlapformátumot, a rögzített változatot és az ismétlésvédő kulcsot küldi; a hiba nem visz tovább adatot", async () => {
    assert.equal(decodeURIComponent(encodeForm({ a: [{ b: 1, c: undefined }], d: { e: true } }).toString()), "a[0][b]=1&d[e]=true");
    const fake = new FakeStripe(), client = createStripeClient({ secretKey: TEST_KEY, fetch: fake.fetch });
    await client.createCustomer({ name: "Minta Szülő" }, "kulcs-1");
    assert.deepEqual([fake.requests[0]!.idempotencyKey, fake.requests[0]!.version], ["kulcs-1", "2026-12-16.endive"]);
    await assert.rejects(client.getInvoice("in_x"), (e: Error) => e instanceof StripeError && e.status === 404 && e.code === "resource_missing" && !e.message.includes("Minta"));
    fake.down = true;
    await assert.rejects(client.getInvoice("in_x"), (e: Error) => e instanceof StripeError && e.status === 0);
  });

  it("P8: az ár csak pontos összeg, pénznem, időszak és csomag mellett jó", () => {
    const [good] = new FakeStripe().prices.filter((p) => p.id === "price_alap_ho") as Parameters<typeof priceMatches>[1][];
    assert.equal(priceMatches("alap_ho", good!), true);
    for (const bad of [{ unit_amount: 2990 }, { unit_amount: null }, { currency: "eur" }, { active: false }, { recurring: null }, { recurring: { interval: "year", interval_count: 1 } }, { recurring: { interval: "month", interval_count: 2 } }, { metadata: { websuli_product: "vip_ho" } }]) {
      assert.equal(priceMatches("alap_ho", { ...good!, ...bad }), false, JSON.stringify(bad));
    }
  });

  it("A számlázási cím ellenőrzése", () => {
    const good = { name: " Minta Szülő ", postalCode: "1011", city: "Budapest", address: "Minta utca 1." };
    assert.equal(addressSchema.parse(good).name, "Minta Szülő");
    for (const bad of [{ name: "  " }, { name: "a\nb" }, { postalCode: "0111" }, { postalCode: "101" }, { city: "" }, { address: "x".repeat(201) }, { country: "DE" }]) assert.equal(addressSchema.safeParse({ ...good, ...bad }).success, false, JSON.stringify(bad).slice(0, 40));
  });
});

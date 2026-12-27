/**
 * Előfizetés F3 (docs/specs/2026-12-26-elofizetes-f3-stripe.md) P1–P3, P5–P7, P9, P10: a fizetés menete eldobható PostgreSQL-en, Stripe-utánzattal,
 * a valódi végpontokkal.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express from "express";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, describe, it } from "node:test";
import { dbPool } from "./support/authz-db-harness";
import { FakeStripe } from "./support/fake-stripe";
import { mulberry32 } from "../shared/seeded";
import { addDays, entitlementOf } from "../shared/billing";

const { createBillingStore } = await import("../server/billing/store");
const { createWithdrawalStore } = await import("../server/billing/withdrawals");
const { createBillingService, MAX_ATTEMPTS } = await import("../server/billing/service");
const { createStripeClient } = await import("../server/billing/stripe-client");
const { createBillingRouter } = await import("../server/billing/routes");
const { createFamilyStore } = await import("../server/player/family-store");
const { createPlayerStore } = await import("../server/player/store");
const { createPlayerAccountStore } = await import("../server/player/account-store");

const store = createBillingStore(dbPool), withdrawals = createWithdrawalStore(dbPool), families = createFamilyStore(dbPool), accounts = createPlayerAccountStore(dbPool);
const q = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) => (await dbPool.query(text, params)).rows as T[];
const ADDRESS = { name: "Minta Szülő", country: "HU", postalCode: "1011", city: "Budapest", address: "Minta utca 1." };
const CHILD = "Zsebibaba";

let mails: { ownerId: string; subject: string; text: string; html: string; key: string }[] = [], mailDown = false;
let fake: FakeStripe, notes: string[], service: ReturnType<typeof createBillingService>, n = 0, enabled = true;
async function parent(withFamily = true) {
  const [row] = await q<{ id: string }>(`INSERT INTO player_accounts (email) VALUES ($1) RETURNING id`, [`f3-${++n}@example.test`]);
  if (withFamily) {
    await families.openFamily(row!.id, { terms: "t", privacy: "t", guardian: "t" });
    assert.ok((await families.addChild(row!.id, { name: CHILD, grade: 4 })).ok);
  }
  return { id: row!.id, email: `f3-${n}@example.test` };
}
type Owner = Awaited<ReturnType<typeof parent>>;
const start = (owner: Owner, key = randomUUID(), product: "alap_ho" | "vip_ev" = "alap_ho", now?: Date) => service.startCheckout(owner, { product, address: ADDRESS, idempotencyKey: key }, now);
const sessionOf = (url: string) => url.split("/").at(-1)!;
const event = (type: string, objectId: string, id = `evt_${randomUUID()}`) => store.saveEvent({ provider: "stripe", eventId: id, type, objectId });
const access = async (owner: Owner, at = new Date()) => entitlementOf(await store.liveSubscriptionOf(owner.id), at).tier;
async function subscribed(owner: Owner) {
  const started = await start(owner);
  assert.ok(started.ok);
  const paid = fake.pay(sessionOf(started.url));
  await event("checkout.session.completed", sessionOf(started.url));
  await service.processEvents();
  assert.equal(await access(owner), "alap");
  return { ...paid, orderId: started.orderId };
}
const count = async (table: string) => Number((await q<{ n: string }>(`SELECT count(*) AS n FROM ${table}`))[0]!.n);

beforeEach(async () => {
  await dbPool.query("DELETE FROM billing_documents; DELETE FROM billing_events; DELETE FROM billing_payments; DELETE FROM billing_subscriptions; DELETE FROM billing_orders; DELETE FROM billing_accounts");
  fake = new FakeStripe(); notes = []; mails = []; mailDown = false; enabled = true;
  service = createBillingService({ store, withdrawals, grantPurchase: async () => { throw new Error("itt nincs egyszeri vásárlás"); }, stripe: createStripeClient({ secretKey: "minta", fetch: fake.fetch }), baseUrl: () => "https://websuli.test", termsVersion: "t-1", mail: async (ownerId, mail, key) => { if (mailDown) throw new Error("x"); mails.push({ ownerId, ...mail, key }); }, notify: (subject, detail) => notes.push(`${subject}: ${detail}`) });
});
// A munkamenet-tábla az éles indításkor jön létre; a fióktörlés olvassa.
before(() => dbPool.query(`CREATE TABLE IF NOT EXISTS session (sid varchar PRIMARY KEY, sess json NOT NULL, expire timestamp(6) NOT NULL)`));
after(() => dbPool.end());

describe("Előfizetés F3 — a fizetés menete", () => {
  it("P1: 20 párhuzamos indítás azonos kulccsal → egy megrendelés, egy vevő, egy fizetőoldal; a nyilatkozat rögzül", async () => {
    const owner = await parent(), key = randomUUID();
    const results = await Promise.all(Array.from({ length: 20 }, () => start(owner, key)));
    assert.equal(new Set(results.map((r) => (r.ok ? r.url : r.code))).size, 1);
    assert.deepEqual([await count("billing_orders"), fake.sessions.size, fake.requests.filter((r) => r.path === "customers").length], [1, 1, 1]);
    const [order] = await q(`SELECT product, amount_huf, price_version, terms_version, status, consented_at IS NOT NULL AS consented FROM billing_orders`);
    assert.deepEqual(order, { product: "alap_ho", amount_huf: 2990, price_version: "2026-12", terms_version: "t-1", status: "pending", consented: true });
  });

  it("P2: a visszatérés magában nem ad hozzáférést, a feldolgozott esemény igen; a fizetés egyszer rögzül", async () => {
    const owner = await parent(), started = await start(owner);
    assert.ok(started.ok);
    const { invoice } = fake.pay(sessionOf(started.url));
    assert.equal(await access(owner), "none");
    await event("checkout.session.completed", sessionOf(started.url));
    await event("invoice.paid", invoice);
    await service.processEvents();
    assert.equal(await access(owner), "alap");
    assert.deepEqual(await q(`SELECT amount_huf, subscription_id IS NOT NULL AS linked FROM billing_payments`), [{ amount_huf: 2990, linked: true }]);
    assert.equal((await store.orderOf(owner.id, started.orderId))?.status, "paid");
    assert.deepEqual(notes, []);
  });

  it("P3: véletlen sorrendű, ismételt, párhuzamos események → ugyanaz a végállapot", async () => {
    const random = mulberry32(33);
    for (let round = 0; round < 12; round++) {
      const owner = await parent(), started = await start(owner);
      assert.ok(started.ok);
      const { subscription, invoice } = fake.pay(sessionOf(started.url));
      const second = fake.bill(subscription, 299_000);
      Object.assign(fake.subscriptions.get(subscription)!, { cancel_at_period_end: true });
      const events: [string, string][] = [["checkout.session.completed", sessionOf(started.url)], ["customer.subscription.created", subscription], ["customer.subscription.updated", subscription], ["invoice.paid", invoice], ["invoice.paid", second]];
      const ids = events.map(() => randomUUID());
      const order = [...events.keys(), ...events.keys()].map((i) => ({ i, r: random() })).sort((a, b) => a.r - b.r);
      for (const { i } of order) await event(...events[i]!, ids[i]);
      await Promise.all([service.processEvents(), service.processEvents()]);
      const [sub] = await q(`SELECT s.state, s.cancel_at_period_end FROM billing_subscriptions s WHERE external_id = $1`, [subscription]);
      assert.deepEqual(sub, { state: "active", cancel_at_period_end: true });
      assert.equal((await store.paymentsOf(owner.id)).length, 2);
    }
    assert.equal(await count("billing_events"), 60);
    assert.deepEqual(await q(`SELECT 1 FROM billing_events WHERE processed_at IS NULL OR error_code IS NOT NULL`), []);
    assert.deepEqual(notes, []);
  });

  it("P5: webhook nélkül az egyeztetés pótolja az előfizetést, a fizetést, a megújítást és a lejáratot", async () => {
    const owner = await parent(), started = await start(owner), now = new Date();
    assert.ok(started.ok);
    const { subscription } = fake.pay(sessionOf(started.url));
    await service.reconcile(now);
    assert.equal(await access(owner), "none", "10 percen belül a webhook dolga");
    await service.reconcile(new Date(now.getTime() + 11 * 60_000));
    assert.equal(await access(owner), "alap");
    assert.equal((await store.paymentsOf(owner.id)).length, 1);
    fake.bill(subscription, 299_000);
    await service.reconcile(addDays(now, 2));
    assert.equal((await store.paymentsOf(owner.id)).length, 2);
    fake.subscriptions.get(subscription)!.status = "canceled";
    await service.reconcile(addDays(now, 4));
    assert.equal(await store.liveSubscriptionOf(owner.id), null);
  });

  it("P5: az elhagyott fizetőoldal lejár, a megrendelés lezárul", async () => {
    const owner = await parent(), started = await start(owner);
    assert.ok(started.ok);
    await service.reconcile(new Date(Date.now() + 3 * 3_600_000));
    assert.equal(fake.sessions.get(sessionOf(started.url))!.status, "expired");
    assert.equal((await store.orderOf(owner.id, started.orderId))?.status, "expired");
    assert.equal(await access(owner), "none");
  });

  it("P6: új indítás lezárja a régi fizetőoldalt; a közben kifizetett régi mellett nem indul új", async () => {
    const owner = await parent(), first = await start(owner), second = await start(owner, randomUUID(), "vip_ev");
    assert.ok(first.ok && second.ok);
    assert.deepEqual([sessionOf(first.url), sessionOf(second.url)].map((id) => fake.sessions.get(id)!.status), ["expired", "open"]);
    fake.pay(sessionOf(second.url));
    assert.deepEqual(await start(owner), { ok: false, code: "ALREADY_SUBSCRIBED" });
    assert.equal(await access(owner), "vip", "a kifizetett oldal azonnal érvényre jut");
    assert.deepEqual(await start(owner), { ok: false, code: "ALREADY_SUBSCRIBED" });
  });

  it("P6: ha mégis két előfizetés jön létre, a második lemondva, a befizetése rögzül, az admin értesül", async () => {
    const owner = await parent(), first = await subscribed(owner);
    const extra = fake.subscribe(fake.subscriptions.get(first.subscription)!.customer as string, "price_vip_ho");
    await event("invoice.paid", extra.invoice);
    await event("customer.subscription.created", extra.subscription);
    await service.processEvents();
    assert.equal(fake.subscriptions.get(extra.subscription)!.status, "canceled");
    assert.equal(await access(owner), "alap");
    assert.equal((await store.paymentsOf(owner.id)).length, 2, "a visszaadandó összeg is látszik");
    assert.equal(notes.filter((x) => x.startsWith("Második előfizetés lemondva")).length, 1);
  });

  it("P7: a törölt fiókot nem terheljük, akkor sem, ha a törléskor a Stripe elérhetetlen; a fizetés nyoma megmarad", async () => {
    const owner = await parent(), { subscription } = await subscribed(owner);
    fake.down = true;
    await accounts.deleteAccount(owner.id, () => []);
    await service.cancelOrphans(new Date());
    assert.equal(fake.subscriptions.get(subscription)!.status, "active");
    fake.down = false;
    await service.reconcile();
    assert.equal(fake.subscriptions.get(subscription)!.status, "canceled");
    assert.deepEqual(await q(`SELECT a.owner_account_id, s.state FROM billing_accounts a JOIN billing_subscriptions s ON s.account_id = a.id`), [{ owner_account_id: null, state: "ended" }]);
    assert.equal(await count("billing_payments"), 1);
  });

  it("P7: fizetés nélkül a törléssel a számlázási adat is eltűnik; nyitott fizetőoldalnál annak lezárása után", async () => {
    const plain = await parent();
    await store.ensureAccount(plain.id, ADDRESS);
    await accounts.deleteAccount(plain.id, () => []);
    assert.equal(await count("billing_accounts"), 0);
    const open = await parent(), started = await start(open);
    assert.ok(started.ok);
    await accounts.deleteAccount(open.id, () => []);
    assert.equal(await count("billing_accounts"), 1);
    await service.cancelOrphans(new Date());
    assert.equal(fake.sessions.get(sessionOf(started.url))!.status, "expired");
    assert.deepEqual([await count("billing_accounts"), await count("billing_orders")], [0, 0]);
  });

  it("Tiltott szülő: nincs hozzáférés, és az előfizetése az időszak végén megszűnik", async () => {
    const owner = await parent(), { subscription } = await subscribed(owner);
    await q(`UPDATE player_accounts SET banned_at = now() WHERE id = $1`, [owner.id]);
    await service.reconcile();
    assert.equal(fake.subscriptions.get(subscription)!.cancel_at_period_end, true);
    assert.equal(await access(owner), "none");
  });

  it("Lemondás és visszavonás; a sikertelen megújítás türelmi idővel, a pótlás visszaállít", async () => {
    const owner = await parent(), { subscription } = await subscribed(owner);
    assert.deepEqual(await service.setCancel(owner.id, true), { ok: true });
    assert.equal((await store.liveSubscriptionOf(owner.id))!.cancelAtPeriodEnd, true);
    assert.deepEqual(await service.setCancel(owner.id, false), { ok: true });
    assert.equal((await store.liveSubscriptionOf(owner.id))!.cancelAtPeriodEnd, false);
    const sub = fake.subscriptions.get(subscription)!, now = new Date();
    sub.status = "past_due";
    await event("invoice.payment_failed", fake.bill(subscription, 299_000, "open"));
    await service.processEvents(now);
    assert.deepEqual([await access(owner, addDays(now, 13)), await access(owner, addDays(now, 14))], ["alap", "none"]);
    assert.equal((await store.paymentsOf(owner.id)).length, 1, "a sikertelen terhelés nem fizetés");
    sub.status = "active";
    await event("invoice.paid", fake.bill(subscription, 299_000));
    await service.processEvents(addDays(now, 5));
    assert.equal((await store.liveSubscriptionOf(owner.id))!.state, "active");
    assert.match((await service.cardUpdateUrl(owner.id) as { url: string }).url, /^https:\/\/billing\.stripe\.com\//);
    const other = await parent();
    assert.deepEqual([await service.setCancel(other.id, true), await service.cardUpdateUrl(other.id)], [{ ok: false, code: "NO_SUBSCRIPTION" }, { ok: false, code: "NO_SUBSCRIPTION" }]);
  });

  it("Félretett események: ismeretlen vevő, csomag, állapot, tört összeg — hozzáférés nélkül, egy értesítéssel", async () => {
    const owner = await parent(), { subscription } = await subscribed(owner);
    const customer = fake.subscriptions.get(subscription)!.customer as string;
    const stranger = fake.subscribe("cus_idegen", "price_vip_ho");
    fake.prices.push({ ...fake.prices[0]!, id: "price_mas", metadata: {} });
    const foreign = fake.subscribe(customer, "price_mas"), fraction = fake.bill(subscription, 123_456), trial = fake.subscribe(customer, "price_vip_ho");
    fake.subscriptions.get(trial.subscription)!.status = "trialing";
    // SPEC-VÁLTOZÁS (docs/specs/2026-12-27-elofizetes-f6-szamlazas.md 4/7): a vita állapotát a Stripe-tól kérdezzük; itt nem azonosítható fizetésé.
    fake.disputes.set("dp_1", { id: "dp_1", status: "needs_response", payment_intent: null });
    for (const [type, id] of [["customer.subscription.created", stranger.subscription], ["customer.subscription.created", foreign.subscription], ["customer.subscription.created", trial.subscription], ["invoice.paid", fraction], ["charge.dispute.created", "dp_1"]] as const) await event(type, id);
    await service.processEvents();
    await service.processEvents();
    assert.deepEqual((await q<{ error_code: string }>(`SELECT error_code FROM billing_events WHERE error_code IS NOT NULL ORDER BY 1`)).map((r) => r.error_code), ["BAD_AMOUNT", "UNKNOWN_CUSTOMER", "UNKNOWN_PRODUCT", "UNKNOWN_STATE"]);
    assert.equal(notes.length, 5);
    assert.equal(await count("billing_payments"), 1);
    // Eltérő, de egész összeg (kedvezmény a Stripe-felületen): a valódi összeg rögzül.
    await event("invoice.paid", fake.bill(subscription, 200_000));
    await service.processEvents();
    assert.match(notes.at(-1)!, /^Eltérő összegű fizetés: A befizetett összeg \(2000 Ft\)/);
  });

  it("Elérhetetlen szolgáltató: növekvő várakozás, a 12. próba után félretéve", async () => {
    await event("invoice.paid", "in_1");
    fake.down = true;
    let now = new Date(Date.now() + 1000);
    const waits: number[] = [];
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      assert.equal(await service.processEvents(now), 1, `próba ${i + 1}`);
      assert.equal(await service.processEvents(now), 0, "várakozás közben nem próbálja újra");
      const [row] = await q<{ next_attempt_at: Date | null }>(`SELECT next_attempt_at FROM billing_events`);
      if (row!.next_attempt_at) { waits.push(Math.round((row!.next_attempt_at.getTime() - now.getTime()) / 60_000)); now = row!.next_attempt_at; }
    }
    assert.deepEqual(waits, [2, 4, 8, 16, 32, 64, 128, 256, 360, 360, 360]);
    assert.deepEqual(await q(`SELECT error_code, processed_at IS NOT NULL AS done FROM billing_events`), [{ error_code: "STRIPE_0", done: true }]);
    assert.equal(notes.length, 1);
  });

  it("L1–L3: szakaszonként egy levél, párhuzamos futásnál is; hiba után újrapróba; újabb lemondás újabb visszaigazolás", async () => {
    const owner = await parent(), { subscription } = await subscribed(owner), now = new Date(), later = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
    mailDown = true;
    await service.sendMails(now);
    mailDown = false;
    await service.sendMails(later(5));
    assert.equal(mails.length, 0, "10 percen belül nem próbálja újra");
    await Promise.all([service.sendMails(later(11)), service.sendMails(later(11))]);
    await service.sendMails(later(60));
    assert.deepEqual(mails.map((m) => [m.ownerId, m.subject]), [[owner.id, "Elindult a WebSuli előfizetésed"]]);
    for (const on of [true, false, true]) { await service.setCancel(owner.id, on); await service.sendMails(later(61)); }
    assert.equal(mails.filter((m) => m.subject === "Lemondtad a WebSuli előfizetésedet").length, 2);
    await service.setCancel(owner.id, false);
    mails = [];
    fake.subscriptions.get(subscription)!.status = "past_due";
    const invoice = fake.bill(subscription, 299_000, "open");
    fake.invoices.get(invoice)!.hosted_invoice_url = "https://invoice.stripe.com/i/minta";
    await event("invoice.payment_failed", invoice);
    await service.processEvents(now);
    for (const day of [0, 1, 9, 10, 13.5, 13.6]) await service.sendMails(new Date(now.getTime() + day * 86_400_000));
    assert.deepEqual(mails.map((m) => m.subject), ["Nem sikerült az előfizetésed megújítása", "Egy hét múlva megszűnik az előfizetésed", "Holnap megszűnik az előfizetésed"]);
    assert.ok(mails.every((m) => m.text.includes("https://invoice.stripe.com/i/minta") && !m.html.includes(CHILD)));
    assert.equal(new Set(mails.map((m) => m.key)).size, 3);
    await q(`UPDATE player_accounts SET banned_at = now() WHERE id = $1`, [owner.id]);
    mails = [];
    await q(`DELETE FROM billing_mails`);
    await service.sendMails(now);
    assert.deepEqual(mails, [], "tiltott fióknak nem megy levél");
  });

  it("P8: eltérő ár mellett nem indul fizetőoldal, az admin értesül", async () => {
    fake.prices.find((p) => p.id === "price_alap_ho")!.unit_amount = 2_990;
    assert.deepEqual(await start(await parent()), { ok: false, code: "PRICE_MISMATCH" });
    assert.deepEqual([fake.sessions.size, notes.length, await count("billing_orders")], [0, 1, 0]);
  });

  it("P9: a szolgáltatónak küldött kérésekben nincs gyerekadat; a letöltésben benne van a fizetés, szolgáltatói azonosító nélkül", async () => {
    const owner = await parent();
    await subscribed(owner);
    await service.setCancel(owner.id, true);
    const [child] = await q<{ learner_id: string }>(`SELECT c.learner_id FROM family_children c JOIN families f ON f.id = c.family_id WHERE f.owner_account_id = $1`, [owner.id]);
    const sent = decodeURIComponent(JSON.stringify(fake.requests)).replaceAll("+", " ");
    assert.ok(sent.includes("Minta Szülő"));
    for (const secret of [CHILD, child!.learner_id, "grade", "evfolyam"]) assert.ok(!sent.includes(secret), secret);
    const data = JSON.stringify(await accounts.exportAccount(owner.id, () => []));
    assert.ok(data.includes('"amountHuf":2990') && data.includes("Minta utca 1."));
    assert.ok(!/cus_|sub_|in_\d|cs_/.test(data));
  });
});

describe("Előfizetés F3 — a szülő végpontjai (P10)", () => {
  let base = "", close: () => Promise<void>, session: string | null = null;
  before(async () => {
    Object.assign(process.env, { PLAYER_ACCOUNTS: "on", FAMILY_ACCOUNTS: "on" });
    const app = express();
    app.use(express.json(), (req, _res, next) => { (req as unknown as { session: unknown }).session = session ? { player: { id: session, at: Date.now() } } : {}; next(); });
    app.use("/api/player", createBillingRouter({ store: createPlayerStore(dbPool), families, billing: store, withdrawals, emailOf: (id) => accounts.playerEmailById(id), service: () => service, enabled: () => enabled }));
    const server = app.listen(0, "127.0.0.1");
    await new Promise((ok) => server.once("listening", ok));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    close = () => new Promise((ok) => server.close(() => ok()));
  });
  after(() => close());
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(`${base}/api/player/billing${path}`, { method, headers: { origin: base, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { ...(await res.json() as Record<string, unknown>), http: res.status } as Record<string, unknown> & { http: number };
  };
  const order = (over: Record<string, unknown> = {}) => {
    const { country: _country, ...address } = ADDRESS;
    return { product: "alap_ho", idempotencyKey: randomUUID(), terms: true, immediateStart: true, withdrawalNotice: true, address, ...over };
  };

  it("Minden hibaág a szerződés szerint; más szülő megrendelése nem látszik", async () => {
    session = null;
    assert.equal((await call("POST", "/checkout", order())).http, 401);
    const owner = await parent();
    session = owner.id;
    enabled = false;
    assert.deepEqual([(await call("POST", "/checkout", order())).http, (await call("GET", "")).enabled], [404, false]);
    enabled = true;
    const codes = async (body: unknown) => { const r = await call("POST", "/checkout", body); return `${r.http} ${r.code ?? "OK"}`; };
    for (const key of ["terms", "immediateStart", "withdrawalNotice"]) assert.equal(await codes(order({ [key]: false })), "400 CONSENT_REQUIRED", key);
    assert.equal(await codes(order({ address: { ...order().address, postalCode: "1" } })), "400 BAD_ADDRESS");
    for (const once of ["sajat_1", "sajat_3"]) assert.equal(await codes(order({ product: once })), "409 VIP_ONLY"); // F12: csak élő VIP mellett
    for (const bad of [{ product: "sajat_2" }, { product: "toString" }, { idempotencyKey: "x" }]) assert.equal(await codes(order(bad)), "400 BAD_REQUEST");
    session = (await parent(false)).id;
    assert.equal(await codes(order()), "409 NO_FAMILY");
    session = owner.id;
    fake.down = true;
    const body = order();
    assert.equal(await codes(body), "502 PROVIDER_UNAVAILABLE");
    fake.down = false;
    const started = await call("POST", "/checkout", body);
    assert.equal(started.http, 200, "azonos kulccsal újrapróbálható");
    assert.equal(await codes({ ...body, product: "alap_ev" }), "409 KEY_REUSED");
    assert.equal((await call("GET", `/orders/${started.orderId}`)).access, false);
    fake.pay(sessionOf(started.url as string));
    await event("checkout.session.completed", sessionOf(started.url as string));
    await service.processEvents();
    assert.equal((await call("GET", `/orders/${started.orderId}`)).access, true);
    assert.equal(await codes(order()), "409 ALREADY_SUBSCRIBED");
    const state = await call("GET", "");
    assert.deepEqual([(state.subscription as { product: string }).product, (state.payments as unknown[]).length, (state.address as { city: string }).city], ["alap_ho", 1, "Budapest"]);
    assert.equal((await call("POST", "/cancel", {})).http, 400);
    enabled = false;
    assert.equal(((await call("POST", "/cancel", { cancel: true })).subscription as { cancelAtPeriodEnd: boolean }).cancelAtPeriodEnd, true, "kikapcsolt vásárlásnál is lemondható");
    const other = await parent();
    session = other.id;
    assert.equal((await call("GET", `/orders/${started.orderId}`)).http, 404);
    assert.equal((await call("POST", "/cancel", { cancel: true })).code, "NO_SUBSCRIPTION");
    await q(`UPDATE player_accounts SET banned_at = now() WHERE id = $1`, [other.id]);
    assert.equal((await call("POST", "/checkout", order())).http, 403);
  });
});

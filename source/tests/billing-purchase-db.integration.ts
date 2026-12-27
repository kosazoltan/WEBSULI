/**
 * Előfizetés F12 (docs/specs/2026-12-27-elofizetes-f12-tananyag-vasarlas.md) V1–V7: saját tananyag egyszeri vásárlása eldobható PostgreSQL-en,
 * Stripe-utánzattal, a valódi végpontokkal és kerettel.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express from "express";
import type { AddressInfo } from "node:net";
import { after, beforeEach, describe, it } from "node:test";
import { dbPool } from "./support/authz-db-harness";
import { FakeStripe } from "./support/fake-stripe";
import { addDays, withdrawalDeadline, type ProductCode } from "../shared/billing";
import { addMonths } from "../shared/own-materials";

const { createBillingStore, exportBilling } = await import("../server/billing/store");
const { createWithdrawalStore } = await import("../server/billing/withdrawals");
const { createBillingService } = await import("../server/billing/service");
const { createStripeClient } = await import("../server/billing/stripe-client");
const { createBillingRouter } = await import("../server/billing/routes");
const { createFamilyStore } = await import("../server/player/family-store");
const { createPlayerStore } = await import("../server/player/store");
const { createPlayerAccountStore } = await import("../server/player/account-store");
const { createOwnMaterialStore } = await import("../server/own-materials/store");

const store = createBillingStore(dbPool), withdrawals = createWithdrawalStore(dbPool), families = createFamilyStore(dbPool), accounts = createPlayerAccountStore(dbPool), materials = createOwnMaterialStore(dbPool);
const q = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) => (await dbPool.query(text, params)).rows as T[];
const NAME = "Minta Szülő", CHILD = "Zsebibaba", ADDRESS = { name: NAME, country: "HU", postalCode: "1011", city: "Budapest", address: "Minta utca 1." };
type Owner = { id: string; email: string };
let fake: FakeStripe, notes: string[], mails: { ownerId: string; subject: string; text: string }[], service: ReturnType<typeof createBillingService>, grantDown = false, n = 0;

const event = (type: string, objectId: string) => store.saveEvent({ provider: "stripe", eventId: `evt_${randomUUID()}`, type, objectId });
const start = (owner: Owner, product: ProductCode, key = randomUUID()) => service.startCheckout(owner, { product, address: ADDRESS, idempotencyKey: key });
const sessionOf = (url: string) => url.split("/").at(-1)!;
const credits = async (owner: Owner, at = new Date()) => (await materials.stateOf(owner.id, at))!.credits.length;
const usable = async (owner: Owner) => (await q<{ source: string; expires_at: Date }>(`SELECT source, expires_at FROM own_material_credits c JOIN families f ON f.id = c.family_id WHERE f.owner_account_id = $1 ORDER BY source, reference`, [owner.id]));
async function subscriber(product: ProductCode = "vip_ho"): Promise<Owner> {
  const email = `f12-${++n}@example.test`, owner = { id: (await q<{ id: string }>(`INSERT INTO player_accounts (email) VALUES ($1) RETURNING id`, [email]))[0]!.id, email };
  await families.openFamily(owner.id, { terms: "t", privacy: "t", guardian: "t" });
  assert.ok((await families.addChild(owner.id, { name: CHILD, grade: 4 })).ok);
  const started = await start(owner, product);
  assert.ok(started.ok);
  fake.pay(sessionOf(started.url));
  await event("checkout.session.completed", sessionOf(started.url));
  await service.processEvents();
  return owner;
}
async function bought(owner: Owner, product: "sajat_1" | "sajat_3" = "sajat_3") {
  const started = await start(owner, product);
  assert.ok(started.ok);
  const intent = fake.payOnce(sessionOf(started.url));
  await event("checkout.session.completed", sessionOf(started.url));
  await service.processEvents();
  return { orderId: started.orderId, intent };
}
/** Beküldhető piszkozat egy lappal. */
async function draft(owner: Owner): Promise<string> {
  const made = await materials.createDraft(owner.id, { grade: 4, subject: "Matematika", topic: "Törtek", note: "" }, new Date());
  assert.ok(made.ok);
  assert.equal(await materials.addFile(owner.id, made.id, { mime: "image/jpeg", bytes: Buffer.from("x") }), "ok");
  return made.id;
}

beforeEach(async () => {
  await dbPool.query(`DELETE FROM own_material_credits; DELETE FROM own_material_requests; DELETE FROM billing_documents; DELETE FROM billing_refunds; DELETE FROM billing_withdrawals; DELETE FROM billing_events; DELETE FROM billing_payments; DELETE FROM billing_subscriptions; DELETE FROM billing_orders; DELETE FROM billing_accounts`);
  fake = new FakeStripe(); notes = []; mails = []; grantDown = false;
  service = createBillingService({
    store, withdrawals, stripe: createStripeClient({ secretKey: "minta", fetch: fake.fetch }), baseUrl: () => "https://websuli.test", termsVersion: "t-1", notify: (subject, detail) => notes.push(`${subject}: ${detail}`),
    mail: async (ownerId, mail) => void mails.push({ ownerId, subject: mail.subject, text: mail.text }),
    grantPurchase: async (order, paidAt) => { if (grantDown) throw new Error("x"); return materials.grantPurchase(order, paidAt); },
  });
});
after(() => dbPool.end());

describe("Előfizetés F12 — egyszeri vásárlás", () => {
  it("V1: csak élő VIP mellett; egyszeri fizetőoldal a lista árával; gyerekadat nem megy ki; eltérő vagy ismétlődő árnál nincs fizetőoldal", async () => {
    const alap = await subscriber("alap_ho"), vip = await subscriber();
    assert.deepEqual(await start(alap, "sajat_1"), { ok: false, code: "VIP_ONLY" });
    fake.requests = [];
    const key = randomUUID(), results = await Promise.all(Array.from({ length: 5 }, () => start(vip, "sajat_3", key)));
    assert.equal(new Set(results.map((r) => (r.ok ? r.url : r.code))).size, 1);
    const posts = fake.requests.filter((r) => r.method === "POST" && r.path === "checkout/sessions");
    assert.equal(new Set(posts.map((r) => r.body)).size, 1);
    const body = new URLSearchParams(posts[0]!.body);
    assert.deepEqual([body.get("mode"), body.get("line_items[0][price]"), body.has("payment_intent_data[metadata][order_id]"), body.has("subscription_data[metadata][order_id]")], ["payment", "price_sajat_3", true, false]);
    assert.ok(!fake.requests.some((r) => decodeURIComponent(r.body + r.path).includes(CHILD)));
    const price = fake.prices.find((p) => p.id === "price_sajat_1")!;
    for (const wrong of [{ unit_amount: 499_100 }, { recurring: { interval: "month", interval_count: 1 } }]) {
      const saved = { ...price };
      Object.assign(price, wrong);
      assert.deepEqual(await start(vip, "sajat_1"), { ok: false, code: "PRICE_MISMATCH" });
      Object.assign(price, saved);
    }
  });

  it("V2: ismételt, párhuzamos és megszakadt feldolgozás → egy fizetés, egy számlasor, három egység, egy levél", async () => {
    const owner = await subscriber(), started = await start(owner, "sajat_3");
    assert.ok(started.ok);
    const session = sessionOf(started.url);
    fake.payOnce(session);
    grantDown = true;
    await event("checkout.session.completed", session);
    await service.processEvents();
    assert.deepEqual([(await store.orderOf(owner.id, started.orderId))!.status, await credits(owner)], ["pending", 0], "a jóváírás előtt megszakadt: a megrendelés függőben marad");
    grantDown = false;
    for (let i = 0; i < 4; i++) await event("checkout.session.completed", session);
    await Promise.all([service.processEvents(), service.processEvents(), service.reconcile(new Date(Date.now() + 11 * 60_000))]);
    await service.reconcile(new Date(Date.now() + 3 * 3_600_000));
    assert.deepEqual([(await store.orderOf(owner.id, started.orderId))!.status, await credits(owner)], ["paid", 3]);
    assert.deepEqual(await q(`SELECT p.amount_huf, d.product, d.period_start, d.kind FROM billing_payments p JOIN billing_documents d ON d.payment_id = p.id WHERE p.order_id = $1`, [started.orderId]), [{ amount_huf: 12_990, product: "sajat_3", period_start: null, kind: "invoice" }]);
    const [purchase] = (await usable(owner));
    const [paid] = await q<{ paid_at: Date }>(`SELECT paid_at FROM billing_payments WHERE order_id = $1`, [started.orderId]);
    assert.ok(Math.abs(purchase!.expires_at.getTime() - addMonths(paid!.paid_at, 12).getTime()) < 4 * 3_600_000);
    mails = [];
    await Promise.all([service.sendMails(), service.sendMails()]);
    await service.sendMails(new Date(Date.now() + 3_600_000));
    const sent = mails.filter((m) => m.subject.includes("saját tananyagért"));
    assert.equal(sent.length, 1);
    assert.match(sent[0]!.text, /3 saját tananyag, 12\s990\sFt, egyszeri fizetés\. Nem újul meg\./);
    assert.deepEqual(notes, []);
  });

  it("V3: visszatérés, kifizetetlen és elhagyott fizetőoldal nem ad keretet; a késve beérkező pénz igen", async () => {
    const owner = await subscriber(), started = await start(owner, "sajat_1");
    assert.ok(started.ok);
    const session = sessionOf(started.url);
    fake.payOnce(session, false);
    await event("checkout.session.completed", session);
    await service.processEvents();
    assert.deepEqual([(await store.orderOf(owner.id, started.orderId))!.status, await credits(owner)], ["pending", 0]);
    assert.deepEqual(await start(owner, "sajat_1"), { ok: false, code: "JUST_PAID" });
    fake.payOnce(session);
    await service.reconcile(new Date(Date.now() + 5 * 3_600_000));
    assert.equal(await credits(owner), 1);
    const left = await start(owner, "sajat_1");
    assert.ok(left.ok);
    await service.reconcile(new Date(Date.now() + 5 * 3_600_000));
    assert.deepEqual([(await store.orderOf(owner.id, left.orderId))!.status, await credits(owner)], ["expired", 1]);
  });

  it("V3: család nélküli vevőnél a pénz rögzül és az admin értesül; ismeretlen egyszeri fizetés félre kerül", async () => {
    const owner = await subscriber(), started = await start(owner, "sajat_1");
    assert.ok(started.ok);
    fake.payOnce(sessionOf(started.url));
    await q(`DELETE FROM family_children WHERE family_id = (SELECT id FROM families WHERE owner_account_id = $1)`, [owner.id]);
    await q(`DELETE FROM families WHERE owner_account_id = $1`, [owner.id]);
    await event("checkout.session.completed", sessionOf(started.url));
    fake.sessions.set("cs_idegen", { id: "cs_idegen", mode: "payment", status: "complete", payment_status: "paid", subscription: null });
    await event("checkout.session.completed", "cs_idegen");
    await service.processEvents();
    assert.equal((await q(`SELECT 1 FROM billing_payments WHERE order_id = $1`, [started.orderId])).length, 1);
    assert.match(notes.join("\n"), /Vásárlás családi fiók nélkül/);
    assert.match(notes.join("\n"), /UNKNOWN_ORDER/);
  });

  it("V4: a havi keret fogy előbb; a vásárolt a VIP vége után is él, 12 hónapig", async () => {
    const owner = await subscriber(), now = new Date();
    await materials.grantVip(now, owner.id);
    await bought(owner, "sajat_1");
    assert.equal(await credits(owner), 2);
    const request = await draft(owner);
    assert.ok((await materials.submit(owner.id, request, now)).ok);
    assert.deepEqual(await q(`SELECT source FROM own_material_credits WHERE request_id = $1`, [request]), [{ source: "vip" }]);
    await q(`UPDATE billing_subscriptions SET state = 'ended'`);
    assert.equal(await credits(owner, addMonths(now, 11)), 1);
    assert.equal(await credits(owner, addDays(addMonths(now, 12), 1)), 0);
  });

  it("V5: elállás — a keret azonnal zárt, az előfizetés él, jóváhagyás után a teljes ár megy vissza, sztornósorral", async () => {
    const owner = await subscriber(), other = await subscriber(), { orderId, intent } = await bought(owner), now = new Date();
    assert.deepEqual(await withdrawals.declarePurchase(other.id, orderId, NAME, now), { ok: false, code: "NO_PURCHASE" });
    const [paid] = await q<{ paid_at: Date }>(`SELECT paid_at FROM billing_payments WHERE order_id = $1`, [orderId]), deadline = withdrawalDeadline(paid!.paid_at);
    assert.deepEqual(await withdrawals.declarePurchase(owner.id, orderId, NAME, deadline), { ok: false, code: "WITHDRAWAL_EXPIRED" });
    const ids = await Promise.all(Array.from({ length: 10 }, () => withdrawals.declarePurchase(owner.id, orderId, NAME, now)));
    assert.equal(new Set(ids.map((r) => (r.ok ? r.id : r.code))).size, 1);
    const id = ids[0]!.ok ? ids[0]!.id : "";
    assert.equal(await credits(owner), 0);
    await service.withdrawals.run(id);
    assert.equal((await store.liveSubscriptionOf(owner.id))?.state, "active");
    assert.equal(await withdrawals.statusOf(owner.id, now), null, "az előfizetés nézetében nem elállás");
    assert.match(mails.at(-1)!.text, /Szerződés: 3 saját tananyag egyszeri vásárlása, 12\s990\sFt[\s\S]*Az előfizetésedet ez nem érinti/);
    assert.equal(fake.refunds.length, 0);
    assert.deepEqual((await withdrawals.list()).map((w) => [w.product, w.amountHuf, w.externalId]), [["sajat_3", 12_990, intent]]);
    assert.equal(await withdrawals.approve(id, "admin-1", now), "ok");
    await Promise.all([service.withdrawals.run(id), service.withdrawals.run(id)]);
    assert.deepEqual(fake.refunds.map((r) => [r.payment_intent, r.amount]), [[intent, 1_299_000]]);
    assert.deepEqual(await q(`SELECT d.kind, d.product FROM billing_documents d JOIN billing_payments p ON p.id = d.payment_id WHERE p.order_id = $1 ORDER BY d.kind`, [orderId]), [{ kind: "invoice", product: "sajat_3" }, { kind: "storno", product: "sajat_3" }]);
    const [view] = await withdrawals.purchasesOf(owner.id, new Date());
    assert.ok(view?.withdrawal?.refundedAt && view.withdrawUntil === null);
    assert.equal(((await exportBilling(dbPool, owner.id))!.withdrawals as { product: string }[])[0]!.product, "sajat_3");
    // Az ismételt szolgáltatói esemény nem adja vissza a keretet.
    await event("checkout.session.completed", [...fake.sessions.values()].find((s) => s.payment_intent === intent)!.id as string);
    await service.processEvents();
    assert.equal(await credits(owner), 0);
  });

  it("V5, V6: felhasznált vásárlástól nem lehet elállni, visszavont kérés után igen; párhuzamosan pontosan az egyik érvényesül", async () => {
    const owner = await subscriber(), { orderId } = await bought(owner, "sajat_1"), request = await draft(owner);
    assert.ok((await materials.submit(owner.id, request, new Date())).ok);
    assert.deepEqual(await withdrawals.declarePurchase(owner.id, orderId, NAME, new Date()), { ok: false, code: "PURCHASE_USED" });
    assert.equal((await withdrawals.purchasesOf(owner.id, new Date()))[0]!.used, true);
    assert.ok(await materials.withdraw(owner.id, request));
    assert.ok((await withdrawals.declarePurchase(owner.id, orderId, NAME, new Date())).ok);
    const wins = { submit: 0, withdraw: 0 };
    for (let round = 0; round < 12; round++) {
      const parent = await subscriber(), purchase = await bought(parent, "sajat_1"), waiting = await draft(parent);
      const jobs = [() => materials.submit(parent.id, waiting, new Date()), () => withdrawals.declarePurchase(parent.id, purchase.orderId, NAME, new Date())];
      const results = round % 2 ? (await Promise.all(jobs.reverse().map((job) => job()))).reverse() : await Promise.all(jobs.map((job) => job()));
      assert.equal(results.filter((r) => r.ok).length, 1);
      wins[results[0]!.ok ? "submit" : "withdraw"]++;
    }
    assert.equal(wins.submit + wins.withdraw, 12);
  });

  it("V7: vita alatt a keret zárt és elállni sem lehet; megnyert vita után nyitott, elvesztett után zárt", async () => {
    const owner = await subscriber(), { orderId, intent } = await bought(owner), dispute = async (status: string) => {
      fake.disputes.set("dp_1", { id: "dp_1", status, payment_intent: intent });
      await event("charge.dispute.created", "dp_1");
      await service.processEvents();
      return credits(owner);
    };
    assert.equal(await dispute("warning_needs_response"), 3);
    assert.equal(await dispute("needs_response"), 0);
    assert.deepEqual(await withdrawals.declarePurchase(owner.id, orderId, NAME, new Date()), { ok: false, code: "NO_PURCHASE" });
    assert.equal(await dispute("won"), 3);
    assert.equal(await dispute("lost"), 0);
    assert.equal((await store.liveSubscriptionOf(owner.id))?.state, "active");
    assert.equal(notes.filter((note) => note.startsWith("Vitatott fizetés")).length, 4);
  });

  it("V1, V5: a végpontok a szerződés szerint válaszolnak", async () => {
    Object.assign(process.env, { PLAYER_ACCOUNTS: "on", FAMILY_ACCOUNTS: "on" });
    const owner = await subscriber(), { orderId } = await bought(owner, "sajat_1"), app = express().use(express.json());
    app.use((req, _res, next) => { (req as unknown as { session: unknown }).session = { player: { id: owner.id, at: Date.now() } }; next(); });
    app.use(createBillingRouter({ store: createPlayerStore(dbPool), families, billing: store, withdrawals, emailOf: accounts.playerEmailById, service: () => service, enabled: () => true }));
    const server = app.listen(0, "127.0.0.1");
    await new Promise((ok) => server.once("listening", ok));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const call = async (path: string, body?: unknown) => {
      const res = await fetch(`${base}${path}`, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify(body) });
      return { status: res.status, json: await res.json() as Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any -- a válasz szabad alakú
    };
    try {
      const view = await call("/billing");
      assert.equal(view.status, 200);
      assert.deepEqual(view.json.purchases.map((p: Record<string, unknown>) => [p.id, p.product, p.used, p.withdrawal, typeof p.withdrawUntil]), [[orderId, "sajat_1", false, null, "string"]]);
      assert.equal((await call(`/billing/orders/${orderId}`)).json.product, "sajat_1");
      assert.equal((await call("/billing/withdraw-purchase", { orderId, name: NAME })).status, 400);
      const foreign = await call("/billing/withdraw-purchase", { orderId: "nincs", name: NAME, confirm: true });
      assert.deepEqual([foreign.status, foreign.json.code], [409, "NO_PURCHASE"]);
      const done = await call("/billing/withdraw-purchase", { orderId, name: NAME, confirm: true });
      assert.equal(done.status, 200);
      assert.ok(done.json.purchases[0].withdrawal.receivedAt);
    } finally { server.close(); }
  });
});

/**
 * Előfizetés F7 (docs/specs/2026-12-26-elofizetes-f7-elallas.md) E1–E8: elállás és visszatérítés eldobható PostgreSQL-en, Stripe-utánzattal, a
 * valódi végpontokkal.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express, { type RequestHandler } from "express";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, describe, it } from "node:test";
import { dbPool } from "./support/authz-db-harness";
import { FakeStripe } from "./support/fake-stripe";
import { addDays, entitlementOf, withdrawalDeadline } from "../shared/billing";

const { createBillingStore, exportBilling } = await import("../server/billing/store");
const { createWithdrawalStore } = await import("../server/billing/withdrawals");
const { createBillingService } = await import("../server/billing/service");
const { createStripeClient } = await import("../server/billing/stripe-client");
const { createBillingRouter } = await import("../server/billing/routes");
const { registerWithdrawalAdmin } = await import("../server/billing/withdrawal-admin");
const { createFamilyStore } = await import("../server/player/family-store");
const { createPlayerStore } = await import("../server/player/store");
const { createPlayerAccountStore } = await import("../server/player/account-store");

const store = createBillingStore(dbPool), withdrawals = createWithdrawalStore(dbPool), families = createFamilyStore(dbPool), accounts = createPlayerAccountStore(dbPool);
const q = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) => (await dbPool.query(text, params)).rows as T[];
const NAME = "Minta Szülő", MINUTE = 60_000;

let fake: FakeStripe, notes: string[], mails: { ownerId: string; subject: string; text: string; key: string }[], mailDown: boolean, service: ReturnType<typeof createBillingService>, n = 0;
async function subscribed() {
  const email = `f7-${++n}@example.test`;
  const [row] = await q<{ id: string }>(`INSERT INTO player_accounts (email) VALUES ($1) RETURNING id`, [email]), owner = { id: row!.id, email };
  const started = await service.startCheckout(owner, { product: "alap_ho", address: { name: NAME, country: "HU", postalCode: "1011", city: "Budapest", address: "Minta utca 1." }, idempotencyKey: randomUUID() });
  assert.ok(started.ok);
  const session = started.url.split("/").at(-1)!, paid = fake.pay(session);
  await event("checkout.session.completed", session);
  await service.processEvents();
  assert.equal(await tier(owner.id), "alap");
  return { ...owner, ...paid };
}
const event = (type: string, objectId: string) => store.saveEvent({ provider: "stripe", eventId: `evt_${randomUUID()}`, type, objectId });
const tier = async (id: string) => entitlementOf(await store.liveSubscriptionOf(id), new Date()).tier;
const refundPosts = () => fake.requests.filter((r) => r.method === "POST" && r.path === "refunds").length;
async function declared(ownerId: string, now = new Date()) {
  const result = await withdrawals.declare(ownerId, NAME, now);
  assert.ok(result.ok);
  return result.id;
}
const rowOf = async (id: string) => (await withdrawals.get(id))!;

beforeEach(async () => {
  await dbPool.query(`DELETE FROM billing_documents; DELETE FROM billing_refunds; DELETE FROM billing_withdrawals; DELETE FROM billing_events; DELETE FROM billing_payments; DELETE FROM billing_subscriptions; DELETE FROM billing_orders; DELETE FROM billing_accounts`);
  fake = new FakeStripe(); notes = []; mails = []; mailDown = false;
  service = createBillingService({
    store, withdrawals, grantPurchase: async () => { throw new Error("itt nincs egyszeri vásárlás"); }, stripe: createStripeClient({ secretKey: "minta", fetch: fake.fetch }), baseUrl: () => "https://websuli.test", termsVersion: "t-1", notify: (subject, detail) => notes.push(`${subject}: ${detail}`),
    mail: async (ownerId, mail, key) => { if (mailDown) throw new Error("x"); mails.push({ ownerId, subject: mail.subject, text: mail.text, key }); },
  });
});
after(() => dbPool.end());

describe("Előfizetés F7 — elállás", () => {
  it("E1: az utolsó pillanatban elfogadott, a határidőtől nem; elutasításkor nincs írás", async () => {
    const owner = await subscribed(), [sub] = await q<{ created_at: Date }>(`SELECT created_at FROM billing_subscriptions`), deadline = withdrawalDeadline(sub!.created_at);
    assert.deepEqual(await withdrawals.deadlineOf(owner.id), deadline);
    assert.deepEqual(await withdrawals.declare(owner.id, NAME, deadline), { ok: false, code: "WITHDRAWAL_EXPIRED" });
    assert.deepEqual(await q(`SELECT id FROM billing_withdrawals`), []);
    const last = new Date(deadline.getTime() - 1);
    assert.ok((await withdrawals.declare(owner.id, NAME, last)).ok);
    assert.deepEqual(await q(`SELECT received_at FROM billing_withdrawals`), [{ received_at: last }]);
  });

  it("E2: 20 párhuzamos beküldés → egy nyilatkozat, egy elismervény; vége a hozzáférésnek és a terhelésnek; pénz jóváhagyásig nem megy", async () => {
    const owner = await subscribed(), now = new Date();
    const ids = await Promise.all(Array.from({ length: 20 }, () => declared(owner.id, now)));
    assert.equal(new Set(ids).size, 1);
    await Promise.all(ids.map((id) => service.withdrawals.run(id)));
    assert.deepEqual([await tier(owner.id), fake.subscriptions.get(owner.subscription)!.status], ["none", "canceled"]);
    assert.deepEqual(await q(`SELECT state FROM billing_subscriptions`), [{ state: "revoked" }]);
    assert.deepEqual(mails.map((m) => [m.ownerId, m.subject]), [[owner.id, "Megkaptuk az elállásodat"]]);
    assert.equal(refundPosts(), 0);
    // A Stripe késve érkező jelzése nem változtat; az újra beküldött nyilatkozat a meglévő.
    await event("customer.subscription.deleted", owner.subscription);
    await service.processEvents();
    assert.deepEqual(await q(`SELECT state FROM billing_subscriptions`), [{ state: "revoked" }]);
    assert.equal(await declared(owner.id), ids[0]);
    assert.deepEqual(await withdrawals.declare(owner.id, NAME, addDays(now, 2)), { ok: false, code: "NO_SUBSCRIPTION" });
    assert.deepEqual(notes, []);
  });

  it("E3: elérhetetlen Stripe és levelezés mellett is rögzül; a következő futások pótolják, az ötödik hiba jelez", async () => {
    const owner = await subscribed();
    fake.down = mailDown = true;
    let now = new Date();
    const id = await declared(owner.id, now);
    for (let i = 0; i < 5; i++) { await service.withdrawals.runDue(now); now = (await rowOf(id)).nextRunAt!; }
    assert.deepEqual([(await rowOf(id)).ackSentAt, (await rowOf(id)).stoppedAt, notes.length], [null, null, 1]);
    assert.match(notes[0]!, /Elakadt egy elállás/);
    fake.down = false;
    await service.withdrawals.runDue(new Date(now.getTime() - MINUTE));
    assert.equal((await rowOf(id)).stoppedAt, null, "a várakozási idő előtt nem próbál újra");
    await service.withdrawals.runDue(now);
    assert.deepEqual([(await rowOf(id)).stoppedAt, (await rowOf(id)).ackSentAt], [now, null], "a levél hibája nem tartja fel a leállítást");
    mailDown = false;
    await service.withdrawals.runDue((await rowOf(id)).nextRunAt!);
    assert.deepEqual([mails.length, await tier(owner.id)], [1, "none"]);
  });

  it("E2: elállás után újra előfizethet, és az új előfizetéstől is elállhat; a régi visszatérítése ettől független", async () => {
    const owner = await subscribed(), first = await declared(owner.id);
    await service.withdrawals.run(first);
    const again = await service.startCheckout(owner, { product: "alap_ho", address: { name: NAME, country: "HU", postalCode: "1011", city: "Budapest", address: "Minta utca 1." }, idempotencyKey: randomUUID() });
    assert.ok(again.ok);
    const session = again.url.split("/").at(-1)!, second = fake.pay(session);
    await event("checkout.session.completed", session);
    await service.processEvents();
    assert.equal(await tier(owner.id), "alap");
    assert.equal(await withdrawals.approve(first, "admin-1", new Date()), "ok");
    await service.withdrawals.run(first);
    assert.deepEqual(fake.refunds.map((r) => r.payment_intent), [`pi_${owner.invoice}`]);
    assert.equal(await tier(owner.id), "alap");
    assert.notEqual(await declared(owner.id), first);
    assert.equal(fake.subscriptions.get(second.subscription)!.status, "active", "a leállítás a futás dolga");
  });
});

describe("Előfizetés F7 — visszatérítés", () => {
  async function ready() {
    const owner = await subscribed(), id = await declared(owner.id);
    await service.withdrawals.run(id);
    mails = [];
    return { owner, id };
  }
  const approve = async (id: string, now = new Date()) => { assert.equal(await withdrawals.approve(id, "admin-1", now), "ok"); await service.withdrawals.run(id, now); };

  it("E4: 20 párhuzamos jóváhagyás → egy visszatérítés a teljes összegre, egy levél, a jóváhagyó rögzül", async () => {
    const { owner, id } = await ready();
    const results = await Promise.all(Array.from({ length: 20 }, async (_, i) => { const r = await withdrawals.approve(id, `admin-${i}`, new Date()); await service.withdrawals.run(id); return r; }));
    assert.deepEqual(results.filter((r) => r === "ok").length, 1);
    assert.deepEqual([fake.refunds.length, fake.refunds[0]!.amount, refundPosts()], [1, 299_000, 1]);
    const row = await rowOf(id), [refund] = await q(`SELECT amount_huf, status, approved_by FROM billing_refunds`);
    assert.deepEqual(refund, { amount_huf: 2990, status: "succeeded", approved_by: row.approvedBy });
    assert.ok(row.refundedAt && row.nextRunAt === null && row.approvedBy === `admin-${results.indexOf("ok")}`);
    assert.deepEqual(mails.map((m) => [m.ownerId, m.subject]), [[owner.id, "Visszautaltuk az előfizetésed árát"]]);
    assert.equal(await withdrawals.approve(id, "admin-1", new Date()), "ALREADY");
    assert.equal(await withdrawals.approve("nincs", "admin-1", new Date()), "NOT_FOUND");
  });

  it("E5: a Stripe felületén visszaadott rész beleszámít; a teljesen visszaadottra nem indul új", async () => {
    const { owner, id } = await ready();
    fake.refunds.push({ id: "re_kezi", payment_intent: `pi_${owner.invoice}`, amount: 100_000, status: "succeeded" });
    await approve(id);
    assert.deepEqual(fake.refunds.map((r) => r.amount), [100_000, 199_000]);
    assert.deepEqual((await q(`SELECT amount_huf, approved_by FROM billing_refunds ORDER BY amount_huf`)), [{ amount_huf: 1000, approved_by: null }, { amount_huf: 1990, approved_by: "admin-1" }]);
    const other = await ready();
    fake.refunds.push({ id: "re_kezi2", payment_intent: `pi_${other.owner.invoice}`, amount: 299_000, status: "succeeded" });
    const before = refundPosts();
    await approve(other.id);
    assert.equal(refundPosts(), before);
    assert.ok((await rowOf(other.id)).refundedAt);
  });

  it("E4: megszakadt futás után sem megy ki kétszer a pénz (a Stripe elfogadta, de a válasz elveszett)", async () => {
    const { id } = await ready(), real = fake.fetch;
    fake.fetch = async (input, init) => { const res = await real(input, init); if (init?.method === "POST" && String(input).endsWith("/refunds")) throw new TypeError("megszakadt"); return res; };
    service = createBillingService({ store, withdrawals, grantPurchase: async () => { throw new Error("itt nincs egyszeri vásárlás"); }, stripe: createStripeClient({ secretKey: "minta", fetch: (i, o) => fake.fetch(i, o) }), baseUrl: () => "https://websuli.test", termsVersion: "t-1", notify: (s) => notes.push(s), mail: async () => undefined });
    await approve(id);
    assert.equal((await rowOf(id)).refundedAt, null);
    fake.fetch = real;
    await service.withdrawals.runDue((await rowOf(id)).nextRunAt!);
    assert.ok((await rowOf(id)).refundedAt);
    assert.deepEqual([fake.refunds.length, notes], [1, []]);
  });

  it("E6: azonnal meghiúsult visszatérítés → értesítés, nincs önműködő ismétlés, kétnaponta emlékeztet, újra jóváhagyható", async () => {
    const { id } = await ready(), now = new Date();
    fake.refundStatus = "failed";
    await approve(id, now);
    assert.deepEqual([notes.length, (await rowOf(id)).failedAt], [1, now]);
    assert.match(notes[0]!, /Nem sikerült a visszatérítés.*REFUND_FAILED/);
    await service.withdrawals.runDue(addDays(now, 1));
    await service.withdrawals.runDue(addDays(now, 2));
    assert.deepEqual([refundPosts(), notes.length], [1, 2]);
    fake.refundStatus = "succeeded";
    await approve(id, addDays(now, 3));
    assert.ok((await rowOf(id)).refundedAt);
    assert.deepEqual(fake.refunds.map((r) => r.status), ["failed", "succeeded"]);
  });

  it("E6: a bank utólag visszadobja → az esemény újranyitja; ismeretlen visszatérítés jelzése az adminhoz megy", async () => {
    const { id } = await ready();
    fake.refundStatus = "pending";
    await approve(id);
    assert.deepEqual([(await rowOf(id)).refundedAt, mails.length], [null, 0]);
    fake.refunds[0]!.status = "succeeded";
    await event("refund.updated", fake.refunds[0]!.id as string);
    await service.processEvents();
    assert.ok((await rowOf(id)).refundedAt);
    assert.equal(mails.length, 1);
    fake.refunds[0]!.status = "failed";
    await event("refund.failed", fake.refunds[0]!.id as string);
    await service.processEvents();
    const row = await rowOf(id);
    assert.ok(row.failedAt && !row.refundedAt && refundPosts() === 1);
    assert.equal(notes.length, 1);
    await event("refund.failed", "re_idegen");
    await event("refund.updated", "re_idegen");
    await service.processEvents();
    assert.match(notes[1]!, /refund\.failed.*re_idegen/);
    assert.equal(notes.length, 2);
  });

  it("E8: jóváhagyás nélkül a 7. naptól kétnaponta emlékeztet; törölt fióknál is visszamegy a pénz", async () => {
    const { owner, id } = await ready(), { receivedAt } = await rowOf(id);
    await service.withdrawals.runDue(addDays(receivedAt, 6));
    assert.equal(notes.length, 0);
    for (const day of [7, 8, 9]) await service.withdrawals.runDue(addDays(receivedAt, day));
    assert.equal(notes.length, 2);
    assert.match(notes[0]!, /vár jóváhagyásra/);
    await q(`DELETE FROM player_accounts WHERE id = $1`, [owner.id]);
    await approve(id);
    assert.ok((await rowOf(id)).refundedAt);
    assert.equal(mails.length, 0);
  });

  it("Az adatletöltésben benne van az elállás, szolgáltatói azonosító nélkül", async () => {
    const { owner } = await ready();
    const data = await exportBilling(dbPool, owner.id);
    assert.equal((data!.withdrawals as { name: string }[])[0]!.name, NAME);
    assert.ok(!JSON.stringify(data).includes(owner.subscription));
  });
});

describe("Előfizetés F7 — végpontok (E7, E8)", () => {
  let base = "", close: () => Promise<void>, session: string | null = null, isAdmin = false, connected = true;
  before(async () => {
    Object.assign(process.env, { PLAYER_ACCOUNTS: "on", FAMILY_ACCOUNTS: "on" });
    const app = express();
    app.use(express.json(), (req, _res, next) => { (req as unknown as { session: unknown }).session = session ? { player: { id: session, at: Date.now() } } : {}; next(); });
    const admin: RequestHandler = (req, res, next) => { if (!isAdmin) { res.status(403).json({}); return; } (req as unknown as { user: unknown }).user = { id: "admin-1" }; next(); };
    registerWithdrawalAdmin(app, admin, { store: withdrawals, service: () => (connected ? service : null) });
    app.use("/api/player", createBillingRouter({ store: createPlayerStore(dbPool), families, billing: store, withdrawals, emailOf: (id) => accounts.playerEmailById(id), service: () => (connected ? service : null), enabled: () => false }));
    const server = app.listen(0, "127.0.0.1");
    await new Promise((ok) => server.once("listening", ok));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    close = () => new Promise((ok) => server.close(() => ok()));
  });
  after(() => close());
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(`${base}${path}`, { method, headers: { origin: base, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { http: res.status, body: await res.json() as Record<string, unknown> & { id?: string }[] };
  };
  const WITHDRAW = "/api/player/billing/withdraw", VIEW = "/api/player/billing", ADMIN = "/api/admin/withdrawals";

  it("Kikapcsolt vásárlásnál és szolgáltató nélkül is el lehet állni; hibaágak; más szülő semmit nem lát", async () => {
    session = null;
    assert.equal((await call("POST", WITHDRAW, { name: NAME, confirm: true })).http, 401);
    const owner = await subscribed(), other = await subscribed();
    session = owner.id;
    for (const bad of [{}, { name: NAME }, { name: " ", confirm: true }, { name: NAME, confirm: false }, { name: NAME, confirm: true, extra: 1 }]) assert.equal((await call("POST", WITHDRAW, bad)).http, 400);
    const before = (await call("GET", VIEW)).body;
    assert.ok(before.withdrawUntil && before.withdrawal === null && before.subscription);
    connected = false;
    const done = await call("POST", WITHDRAW, { name: NAME, confirm: true });
    connected = true;
    assert.equal(done.http, 200);
    assert.deepEqual([(done.body.withdrawal as { stopped: boolean }).stopped, (await call("GET", VIEW)).body.withdrawUntil], [false, null]);
    await service.withdrawals.runDue(new Date(Date.now() + MINUTE));
    const view = (await call("GET", VIEW)).body;
    assert.deepEqual([view.subscription, (view.withdrawal as { stopped: boolean }).stopped], [null, true]);
    session = other.id;
    const theirs = (await call("GET", VIEW)).body;
    assert.ok(theirs.withdrawal === null && theirs.subscription);
    assert.equal(await tier(other.id), "alap");
    await q(`UPDATE billing_subscriptions SET created_at = now() - interval '30 days' WHERE external_id = $1`, [other.subscription]);
    const late = await call("POST", WITHDRAW, { name: NAME, confirm: true });
    assert.deepEqual([late.http, late.body.code], [409, "WITHDRAWAL_EXPIRED"]);
  });

  it("Az admin látja és jóváhagyja; más nem; szolgáltató nélkül nincs jóváhagyás", async () => {
    const owner = await subscribed(), id = await declared(owner.id);
    await service.withdrawals.run(id);
    isAdmin = false;
    assert.deepEqual([(await call("GET", ADMIN)).http, (await call("POST", `${ADMIN}/${id}/approve`)).http], [403, 403]);
    isAdmin = true;
    const [row] = (await call("GET", ADMIN)).body as unknown as Record<string, unknown>[];
    assert.deepEqual([row!.id, row!.name, row!.amountHuf, row!.approvedAt], [id, NAME, 2990, null]);
    connected = false;
    assert.equal((await call("POST", `${ADMIN}/${id}/approve`)).http, 503);
    connected = true;
    assert.equal((await rowOf(id)).approvedAt, null);
    assert.equal((await call("POST", `${ADMIN}/nincs/approve`)).http, 404);
    const approved = await call("POST", `${ADMIN}/${id}/approve`);
    assert.ok(approved.http === 200 && (approved.body as unknown as { refundedAt: string }[])[0]!.refundedAt);
    assert.equal((await call("POST", `${ADMIN}/${id}/approve`)).http, 409);
    assert.equal(fake.refunds.length, 1);
  });
});

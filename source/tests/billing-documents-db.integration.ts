/**
 * Előfizetés F6 (docs/specs/2026-12-27-elofizetes-f6-szamlazas.md) B1–B5, B7, V1, V2: számlák, sztornók és vitatott fizetés eldobható PostgreSQL-en,
 * Stripe- és számlázó-utánzattal.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express, { type RequestHandler } from "express";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, describe, it } from "node:test";
import { dbPool } from "./support/authz-db-harness";
import { FakeInvoicer } from "./support/fake-invoicer";
import { FakeStripe } from "./support/fake-stripe";
import { addDays, entitlementOf, type VatSetting } from "../shared/billing";
import { mulberry32 } from "../shared/seeded";

const { createBillingStore, exportBilling } = await import("../server/billing/store");
const { createWithdrawalStore } = await import("../server/billing/withdrawals");
const { createDocumentRunner, createDocumentStore } = await import("../server/billing/documents");
const { registerDocumentAdmin } = await import("../server/billing/document-admin");
const { createBillingService } = await import("../server/billing/service");
const { createStripeClient } = await import("../server/billing/stripe-client");

const store = createBillingStore(dbPool), withdrawals = createWithdrawalStore(dbPool), documents = createDocumentStore(dbPool);
const q = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) => (await dbPool.query(text, params)).rows as T[];
const BUYER = { name: "Minta Szülő", country: "HU", postalCode: "1011", city: "Budapest", address: "Minta utca 1." };

let fake: FakeStripe, invoicer: FakeInvoicer, connected: boolean, vat: VatSetting | null, notes: string[], logs: string[], service: ReturnType<typeof createBillingService>, n = 0;
const runner = createDocumentRunner({ store: documents, locks: store, invoicer: () => (connected ? invoicer : null), vat: () => vat, notify: (subject, detail) => notes.push(`${subject}: ${detail}`), log: (message) => logs.push(message) });
const event = (type: string, objectId: string) => store.saveEvent({ provider: "stripe", eventId: `evt_${randomUUID()}`, type, objectId });
const tier = async (id: string) => entitlementOf(await store.liveSubscriptionOf(id), new Date()).tier;
const stateOf = async (externalId: string) => (await q<{ state: string }>(`SELECT state FROM billing_subscriptions WHERE external_id = $1`, [externalId]))[0]!.state;
const rows = () => q<{ id: string; kind: string; status: string; number: string | null; error_code: string | null }>(`SELECT id, kind, status, number, error_code FROM billing_documents ORDER BY created_at, kind`);
/** Percekkel később: a várakozó újrapróbák is sorra kerülnek. */
const later = (minutes: number) => new Date(Date.now() + minutes * 60_000);

async function subscribed(product: "alap_ho" | "alap_ev" = "alap_ho") {
  const email = `f6-${++n}@example.test`, [row] = await q<{ id: string }>(`INSERT INTO player_accounts (email) VALUES ($1) RETURNING id`, [email]);
  const started = await service.startCheckout({ id: row!.id, email }, { product, address: BUYER, idempotencyKey: randomUUID() });
  assert.ok(started.ok);
  const session = started.url.split("/").at(-1)!, paid = fake.pay(session);
  await event("checkout.session.completed", session);
  await service.processEvents();
  assert.equal(await tier(row!.id), "alap");
  return { id: row!.id, email, ...paid };
}
async function refunded(ownerId: string) {
  const result = await withdrawals.declare(ownerId, BUYER.name, new Date());
  assert.ok(result.ok);
  await service.withdrawals.run(result.id);
  assert.equal(await withdrawals.approve(result.id, "admin-1", new Date()), "ok");
  await service.withdrawals.run(result.id);
  return result.id;
}

beforeEach(async () => {
  await dbPool.query(`DELETE FROM billing_documents; DELETE FROM billing_refunds; DELETE FROM billing_withdrawals; DELETE FROM billing_events; DELETE FROM billing_payments; DELETE FROM billing_subscriptions; DELETE FROM billing_orders; DELETE FROM billing_accounts`);
  fake = new FakeStripe(); invoicer = new FakeInvoicer(); connected = true; vat = "27"; notes = []; logs = [];
  service = createBillingService({
    store, withdrawals, grantPurchase: async () => { throw new Error("itt nincs egyszeri vásárlás"); }, stripe: createStripeClient({ secretKey: "minta", fetch: fake.fetch }), baseUrl: () => "https://websuli.test", termsVersion: "t-1", notify: (subject, detail) => notes.push(`${subject}: ${detail}`), mail: async () => undefined,
  });
});
after(() => dbPool.end());

describe("Előfizetés F6 — számlák", () => {
  it("B1: ismételt események és 20 párhuzamos futás → egy számla, a fizetéskori adatokkal; a szülő látja a számát", async () => {
    const owner = await subscribed();
    for (const type of ["invoice.paid", "invoice.paid"]) await event(type, owner.invoice);
    await service.processEvents();
    await store.ensureAccount(owner.id, { ...BUYER, city: "Szeged" });
    await Promise.all(Array.from({ length: 20 }, () => runner.runDue(later(1))));
    assert.deepEqual([(await rows()).length, invoicer.calls, invoicer.balance], [1, 1, 2990]);
    const { draft } = [...invoicer.documents.values()][0]!;
    assert.deepEqual([draft.kind, draft.buyer, draft.email, draft.product, draft.vat, draft.original], ["invoice", BUYER, owner.email, "alap_ho", "27", null]);
    assert.ok(draft.periodStart! < draft.periodEnd!);
    assert.deepEqual((await store.paymentsOf(owner.id)).map((p) => [p.invoiceNumber, p.stornoNumber]), [["WS-1", null]]);
    assert.ok(JSON.stringify(await exportBilling(dbPool, owner.id)).includes("WS-1"));
    assert.deepEqual(notes, []);
  });

  it("B2: elveszett válasz és kiesés után is egy számla; a naplóban nincs név", async () => {
    await subscribed();
    invoicer.mode = "lost";
    await runner.runDue(later(1));
    invoicer.mode = "down";
    await runner.runDue(later(10));
    assert.deepEqual((await rows()).map((r) => [r.status, r.error_code]), [["waiting", "INTERNAL"]]);
    invoicer.mode = "ok";
    await runner.runDue(later(11));
    assert.equal((await rows())[0]!.status, "waiting", "a várakozási idő előtt nem próbál újra");
    await runner.runDue(later(60));
    assert.deepEqual([(await rows())[0]!.number, invoicer.calls, invoicer.documents.size], ["WS-1", 1, 1]);
    assert.ok(!logs.join().includes("Minta") && notes.length === 0);
  });

  it("B3: hibás cím → figyelmet kér, a hozzáférés él, magától nem ismétel; javítás után kiállítva; kiállított nem módosítható", async () => {
    const owner = await subscribed();
    invoicer.mode = "address";
    await runner.runDue(later(1));
    await runner.runDue(later(2000));
    assert.deepEqual([invoicer.calls, notes.length, await tier(owner.id)], [1, 1, "alap"]);
    const [row] = await rows();
    assert.deepEqual([row!.status, row!.error_code], ["attention", "BAD_ADDRESS"]);
    invoicer.mode = "ok";
    assert.equal(await documents.correct(row!.id, "admin-1", { ...BUYER, address: "Javított utca 2." }, new Date()), "ok");
    await runner.runDue(later(1));
    assert.equal([...invoicer.documents.values()][0]!.draft.buyer.address, "Javított utca 2.");
    assert.equal(await documents.correct(row!.id, "admin-1", BUYER, new Date()), "ISSUED");
    assert.equal(await documents.retry("nincs", "admin-1", new Date()), "NOT_FOUND");
  });

  it("Eltérő végösszegű bizonylatot nem fogad el", async () => {
    await subscribed();
    invoicer.mode = "amount";
    await runner.runDue(later(1));
    assert.deepEqual((await rows()).map((r) => [r.status, r.number, r.error_code]), [["attention", null, "AMOUNT_MISMATCH"]]);
  });

  it("B4: teljes visszatérítés → egy sztornó, csak a számla után; ismételt jelzésre sincs második", async () => {
    const owner = await subscribed();
    invoicer.mode = "address";
    await runner.runDue(later(1));
    await refunded(owner.id);
    await event("refund.updated", fake.refunds[0]!.id as string);
    await service.processEvents();
    await runner.runDue(later(2));
    assert.deepEqual((await rows()).map((r) => [r.kind, r.status]).sort(), [["invoice", "attention"], ["storno", "waiting"]]);
    invoicer.mode = "ok";
    await documents.retry((await rows()).find((r) => r.kind === "invoice")!.id, "admin-1", new Date());
    await runner.runDue(later(3));
    await runner.runDue(later(4));
    const storno = [...invoicer.documents.values()].find((d) => d.draft.kind === "storno")!;
    assert.deepEqual([storno.draft.original, storno.grossHuf, invoicer.balance, invoicer.documents.size], [{ number: "WS-1", providerId: "p-1" }, 2990, 0, 2]);
    assert.deepEqual((await store.paymentsOf(owner.id)).map((p) => [p.invoiceNumber, p.stornoNumber]), [["WS-1", "WS-2"]]);
  });

  it("B4: véletlen menetben a számlák − sztornók = fizetések − visszatérítések", async () => {
    const random = mulberry32(11), modes = ["ok", "lost", "down", "ok"] as const;
    let expected = 0, minute = 1;
    for (let i = 0; i < 12; i++) {
      const owner = await subscribed(random() < 0.5 ? "alap_ho" : "alap_ev"), paid = (await store.paymentsOf(owner.id))[0]!.amountHuf;
      expected += paid;
      if (random() < 0.5) { await refunded(owner.id); expected -= paid; }
      invoicer.mode = modes[Math.floor(random() * modes.length)]!;
      await runner.runDue(later(minute += 5));
    }
    invoicer.mode = "ok";
    for (let i = 0; i < 6; i++) await runner.runDue(later(minute += 400));
    assert.ok((await rows()).every((r) => r.status === "issued"));
    assert.equal(invoicer.balance, expected);
  });

  it("B5: számlázó vagy áfabeállítás nélkül vár; egy nap után egyszer értesít; bekötés után pótolja", async () => {
    await subscribed();
    connected = false;
    await runner.runDue(later(60));
    connected = true; vat = null;
    await runner.runDue(later(120));
    assert.deepEqual([invoicer.calls, notes.length], [0, 0]);
    for (const days of [1.01, 1.02, 5]) await runner.runDue(addDays(new Date(), days));
    assert.deepEqual([notes.length, invoicer.calls], [1, 0]);
    assert.match(notes[0]!, /1 bizonylat több mint egy napja.*áfabeállítás hiányzik/);
    vat = "AAM";
    await runner.runDue(addDays(new Date(), 5));
    assert.equal([...invoicer.documents.values()][0]!.draft.vat, "AAM");
  });
});

describe("Előfizetés F6 — vitatott fizetés", () => {
  const dispute = async (invoice: string, status: string, type: "created" | "closed", id = `dp_${invoice}`) => {
    fake.disputes.set(id, { id, status, payment_intent: `pi_${invoice}` });
    await event(`charge.dispute.${type}`, id);
    await service.processEvents();
  };

  it("V1: nyitott vita → nincs hozzáférés, az egyeztetés sem állítja vissza; megnyert vita → visszaáll", async () => {
    const owner = await subscribed(), other = await subscribed();
    await dispute(owner.invoice, "needs_response", "created");
    assert.deepEqual([await tier(owner.id), await stateOf(owner.subscription), await tier(other.id)], ["none", "suspended", "alap"]);
    await event("customer.subscription.updated", owner.subscription);
    await service.processEvents();
    await service.reconcile(addDays(new Date(), 2));
    assert.equal(await stateOf(owner.subscription), "suspended");
    assert.equal((await service.startCheckout(owner, { product: "alap_ho", address: BUYER, idempotencyKey: randomUUID() })).ok, false, "vita közben nincs második előfizetés");
    await dispute(owner.invoice, "won", "closed");
    assert.deepEqual([await tier(owner.id), await stateOf(owner.subscription)], ["alap", "active"]);
    assert.equal(notes.length, 2);
  });

  it("V1: vita alatt meghiúsult megújítás → a vita után a türelmi idő indul", async () => {
    const owner = await subscribed();
    await dispute(owner.invoice, "under_review", "created");
    fake.subscriptions.get(owner.subscription)!.status = "past_due";
    await event("invoice.payment_failed", owner.invoice);
    await service.processEvents();
    assert.equal(await stateOf(owner.subscription), "suspended");
    await dispute(owner.invoice, "won", "closed");
    assert.deepEqual([await stateOf(owner.subscription), await tier(owner.id)], ["past_due", "alap"]);
  });

  it("V1: elvesztett vita → az előfizetés megszűnik; a késve érkező „megnyílt” jelzés nem változtat", async () => {
    const owner = await subscribed();
    await dispute(owner.invoice, "lost", "closed");
    assert.deepEqual([await stateOf(owner.subscription), fake.subscriptions.get(owner.subscription)!.status], ["ended", "canceled"]);
    await dispute(owner.invoice, "lost", "created");
    assert.equal(await stateOf(owner.subscription), "ended");
    assert.match(notes[0]!, /megszűnt.*könyvelőt/);
    assert.ok(!notes.join().includes("Feldolgozatlan"));
  });

  it("V2: érdeklődés, ismeretlen fizetés vagy állapot → csak értesítés", async () => {
    const owner = await subscribed();
    await dispute(owner.invoice, "warning_needs_response", "created");
    await dispute(owner.invoice, "uj_allapot", "created");
    fake.disputes.set("dp_idegen", { id: "dp_idegen", status: "needs_response", payment_intent: "pi_in_idegen" });
    fake.disputes.set("dp_ures", { id: "dp_ures", status: "needs_response", payment_intent: null });
    for (const id of ["dp_idegen", "dp_ures"]) await event("charge.dispute.created", id);
    await service.processEvents();
    assert.deepEqual([await tier(owner.id), await stateOf(owner.subscription), notes.length], ["alap", "active", 4]);
    assert.ok(notes.every((note) => note.includes("nem változott")));
  });
});

describe("Előfizetés F6 — admin végpontok (B7)", () => {
  let base = "", close: () => Promise<void>, isAdmin = false;
  before(async () => {
    const app = express();
    app.use(express.json());
    const admin: RequestHandler = (req, res, next) => { if (!isAdmin) { res.status(403).json({}); return; } (req as unknown as { user: unknown }).user = { id: "admin-1" }; next(); };
    registerDocumentAdmin(app, admin, { store: documents, ready: () => connected && vat !== null, run: () => runner.runDue() });
    const server = app.listen(0, "127.0.0.1");
    await new Promise((ok) => server.once("listening", ok));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/admin/billing-documents`;
    close = () => new Promise((ok) => server.close(() => ok()));
  });
  after(() => close());
  const call = async (method: string, path = "", body?: unknown) => {
    const res = await fetch(`${base}${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { http: res.status, body: await res.json() as { ready: boolean; documents: { id: string; status: string; number: string | null; buyer: { city: string } }[] } };
  };

  it("Csak admin; hibás cím 400; javítás után kiállítva; kész bizonylat 409; ismeretlen 404", async () => {
    await subscribed();
    invoicer.mode = "address";
    await runner.runDue();
    const [row] = await rows(), { country: _country, ...address } = BUYER, buyer = `/${row!.id}/buyer`;
    isAdmin = false;
    assert.deepEqual([(await call("GET")).http, (await call("PUT", buyer, address)).http, (await call("POST", `/${row!.id}/retry`)).http], [403, 403, 403]);
    isAdmin = true;
    const listed = await call("GET");
    assert.deepEqual([listed.body.ready, listed.body.documents[0]!.status], [true, "attention"]);
    assert.equal((await call("PUT", buyer, { ...address, postalCode: "1" })).http, 400);
    assert.equal((await call("POST", `/${row!.id}/retry`)).body.documents[0]!.status, "attention", "a hiba megmaradt");
    invoicer.mode = "ok";
    const fixed = await call("PUT", buyer, { ...address, city: "Pécs" });
    assert.deepEqual([fixed.http, fixed.body.documents[0]!.number, fixed.body.documents[0]!.buyer.city], [200, "WS-1", "Pécs"]);
    assert.deepEqual([(await call("PUT", buyer, address)).http, (await call("POST", "/nincs/retry")).http], [409, 404]);
    assert.deepEqual(await q(`SELECT edited_by FROM billing_documents`), [{ edited_by: "admin-1" }]);
  });
});

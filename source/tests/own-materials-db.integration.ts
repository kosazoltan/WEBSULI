/**
 * Előfizetés F8 (docs/specs/2026-12-27-elofizetes-f8-sajat-tananyag.md) L3, K1, K2, R1–R3: a havi keret, a kérés útja a beküldéstől az átadásig, a
 * lapok és a törlés. Eldobható PostgreSQL, a szerverrel azonos útvonalak; a gyártó helyén a valódi közzétevő fut (modellhívás nélkül).
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { AddressInfo } from "node:net";
import { createHash } from "node:crypto";
import type { Server } from "node:http";
import express from "express";
import sharp from "sharp";
import { eq } from "drizzle-orm";
import { Client, dbPool, injectSession, startApp } from "./support/authz-db-harness";
import { fusionFixture } from "../shared/fixtures/lesson-fusion";
import { addDays, type SubscriptionProduct } from "../shared/billing";
import { addMonths, vipMonths } from "../shared/own-materials";
import { htmlFiles } from "../shared/schema";

const { db } = await import("../server/db");
const { createBillingStore } = await import("../server/billing/store");
const { createFamilyStore, deleteFamilyOf, exportFamily } = await import("../server/player/family-store");
const { createOwnMaterialStore } = await import("../server/own-materials/store");
const { registerOwnMaterialAdmin } = await import("../server/own-materials/admin");
const { learnerTokenFor } = await import("../server/learners");
const { storage } = await import("../server/storage");
const { LESSON_PLACEHOLDER_HTML, createDrizzlePipelineStore } = await import("../server/studio/pipeline-store");

const q = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) => (await dbPool.query(text, params)).rows as T[];
const billing = createBillingStore(dbPool), families = createFamilyStore(dbPool), materials = createOwnMaterialStore(dbPool);
const started: { runId: string; title: string; instructions: string; files: string[]; htmlFileId: string }[] = [], told: string[] = [];
let app: Awaited<ReturnType<typeof startApp>>, deskServer: Server, n = 0;

/** Az admin asztala. */
async function asAdmin(path: string, body?: unknown) {
  const res = await fetch(`http://127.0.0.1:${(deskServer.address() as AddressInfo).port}/api/admin/own-materials${path}`, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const bytes = Buffer.from(await res.arrayBuffer());
  return { status: res.status, headers: res.headers, json: <T = Record<string, unknown>>() => JSON.parse(bytes.toString()) as T };
}

async function call(path: string, cookie: string | null, init: { method?: string; body?: unknown; raw?: { type: string; bytes: Buffer }; token?: string } = {}) {
  const client = new Client(app.base, cookie), method = init.method ?? "GET";
  if (method !== "GET") await client.fetchCsrf();
  const res = await fetch(`${app.base}${path}`, {
    method, signal: AbortSignal.timeout(20_000), body: init.raw ? new Uint8Array(init.raw.bytes) : init.body === undefined ? undefined : JSON.stringify(init.body),
    headers: { origin: app.base, ...(client.cookie ? { cookie: client.cookie } : {}), ...(client.csrf ? { "x-csrf-token": client.csrf } : {}), ...(init.token ? { "x-learner-token": init.token } : {}),
      ...(init.raw ? { "content-type": init.raw.type } : init.body === undefined ? {} : { "content-type": "application/json" }) },
  });
  const bytes = Buffer.from(await res.arrayBuffer());
  return { status: res.status, headers: res.headers, bytes, json: <T = Record<string, unknown>>() => JSON.parse(bytes.toString()) as T };
}

async function family(product: SubscriptionProduct | null = "vip_ho", options: { start?: Date; paid?: boolean } = {}) {
  const ownerId = (await q<{ id: string }>(`INSERT INTO player_accounts (email) VALUES ($1) RETURNING id`, [`f8-${++n}@example.test`]))[0]!.id;
  await families.openFamily(ownerId, { terms: "t", privacy: "t", guardian: "t" });
  const child = await families.addChild(ownerId, { name: `Gyerek ${n}`, grade: 4 });
  assert.ok(child.ok);
  const externalId = `sub_f8_${n}`, start = options.start ?? addDays(new Date(), -1);
  if (product) {
    const accountId = await billing.ensureAccount(ownerId, { name: "Minta", country: "HU", postalCode: "1011", city: "Budapest", address: "Minta utca 1." });
    assert.deepEqual(await billing.saveSubscription({ accountId, provider: "stripe", externalId, product, state: "active", periodStart: start, periodEnd: addMonths(start, product.endsWith("_ev") ? 12 : 1), cancelAtPeriodEnd: false }), { ok: true });
    if (options.paid !== false) assert.ok(await billing.recordPayment({ accountId, provider: "stripe", externalId: `in_f8_${n}`, subscriptionExternalId: externalId, amountHuf: 7_990, paidAt: start }));
  }
  return { ownerId, externalId, token: learnerTokenFor(child.child.id, 1)!, cookie: await injectSession({ player: { id: ownerId, at: Date.now() } }) };
}
type Family = Awaited<ReturnType<typeof family>>;
const credits = async (f: Family, now = new Date()) => (await materials.stateOf(f.ownerId, now))!.credits.length;
const page = await sharp({ create: { width: 3000, height: 1000, channels: 3, background: "#fff" } }).withExif({ IFD0: { Copyright: "TITKOSHELY" } }).jpeg().toBuffer();
const REQUEST = { grade: 4, subject: "Matematika", topic: "Törtek összeadása", note: "A 12. oldal" };

/** Kérés a felület útján, egy lappal, beküldve. */
async function submitted(f: Family) {
  const draft = await call("/api/player/own-materials", f.cookie, { method: "POST", body: REQUEST });
  assert.equal(draft.status, 201);
  const id = String(draft.json().id);
  assert.equal((await call(`/api/player/own-materials/${id}/files`, f.cookie, { method: "POST", raw: { type: "image/jpeg", bytes: page } })).status, 201);
  assert.equal((await call(`/api/player/own-materials/${id}/submit`, f.cookie, { method: "POST", body: {} })).status, 200);
  return id;
}
/** A gyártó utolsó lépése: a valódi közzététel a kijelölt anyagba. */
async function publishInto(htmlFileId: string) {
  const mapId = `f8-map-${++n}`, lesson = fusionFixture();
  await q(`INSERT INTO knowledge_maps (id, title, subject, classroom, source_files, input_hash) VALUES ($1, 'F8', 'matematika', 4, '[]', $1)`, [mapId]);
  const lessonId = (await q<{ id: string }>(`INSERT INTO lessons (map_id, json, version) VALUES ($1, $2, 1) RETURNING id`, [mapId, JSON.stringify(lesson)]))[0]!.id;
  await q(`INSERT INTO games_catalog (id, title) VALUES ('word-ladder-hu-en', 'W') ON CONFLICT DO NOTHING`);
  const result = await (await createDrizzlePipelineStore()).publishLesson({
    lessonId, mapId, title: lesson.title, classroom: 4, coverage: {} as never, targetHtmlFileId: htmlFileId, targetBaseline: createHash("sha256").update(LESSON_PLACEHOLDER_HTML).digest("hex"),
    quizItems: [{ gameId: "word-ladder-hu-en", tier: "easy", topic: "x", prompt: "Kérdés?", options: ["a", "b", "c", "d"], correctIndex: 0, lessonId }] as never,
  });
  return { ...result, mapId };
}

before(async () => {
  Object.assign(process.env, { PLAYER_ACCOUNTS: "on", FAMILY_ACCOUNTS: "on" });
  app = await startApp();
  await call("/api/csrf-token", null);
  await q(`INSERT INTO users (id, email, is_admin) VALUES ('f8-admin', 'admin@example.test', true)`);
  // Az admin műveletei külön példányon: a gyártás indítását csak feljegyzi (a valódi modelleket hívna). A valódi útvonalak őrét az R2 nézi.
  const desk = express();
  desk.use(express.json());
  registerOwnMaterialAdmin(desk, (req, _res, next) => { (req as { user?: unknown }).user = { id: "f8-admin" }; next(); }, {
    pool: dbPool, materials, start: (request, _admin, target, runId) => { started.push({ runId, title: request.title, instructions: request.instructions, files: request.files.map((f) => `${f.name}:${f.kind}:${f.content.slice(0, 22)}`), htmlFileId: target.htmlFileId }); },
    onClosed: (kind, { topic }, reason) => { told.push(`${kind}:${topic}:${reason ?? ""}`); },
  });
  await new Promise<void>((resolve) => { deskServer = desk.listen(0, "127.0.0.1", () => resolve()); });
});
after(async () => { deskServer.close(); await app.close(); await dbPool.end(); });

describe("Előfizetés F8 — a havi keret", () => {
  it("K1: hónapszámítás: rövid hónap, éves csomag, lejárat a következő hónap végén", () => {
    const iso = (d: Date) => d.toISOString().slice(0, 10), start = new Date("2027-01-31T10:00:00Z");
    assert.deepEqual([1, 2, 13].map((m) => iso(addMonths(start, m))), ["2027-02-28", "2027-03-31", "2028-02-29"]);
    const year = { start, end: addMonths(start, 12) }, at = (day: string) => vipMonths(year, new Date(`${day}T12:00:00Z`)).map((m) => `${iso(m.start)}→${iso(m.expiresAt)}`);
    assert.deepEqual(at("2027-01-31"), ["2027-01-31→2027-03-31"]);
    assert.deepEqual(at("2027-03-01"), ["2027-01-31→2027-03-31", "2027-02-28→2027-04-30"]);
    assert.equal(at("2028-01-30").length, 2, "az év végén is legfeljebb két élő hónap");
    assert.equal(vipMonths({ start, end: addMonths(start, 1) }, new Date("2027-03-05T00:00:00Z")).length, 1, "havi csomagnál a lejárt időszak után nincs új hónap");
  });

  it("K1: kifizetett VIP hónaponként egy egység, ismételt és párhuzamos futásnál is; Alapnál és ki nem fizetett hónapra semmi", async () => {
    const vip = await family(), alap = await family("alap_ho"), unpaid = await family("vip_ho", { paid: false }), yearly = await family("vip_ev", { start: addDays(new Date(), -40) });
    await Promise.all(Array.from({ length: 6 }, () => materials.grantVip(new Date())));
    assert.deepEqual([await credits(vip), await credits(alap), await credits(unpaid), await credits(yearly)], [1, 0, 0, 2]);
    // A megújult, kifizetett új időszak új egységet ad.
    const next = addMonths(addDays(new Date(), -1), 1), accountId = (await billing.accountOf(vip.ownerId))!.id;
    await billing.saveSubscription({ accountId, provider: "stripe", externalId: vip.externalId, product: "vip_ho", state: "active", periodStart: next, periodEnd: addMonths(next, 1), cancelAtPeriodEnd: false });
    assert.equal(await materials.grantVip(addDays(next, 1), vip.ownerId), 0, "terhelés előtt még nem jár");
    await billing.recordPayment({ accountId, provider: "stripe", externalId: `in_next_${n}`, subscriptionExternalId: vip.externalId, amountHuf: 7_990, paidAt: next });
    assert.equal(await materials.grantVip(addDays(next, 1), vip.ownerId), 1);
    assert.equal(await credits(vip, addDays(next, 1)), 2);
    assert.equal(await credits(vip, addMonths(next, 1)), 1, "az első hónap egysége lejárt");
  });

  it("K2: párhuzamos beküldésnél egy egységből egy kérés; ismételt beküldés nem fogyaszt; a leghamarabb lejáró fogy", async () => {
    const f = await family();
    await materials.grantVip(new Date(), f.ownerId);
    const drafts = await Promise.all([1, 2, 3].map(() => materials.createDraft(f.ownerId, REQUEST, new Date())));
    assert.ok(drafts.every((d) => d.ok));
    assert.equal((await q(`SELECT r.id FROM own_material_requests r JOIN families f ON f.id = r.family_id WHERE f.owner_account_id = $1`, [f.ownerId])).length, 1, "egy piszkozat marad");
    const id = (await q<{ id: string }>(`SELECT r.id FROM own_material_requests r JOIN families f ON f.id = r.family_id WHERE f.owner_account_id = $1`, [f.ownerId]))[0]!.id;
    assert.deepEqual(await materials.submit(f.ownerId, id, new Date()), { ok: false, code: "NO_FILES" });
    await materials.addFile(f.ownerId, id, { mime: "image/jpeg", bytes: page });
    const results = await Promise.all(Array.from({ length: 5 }, () => materials.submit(f.ownerId, id, new Date())));
    assert.equal(results.filter((r) => r.ok && r.fresh).length, 1);
    assert.ok(results.every((r) => r.ok));
    assert.equal(await credits(f), 0);
    assert.deepEqual(await materials.createDraft(f.ownerId, REQUEST, new Date()), { ok: false, code: "NO_CREDIT" });
    const yearly = await family("vip_ev", { start: addDays(new Date(), -40) });
    await materials.grantVip(new Date(), yearly.ownerId);
    const before = (await materials.stateOf(yearly.ownerId, new Date()))!.credits.map((c) => String(c.expiresAt));
    await submitted(yearly);
    assert.deepEqual((await materials.stateOf(yearly.ownerId, new Date()))!.credits.map((c) => String(c.expiresAt)), before.slice(1));
  });

  it("K2: visszavonás és elutasítás visszaadja (utóbbi legalább 30 napra); lejárt és elállt egység nem használható", async () => {
    const f = await family(), id = await submitted(f);
    assert.equal(await credits(f), 0);
    assert.equal((await call(`/api/player/own-materials/${id}`, f.cookie, { method: "DELETE" })).status, 200);
    assert.equal(await credits(f), 1);
    const second = await submitted(f);
    await q(`UPDATE own_material_credits SET expires_at = now() + interval '1 day' WHERE request_id = $1`, [second]);
    assert.ok(await materials.reject(second, "f8-admin", "Nem olvasható a lap.", new Date()));
    assert.equal(await credits(f, addDays(new Date(), 29)), 1);
    assert.equal(await credits(f, addDays(new Date(), 31)), 0);
    await q(`INSERT INTO billing_withdrawals (subscription_id, name, received_at) SELECT id, 'Minta', now() FROM billing_subscriptions WHERE external_id = $1`, [f.externalId]);
    assert.equal(await credits(f), 0, "elállás után");
    assert.equal(await materials.grantVip(new Date(), f.ownerId), 0);
  });
});

describe("Előfizetés F8 — a kérés útja", () => {
  it("R1: hibás, túl nagy és túl sok lap elutasítva; a tárolt kép kisebb, és nincs benne rejtett adat; más család kérése 404", async () => {
    const f = await family(), stranger = await family();
    for (const bad of [{ ...REQUEST, grade: 13 }, { ...REQUEST, subject: "Kvantumfizika" }, { ...REQUEST, topic: "x" }, { ...REQUEST, extra: 1 }]) assert.equal((await call("/api/player/own-materials", f.cookie, { method: "POST", body: bad })).status, 400);
    assert.equal((await call("/api/player/own-materials", null, { method: "POST", body: REQUEST })).status, 401);
    const id = String((await call("/api/player/own-materials", f.cookie, { method: "POST", body: REQUEST })).json().id);
    const send = (bytes: Buffer, type = "image/jpeg", cookie = f.cookie) => call(`/api/player/own-materials/${id}/files`, cookie, { method: "POST", raw: { type, bytes } });
    assert.equal((await send(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"))).status, 400);
    assert.equal((await send(page.subarray(0, 300))).status, 400, "sérült kép");
    assert.equal((await send(Buffer.from("x"), "text/html")).status, 400);
    assert.deepEqual([(await send(Buffer.alloc(4 * 1024 * 1024 + 1))).status], [413]);
    assert.equal((await send(page, "image/jpeg", stranger.cookie)).status, 404);
    assert.equal((await send(page)).status, 201);
    assert.equal((await send(Buffer.from("%PDF-1.4 lap"), "application/pdf")).status, 201);
    for (let i = 0; i < 3; i++) assert.equal((await send(page)).status, 201);
    assert.equal((await send(page)).status, 409);
    const stored = (await q<{ mime: string; bytes: Buffer }>(`SELECT mime, bytes FROM own_material_files WHERE request_id = $1 ORDER BY position`, [id]));
    assert.deepEqual(stored.map((s) => s.mime), ["image/jpeg", "application/pdf", "image/jpeg", "image/jpeg", "image/jpeg"]);
    const meta = await sharp(stored[0]!.bytes).metadata();
    assert.deepEqual([meta.width, meta.height, meta.exif], [2400, 800, undefined]);
    assert.ok(page.includes("TITKOSHELY") && !stored[0]!.bytes.includes("TITKOSHELY"));
    for (const [path, method] of [[`/api/player/own-materials/${id}/submit`, "POST"], [`/api/player/own-materials/${id}`, "DELETE"]] as const) assert.equal((await call(path, stranger.cookie, { method, body: {} })).status, 404);
  });

  it("R2 + L3: csak admin nézheti és indíthatja; dupla indítás egy gyártás; a közzétett lecke az átadásig és utána sem nyilvános", async () => {
    const f = await family(), id = await submitted(f), url = `/api/admin/own-materials/${id}`;
    type Row = { id: string; status: string; ready: boolean; failed: boolean; materialId: string | null; files: { id: string }[] };
    const mine = async () => (await asAdmin("")).json<Row[]>().find((r) => r.id === id)!;
    const file = (await mine()).files[0]!.id;
    for (const cookie of [null, f.cookie]) {
      assert.ok([401, 403].includes((await call("/api/admin/own-materials", cookie)).status));
      assert.ok([401, 403].includes((await call(`${url}/files/${file}`, cookie)).status));
      for (const action of ["start", "deliver", "reject"]) assert.ok([401, 403].includes((await call(`${url}/${action}`, cookie, { method: "POST", body: {} })).status));
    }
    const image = await asAdmin(`/${id}/files/${file}`);
    assert.deepEqual([image.status, image.headers.get("content-type"), image.headers.get("x-content-type-options"), image.headers.get("cache-control")], [200, "image/jpeg", "nosniff", "private, no-store"]);
    assert.equal((await asAdmin(`/${id}/deliver`, {})).status, 409, "indítás előtt nem adható át");

    started.length = 0;
    const starts = await Promise.all([1, 2, 3].map(() => asAdmin(`/${id}/start`, {})));
    assert.deepEqual(starts.map((s) => s.status).sort(), [202, 409, 409]);
    assert.equal(started.length, 1);
    const run = started[0]!;
    assert.deepEqual([run.title, run.files], ["Törtek összeadása", ["lap-1.jpg:image:data:image/jpeg;base64"]]);
    assert.match(run.instructions, /^4\. osztályos tananyag\. Tantárgy: Matematika\. Téma: Törtek összeadása\.\nA szülő megjegyzése: A 12\. oldal$/);
    assert.equal((await call(`/api/player/own-materials/${id}`, f.cookie, { method: "DELETE" })).status, 404, "indítás után nem vonható vissza");

    // Megállt gyártás: ugyanabba az anyagba indul újra.
    await q(`INSERT INTO one_step_runs (id, phase, error) VALUES ($1, 'error', 'leállt')`, [run.runId]);
    assert.equal((await mine()).failed, true);
    assert.equal((await asAdmin(`/${id}/start`, {})).status, 202);
    assert.equal(started[1]!.htmlFileId, run.htmlFileId);
    assert.equal((await asAdmin(`/${id}/deliver`, {})).status, 409, "kész lecke nélkül nem adható át");

    const before = (await storage.getAllHtmlFiles()).length;
    const published = await publishInto(run.htmlFileId);
    assert.deepEqual([published.htmlFileId, published.created], [run.htmlFileId, false], "nem új anyag: értesítő nem indul");
    assert.equal((await storage.getAllHtmlFiles()).length, before);
    assert.ok((await db.select({ family: htmlFiles.familyId }).from(htmlFiles).where(eq(htmlFiles.id, run.htmlFileId)))[0]!.family);
    assert.deepEqual([(await mine()).ready, (await mine()).failed], [true, false]);
    assert.equal((await asAdmin(`/${id}/start`, {})).status, 409, "kész leckére nem indul új gyártás");
    assert.equal((await call(`/api/html-files/${run.htmlFileId}`, f.cookie)).status, 404);

    told.length = 0;
    assert.equal((await asAdmin(`/${id}/deliver`, {})).status, 200);
    assert.deepEqual(told, ["done:Törtek összeadása:"]);
    assert.equal((await asAdmin(`/${id}/reject`, { reason: "utólag már nem" })).status, 409);
    const state = (await call("/api/player/own-materials", f.cookie)).json<{ requests: { status: string; materialId: string }[] }>();
    assert.deepEqual([state.requests[0]!.status, state.requests[0]!.materialId], ["done", run.htmlFileId]);
    assert.equal((await call(`/api/html-files/${run.htmlFileId}`, f.cookie)).status, 200);
    assert.equal((await call("/api/learner/own-materials", null, { token: f.token })).json<{ lessons: { id: string }[] }>().lessons[0]!.id, run.htmlFileId);
    assert.equal((await storage.getAllHtmlFiles()).length, before);
  });

  it("R2: elutasításhoz indok kell, a szülő látja; R3: a lapok 30 nap, a piszkozat egy nap után törlődik", async () => {
    const f = await family(), id = await submitted(f), files = async () => (await q(`SELECT 1 FROM own_material_files WHERE request_id = $1`, [id])).length;
    assert.equal((await asAdmin(`/${id}/reject`, { reason: " x " })).status, 400);
    assert.equal((await asAdmin(`/${id}/reject`, { reason: "A lap nem olvasható, fotózd le újra!" })).status, 200);
    const state = (await call("/api/player/own-materials", f.cookie)).json<{ credits: unknown[]; requests: { rejectReason: string }[] }>();
    assert.deepEqual([state.credits.length, state.requests[0]!.rejectReason], [1, "A lap nem olvasható, fotózd le újra!"]);
    await call("/api/player/own-materials", f.cookie, { method: "POST", body: REQUEST });
    const drafts = async () => (await q(`SELECT 1 FROM own_material_requests WHERE status = 'draft' AND family_id = (SELECT id FROM families WHERE owner_account_id = $1)`, [f.ownerId])).length;
    await materials.purge(new Date());
    assert.deepEqual([await files(), await drafts()], [1, 1]);
    await materials.purge(addDays(new Date(), 2));
    assert.deepEqual([await files(), await drafts()], [1, 0]);
    await materials.purge(addDays(new Date(), 31));
    assert.equal(await files(), 0);
  });

  it("R3: fióktörléskor a család kérései, lapjai, saját leckéi és tudástérképe is törlődik, más anyag nem; a letöltésben szerepelnek", async () => {
    const f = await family(), id = await submitted(f), rest = async () => (await q<{ id: string }>(`SELECT id FROM html_files WHERE family_id IS DISTINCT FROM (SELECT id FROM families WHERE owner_account_id = $1) ORDER BY id`, [f.ownerId])).map((r) => r.id);
    started.length = 0;
    await asAdmin(`/${id}/start`, {});
    const { mapId } = await publishInto(started[0]!.htmlFileId);
    await q(`INSERT INTO material_views (material_id) VALUES ($1)`, [started[0]!.htmlFileId]);
    await asAdmin(`/${id}/deliver`, {});
    const exported = JSON.stringify(await exportFamily(dbPool, f.ownerId));
    assert.match(exported, /Törtek összeadása/);
    const others = await rest(), client = await dbPool.connect();
    try { await client.query("BEGIN"); await deleteFamilyOf(client, f.ownerId); await client.query("COMMIT"); } finally { client.release(); }
    assert.deepEqual(await rest(), others);
    for (const [sql, value] of [[`SELECT 1 FROM html_files WHERE id = $1`, started[0]!.htmlFileId], [`SELECT 1 FROM own_material_requests WHERE id = $1`, id], [`SELECT 1 FROM own_material_files WHERE request_id = $1`, id],
      [`SELECT 1 FROM knowledge_maps WHERE id = $1`, mapId], [`SELECT 1 FROM game_quiz_items WHERE source_material_id = $1`, started[0]!.htmlFileId]] as const) assert.equal((await q(sql, [value])).length, 0, sql);
  });
});

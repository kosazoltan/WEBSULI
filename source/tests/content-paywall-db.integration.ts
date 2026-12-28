/**
 * Előfizetés F1 (docs/specs/2026-12-26-elofizetes-f1-tartalomzar.md) Z1–Z6, Z9: a fizetős tananyag tartalma csak jogosultnak megy ki.
 * Eldobható PostgreSQL, a szerverrel azonos útvonalak, valódi HTTP. A Z2 az összes nem admin útvonalat bejárja, nem egy kézi listát.
 */
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { Client, dbPool, injectSession, startApp } from "./support/authz-db-harness";
import { isUnderAdminPrefix, routeInventory } from "./support/route-inventory";
import { fusionFixture } from "../shared/fixtures/lesson-fusion";
import { addDays } from "../shared/billing";

const { createBillingStore } = await import("../server/billing/store");
const { createFamilyStore } = await import("../server/player/family-store");
const { learnerTokenFor } = await import("../server/learners");
const { issueTicket } = await import("../server/billing/ticket");
const { storage } = await import("../server/storage");

const q = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) => (await dbPool.query(text, params)).rows as T[];
const billing = createBillingStore(dbPool), families = createFamilyStore(dbPool);
let app: Awaited<ReturnType<typeof startApp>>;

// Minden titkos szövegben ez a jel áll: ha egy válaszban megjelenik, a fizetős tartalom kiszivárgott.
const SECRET = "TITKOSTARTALOM", OPEN = "NYILTTARTALOM";
const KINDS = { paid: SECRET, free: OPEN } as const;
type Level = keyof typeof KINDS;
const lessonWith = (mark: string) => {
  const lesson = fusionFixture();
  for (const question of lesson.experience!.quiz) question.question = `[${mark}] ${question.question}`.slice(0, 300);
  return lesson;
};
const pdf = (mark: string) => `data:application/pdf;base64,${Buffer.from(`%PDF-1.4 ${mark}`).toString("base64")}`;

type Who = { cookie?: string; token?: string };
async function call(path: string, who: Who = {}, init: { method?: string; body?: unknown } = {}) {
  const client = new Client(app.base, who.cookie ?? null);
  const method = init.method ?? "GET";
  if (method !== "GET") await client.fetchCsrf();
  const res = await fetch(`${app.base}${path}`, {
    method, redirect: "manual", signal: AbortSignal.timeout(15_000),
    headers: {
      origin: app.base, ...(client.cookie ? { cookie: client.cookie } : {}), ...(client.csrf ? { "x-csrf-token": client.csrf } : {}), "x-websuli-scoring": "99",
      ...(who.token ? { "x-learner-token": who.token } : {}), ...(init.body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
  const text = await res.text();
  return { status: res.status, text, headers: res.headers, json: () => JSON.parse(text) as Record<string, unknown> };
}

let n = 0;
/** Szülő egy gyerekkel; `state` megadásával előfizetéssel. */
async function family(state?: "active" | "lapsed") {
  const [row] = await q<{ id: string }>(`INSERT INTO player_accounts (email) VALUES ($1) RETURNING id`, [`f1-${++n}@example.test`]);
  const ownerId = row!.id;
  await families.openFamily(ownerId, { terms: "t", privacy: "t", guardian: "t" });
  const added = await families.addChild(ownerId, { name: `Gyerek ${n}`, grade: 4 });
  assert.ok(added.ok);
  if (state) {
    const accountId = await billing.ensureAccount(ownerId, { name: "Minta", country: "HU", postalCode: "1011", city: "Budapest", address: "Minta utca 1." });
    const end = addDays(new Date(), state === "active" ? 20 : -4);
    assert.deepEqual(await billing.saveSubscription({ accountId, provider: "stripe", externalId: `sub_f1_${n}`, product: "alap_ho", state: "active", periodStart: addDays(end, -30), periodEnd: end, cancelAtPeriodEnd: false }), { ok: true });
  }
  return { ownerId, parent: { cookie: await injectSession({ player: { id: ownerId, at: Date.now() } }) } as Who, child: { token: learnerTokenFor(added.child.id, 1)! } as Who };
}

/** A tartalmat adó utak egy anyagfajtára; `ok`: a kapott válasz valóban tartalmazza-e a jelet. */
async function openings(level: Level, who: Who) {
  const mark = KINDS[level];
  const html = await call(`/api/html-files/${level}-html`, who);
  const ticket = html.json().ticket;
  const suffix = typeof ticket === "string" ? `?jegy=${ticket}` : "";
  const pdfTicket = (await call(`/api/html-files/${level}-pdf`, who)).json().ticket;
  return {
    html: html.text.includes(mark),
    frame: (await call(`/dev/${level}-html${suffix}`)).text.includes(mark),
    pdf: (await call(`/api/pdf/${level}-pdf${typeof pdfTicket === "string" ? `?jegy=${pdfTicket}` : ""}`)).text.includes(mark),
    lesson: (await call(`/api/lessons/by-file/${level}-lesson`, who)).text.includes(mark),
    clips: (await call(`/api/lessons/${level}-l/clips`, who)).status === 200,
    proba: (await call(`/api/lessons/${level}-l/proba`, who, { method: "POST", body: { sectionIdx: 0, answers: [], fingerprint: "fp-content-paywall" } })).status !== 402,
    quizzes: (await call(`/api/games/material-quizzes?classroom=4&limit=10`, who)).text.includes(mark),
    lessonQuiz: (await call(`/api/games/material-quizzes?classroom=4&lessonId=${level}-l`, who)).text.includes(mark),
    bank: (await call(`/api/games/quiz-bank/tsunami-english`, who)).text.includes(mark),
    gradeBank: (await call(`/api/games/quiz-bank/tsunami-english?classroom=4`, who)).text.includes(mark),
    oldBank: (await call(`/api/games/quiz-bank/word-ladder-hu-en`, who)).text.includes(mark),
  };
}
const every = (value: boolean) => ({ html: value, frame: value, pdf: value, lesson: value, clips: value, proba: value, quizzes: value, lessonQuiz: value, bank: value, gradeBank: value, oldBank: value });

before(async () => {
  Object.assign(process.env, { PLAYER_ACCOUNTS: "on", FAMILY_ACCOUNTS: "on" });
  app = await startApp();
  await q(`INSERT INTO users (id, email, is_admin) VALUES ('f1-admin', 'admin@example.test', true), ('f1-user', 'user@example.test', false)`);
  await q(`INSERT INTO learners (id, name, grade) VALUES ('f1-learner', 'Admin Tanuló', 4)`);
  await q(`INSERT INTO games_catalog (id, title) VALUES ('tsunami-english', 'T'), ('word-ladder-hu-en', 'W') ON CONFLICT DO NOTHING`);
  for (const [level, mark] of Object.entries(KINDS)) {
    await q(`INSERT INTO knowledge_maps (id, title, subject, classroom, source_files, input_hash) VALUES ($1, 'F1', 'matematika', 4, '[]', $1)`, [`${level}-map`]);
    await q(`INSERT INTO html_files (id, title, content, content_type, classroom, access_level) VALUES
      ($1 || '-html', 'Nyilvános cím', '<html><body>' || $2 || '</body></html>', 'html', 4, $1), ($1 || '-pdf', 'Nyilvános cím', $3, 'pdf', 4, $1), ($1 || '-lesson', 'Nyilvános cím', $2, 'lesson', 4, $1)`, [level, mark, pdf(mark)]);
    await q(`INSERT INTO lessons (id, map_id, html_file_id, json, version, published_at) VALUES ($1 || '-l', $1 || '-map', $1 || '-lesson', $2, 1, now())`, [level, JSON.stringify(lessonWith(mark))]);
    // Régi, leckéhez nem kötött export egy HTML-anyagból (a Szólétra bankja csak ilyenekből áll).
    await q(`INSERT INTO game_quiz_items (game_id, tier, topic, prompt, options, correct_index, source_material_id) VALUES ('word-ladder-hu-en', 'easy', 'english', $2, '["a","b","c","d"]', 0, $1 || '-html')`, [level, `${mark} kérdés?`]);
  }
  await q(`INSERT INTO game_quiz_items (game_id, tier, topic, prompt, options, correct_index) VALUES ('word-ladder-hu-en', 'easy', 'english', 'Általános kérdés?', '["a","b","c","d"]', 0)`);
});
beforeEach(() => { process.env.CONTENT_PAYWALL = "on"; });
after(async () => { delete process.env.CONTENT_PAYWALL; await app.close(); await dbPool.end(); });

describe("Előfizetés F1 — tartalomzár", () => {
  it("Z1: kikapcsolva a fizetős jelölés semmin nem változtat", async () => {
    delete process.env.CONTENT_PAYWALL;
    assert.deepEqual(await openings("paid", {}), every(true));
    const paths = ["/api/html-files/paid-html", "/dev/paid-html", "/api/pdf/paid-pdf", "/api/lessons/by-file/paid-lesson", "/api/games/material-quizzes?classroom=4", "/api/games/quiz-bank/tsunami-english", "/api/html-files"];
    const snapshot = () => Promise.all(paths.map(async (p) => { const r = await call(p); return [r.status, r.text, r.headers.get("cache-control")]; }));
    const asPaid = await snapshot();
    await q(`UPDATE html_files SET access_level = 'free' WHERE id LIKE 'paid-%'`);
    try { assert.deepEqual(await snapshot(), asPaid); } finally { await q(`UPDATE html_files SET access_level = 'paid' WHERE id LIKE 'paid-%'`); }
  });

  it("F18: a koppintós lecke JSON-ja zárva nem megy ki, a keretútról pedig nyitva sem", async () => {
    await q(`INSERT INTO html_files (id, title, content, content_type, classroom, access_level) VALUES ('tap-paid', 'Koppintós', $1, 'kezdo', 2, 'paid')`, [`{"${SECRET}":1}`]);
    try {
      const frame = await call("/dev/tap-paid");
      assert.deepEqual([frame.status, frame.text.includes(SECRET), frame.text.includes("Nyisd meg újra a leckét!")], [200, false, true]);
      const locked = (await call("/api/html-files/tap-paid")).json();
      assert.deepEqual([locked.locked, locked.content, locked.title], [true, "", "Koppintós"]);
      delete process.env.CONTENT_PAYWALL;
      assert.equal((await call("/api/html-files/tap-paid")).text.includes(SECRET), true);
      assert.equal((await call("/dev/tap-paid")).text.includes(SECRET), false);
    } finally { await q(`DELETE FROM html_files WHERE id = 'tap-paid'`); }
  });

  it("Z2: belépés nélkül egyetlen nem admin végpont sem adja ki a fizetős tartalmat; ellenpróba: kikapcsolva a bejárás megtalálja", async () => {
    const fill = (path: string, id: string) => path.replace(/:gameId/g, "tsunami-english").replace(/:[A-Za-z]+\??/g, id);
    const paths = [...new Set(routeInventory(app.app).filter((e) => e.method === "GET" && !isUnderAdminPrefix(e.path) && !e.path.includes("*"))
      .flatMap((e) => ["paid-html", "paid-pdf", "paid-lesson", "paid-l"].map((id) => fill(e.path, id))))]
      .flatMap((p) => (p.includes("material-quizzes") ? [`${p}?classroom=4&limit=10`, `${p}?classroom=4&lessonId=paid-l`] : p.includes("/search") ? [`${p}?q=Nyilv`] : [p]));
    assert.ok(paths.length > 60, `bejárt útvonalak: ${paths.length}`);
    // Bejelentkezett, nem előfizető felhasználóval: a gyakorlás és az ismétlés útja vendégként eleve 401.
    const user: Who = { cookie: await injectSession({ passport: { user: "f1-user" } }) };
    const leaks = async () => {
      const found: string[] = [];
      for (const path of paths) for (const who of [{}, user]) if ((await call(path, who)).text.includes(SECRET)) found.push(path);
      if ((await call("/api/lessons/practice/paid-l/start", user, { method: "POST", body: {} })).text.includes(SECRET)) found.push("practice/start");
      return [...new Set(found)].sort();
    };
    assert.deepEqual(await leaks(), []);
    delete process.env.CONTENT_PAYWALL;
    const open = await leaks();
    for (const known of ["/api/html-files/paid-html", "/dev/paid-html", "/api/pdf/paid-pdf", "/api/lessons/by-file/paid-lesson", "/api/games/quiz-bank/tsunami-english", "/api/games/material-quizzes?classroom=4&limit=10", "practice/start"]) {
      assert.ok(open.includes(known), `a bejárás nem érzékeli: ${known} (${open.join(", ")})`);
    }
  });

  it("Z2 + Z6: a zárt anyag címe nyilvános, a kód egyértelmű, a válasz nem tárolható; az ingyenes anyag mindenkié", async () => {
    const locked = await call("/api/html-files/paid-html");
    assert.equal(locked.status, 200);
    assert.deepEqual([locked.json().title, locked.json().content, locked.json().locked, "ticket" in locked.json()], ["Nyilvános cím", "", true, false]);
    assert.equal(locked.headers.get("cache-control"), "private, no-store");
    const lesson = await call("/api/lessons/by-file/paid-lesson");
    assert.deepEqual([lesson.status, lesson.json().code], [402, "SUBSCRIPTION_REQUIRED"]);
    assert.equal((await call("/api/lessons/by-file/nincs")).status, 404);
    assert.deepEqual(await openings("paid", {}), every(false));
    assert.deepEqual(await openings("free", {}), every(true));
    assert.match((await call("/api/games/quiz-bank/word-ladder-hu-en")).text, /Általános kérdés/);
    assert.equal((await call("/api/pdf/free-pdf")).headers.get("cache-control"), "public, max-age=3600");
  });

  it("Z3: az előfizető szülő és gyereke megnyitja; előfizetés nélküli, lejárt és tiltott családé nem", async () => {
    const paying = await family("active"), none = await family(), lapsed = await family("lapsed");
    for (const who of [paying.parent, paying.child]) assert.deepEqual(await openings("paid", who), every(true));
    for (const who of [none.parent, none.child, lapsed.parent, lapsed.child]) assert.deepEqual(await openings("paid", who), every(false));
    await q(`UPDATE player_accounts SET banned_at = now() WHERE id = $1`, [paying.ownerId]);
    for (const who of [paying.parent, paying.child]) assert.deepEqual(await openings("paid", who), every(false));
  });

  it("Z4: az admin és az admin tanulója megnyitja; a hamis tanulói jel nem", async () => {
    assert.deepEqual(await openings("paid", { cookie: await injectSession({ passport: { user: "f1-admin" } }) }), every(true));
    const token = learnerTokenFor("f1-learner", 1)!;
    assert.deepEqual(await openings("paid", { token }), every(true));
    assert.deepEqual(await openings("paid", { token: learnerTokenFor("f1-learner", 2)! }), every(false), "visszavont jel");
    assert.deepEqual(await openings("paid", { token: `${token.slice(0, -2)}xx` }), every(false));
  });

  it("Z5: lejárt vagy más anyagra szóló jegy: 403; a PDF beágyazása továbbviszi a jegyet", async () => {
    const old = issueTicket("paid-html", new Date(Date.now() - 301_000)), other = issueTicket("paid-pdf");
    for (const query of ["", `?jegy=${old}`, `?jegy=${other}`, "?jegy=a&jegy=b"]) assert.equal((await call(`/dev/paid-html${query}`)).status, 403, query);
    assert.equal((await call(`/api/pdf/paid-pdf?jegy=${issueTicket("paid-html")}`)).status, 403);
    const viewer = await call(`/dev/paid-pdf?jegy=${other}`);
    assert.ok(viewer.text.includes(`/api/pdf/paid-pdf?jegy=${other}`), "a beágyazott PDF címe");
    assert.equal((await call(`/api/pdf/paid-pdf?jegy=${other}`)).headers.get("cache-control"), "private, no-store");
  });

  it("Z6: átjelölés után a kérdésbank azonnal a friss állapotot adja", async () => {
    const has = async () => (await openings("paid", {})).bank;
    assert.equal(await has(), false);
    await q(`UPDATE html_files SET access_level = 'free' WHERE id LIKE 'paid-%'`);
    try { assert.deepEqual(await openings("paid", {}), every(true)); } finally { await q(`UPDATE html_files SET access_level = 'paid' WHERE id LIKE 'paid-%'`); }
    assert.deepEqual(await openings("paid", {}), every(false));
  });

  it("Z9: anyag visszaállítása mentésből: a jelölés nélküli mentés nem old fel, a jelölt visszaállítja", async () => {
    const [file] = (await storage.getAllHtmlFilesWithContent()).filter((f) => f.id === "paid-html");
    const level = async () => (await q<{ access_level: string }>(`SELECT access_level FROM html_files WHERE id = 'paid-html'`))[0]?.access_level;
    const { accessLevel: _level, ...legacy } = file!;
    await storage.restoreMaterials([legacy as typeof file & object]);
    assert.equal(await level(), "paid");
    await q(`DELETE FROM material_views WHERE material_id = 'paid-html'`);
    await q(`DELETE FROM html_files WHERE id = 'paid-html'`);
    await storage.restoreMaterials([file!]);
    assert.equal(await level(), "paid");
  });

  it("J1–J3 (F9a): az admin egy mentéssel jelöli az ingyeneseket; ismeretlen azonosítónál semmi nem változik; az új anyag követi", async () => {
    const admin: Who = { cookie: await injectSession({ passport: { user: "f1-admin" } }) };
    const levels = async () => Object.fromEntries((await q<{ id: string; access_level: string }>(`SELECT id, access_level FROM html_files ORDER BY id`)).map((r) => [r.id, r.access_level]));
    const start = await levels(), put = (freeIds: unknown, who = admin) => call("/api/admin/material-access", who, { method: "PUT", body: { freeIds } });
    for (const who of [{}, { cookie: await injectSession({ passport: { user: "f1-user" } }) }]) assert.ok([401, 403].includes((await put(["free-html"], who)).status));
    assert.deepEqual([(await put([])).status, (await put(["free-html", "nincs-ilyen"])).status], [400, 409]);
    assert.deepEqual(await levels(), start);
    const saved = await put(["paid-lesson", "paid-lesson"]);
    assert.equal(saved.status, 200);
    assert.equal(saved.json().paywall, true);
    assert.deepEqual(Object.entries(await levels()).filter(([, l]) => l === "free").map(([id]) => id), ["paid-lesson"]);
    const make = async () => (await storage.createHtmlFile({ title: "Új", content: "x" } as Parameters<typeof storage.createHtmlFile>[0], "f1-admin", 4)).id;
    const paidNew = await make();
    assert.equal((await levels())[paidNew], "paid");
    assert.equal((await call("/api/admin/material-access", admin, { method: "DELETE" })).status, 200);
    const freeNew = await make();
    assert.deepEqual([...new Set(Object.values(await levels()))], ["free"]);
    await q(`DELETE FROM html_files WHERE id = ANY($1::text[])`, [[paidNew, freeNew]]);
    await q(`UPDATE html_files SET access_level = 'paid' WHERE id LIKE 'paid-%'`);
  });
});

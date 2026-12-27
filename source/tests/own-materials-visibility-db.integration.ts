/**
 * Előfizetés F8 (docs/specs/2026-12-27-elofizetes-f8-sajat-tananyag.md) L1–L4: a családi anyag másnak nem létezik. Eldobható PostgreSQL, a
 * szerverrel azonos útvonalak, valódi HTTP. Az L1 az összes nem admin GET-útvonalat bejárja, nem egy kézi listát.
 */
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { Client, dbPool, injectSession, startApp } from "./support/authz-db-harness";
import { isUnderAdminPrefix, routeInventory } from "./support/route-inventory";
import { fusionFixture } from "../shared/fixtures/lesson-fusion";

const { createFamilyStore } = await import("../server/player/family-store");
const { learnerTokenFor } = await import("../server/learners");
const { issueTicket } = await import("../server/billing/ticket");
const { storage } = await import("../server/storage");

const q = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) => (await dbPool.query(text, params)).rows as T[];
const families = createFamilyStore(dbPool);
let app: Awaited<ReturnType<typeof startApp>>;

// A cím és a tartalom is jelölt: a családi anyagból semmi nem mehet ki.
const SECRET = "CSALADITITOK";
type Who = { cookie?: string; token?: string };
async function call(path: string, who: Who = {}, init: { method?: string; body?: unknown } = {}) {
  const client = new Client(app.base, who.cookie ?? null), method = init.method ?? "GET";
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
async function family() {
  const ownerId = (await q<{ id: string }>(`INSERT INTO player_accounts (email) VALUES ($1) RETURNING id`, [`f8v-${++n}@example.test`]))[0]!.id;
  await families.openFamily(ownerId, { terms: "t", privacy: "t", guardian: "t" });
  const added = await families.addChild(ownerId, { name: `Gyerek ${n}`, grade: 4 });
  assert.ok(added.ok);
  const familyId = (await q<{ id: string }>(`SELECT id FROM families WHERE owner_account_id = $1`, [ownerId]))[0]!.id;
  return { ownerId, familyId, parent: { cookie: await injectSession({ player: { id: ownerId, at: Date.now() } }) } as Who, child: { token: learnerTokenFor(added.child.id, 1)! } as Who };
}
let own: Awaited<ReturnType<typeof family>>, other: Awaited<ReturnType<typeof family>>, admin: Who, user: Who;
const status = (value: "working" | "done") => q(`UPDATE own_material_requests SET status = $1::varchar, closed_at = CASE WHEN $1::varchar = 'done' THEN now() END`, [value]);

/** Minden megnyitási mód: kiadja-e a jelet. */
async function openings(who: Who) {
  const html = await call("/api/html-files/own-html", who), ticket = html.status === 200 ? html.json().ticket : undefined;
  const pdf = await call("/api/html-files/own-pdf", who), pdfTicket = pdf.status === 200 ? pdf.json().ticket : undefined;
  return {
    html: html.text.includes(SECRET),
    frame: (await call(`/dev/own-html${ticket ? `?jegy=${String(ticket)}` : ""}`)).text.includes(SECRET),
    pdf: (await call(`/api/pdf/own-pdf${pdfTicket ? `?jegy=${String(pdfTicket)}` : ""}`)).text.includes(SECRET),
    lesson: (await call("/api/lessons/by-file/own-lesson", who)).text.includes(SECRET),
    clips: (await call("/api/lessons/own-l/clips", who)).status === 200,
    material: (await call("/api/lessons/own-l/material", who)).status === 200,
    proba: (await call("/api/lessons/own-l/proba", who, { method: "POST", body: { sectionIdx: 0, answers: [], fingerprint: "fp-own-material" } })).status !== 404,
    quiz: (await call("/api/games/material-quizzes?classroom=4&lessonId=own-l", who)).text.includes(SECRET),
    qr: (await call("/api/materials/own-lesson/qr", who)).status === 200,
  };
}
const every = (value: boolean) => ({ html: value, frame: value, pdf: value, lesson: value, clips: value, material: value, proba: value, quiz: value, qr: value });

before(async () => {
  Object.assign(process.env, { PLAYER_ACCOUNTS: "on", FAMILY_ACCOUNTS: "on" });
  app = await startApp();
  await call("/api/csrf-token"); // az első kérés hozza létre a munkamenet-táblát
  await q(`INSERT INTO users (id, email, is_admin) VALUES ('f8-admin', 'admin@example.test', true), ('f8-user', 'user@example.test', false)`);
  await q(`INSERT INTO games_catalog (id, title) VALUES ('tsunami-english', 'T'), ('word-ladder-hu-en', 'W') ON CONFLICT DO NOTHING`);
  own = await family(); other = await family();
  admin = { cookie: await injectSession({ passport: { user: "f8-admin" } }) };
  user = { cookie: await injectSession({ passport: { user: "f8-user" } }) };
  const lesson = fusionFixture();
  lesson.title = `${SECRET} lecke`;
  for (const question of lesson.experience!.quiz) question.question = `[${SECRET}] ${question.question}`.slice(0, 300);
  await q(`INSERT INTO knowledge_maps (id, title, subject, classroom, source_files, input_hash) VALUES ('own-map', 'F8', 'matematika', 4, '[]', 'own-map')`);
  const pdf = `data:application/pdf;base64,${Buffer.from(`%PDF-1.4 ${SECRET}`).toString("base64")}`;
  for (const [id, type, content] of [["own-html", "html", `<html><body>${SECRET}</body></html>`], ["own-pdf", "pdf", pdf], ["own-lesson", "lesson", SECRET]]) {
    await q(`INSERT INTO html_files (id, title, description, content, content_type, classroom, access_level, family_id) VALUES ($1, $2, $2, $3, $4, 4, 'free', $5)`, [id, `${SECRET} cím`, content, type, own.familyId]);
    await q(`INSERT INTO own_material_requests (id, family_id, grade, subject, topic, status, submitted_at, html_file_id) VALUES ($1 || '-r', $2, 4, 'Matematika', $3, 'working', now(), $1)`, [id, own.familyId, `${SECRET} téma`]);
  }
  await q(`INSERT INTO lessons (id, map_id, html_file_id, json, version, published_at) VALUES ('own-l', 'own-map', 'own-lesson', $1, 1, now())`, [JSON.stringify(lesson)]);
  await q(`INSERT INTO game_quiz_items (game_id, tier, topic, prompt, options, correct_index, source_material_id) VALUES ('word-ladder-hu-en', 'easy', 'english', $1, '["a","b","c","d"]', 0, 'own-html')`, [`${SECRET} kérdés?`]);
  // Összehasonlítási alap: egy közös lecke, hogy a listák és a bank ne üresek legyenek.
  await q(`INSERT INTO html_files (id, title, content, content_type, classroom) VALUES ('common', 'Közös', 'x', 'lesson', 4)`);
  await q(`INSERT INTO lessons (id, map_id, html_file_id, json, version, published_at) VALUES ('common-l', 'own-map', 'common', $1, 1, now())`, [JSON.stringify(fusionFixture())]);
});
beforeEach(async () => { delete process.env.CONTENT_PAYWALL; await status("done"); });
after(async () => { delete process.env.CONTENT_PAYWALL; await app.close(); await dbPool.end(); });

describe("Előfizetés F8 — a családi anyag láthatósága", () => {
  it("L1: egyetlen nem admin GET-útvonal sem adja ki másnak; ellenpróba: a saját család és a közös jelölés nélküli állapot megkapja", async () => {
    const paths = [...new Set(routeInventory(app.app).filter((e) => e.method === "GET" && !isUnderAdminPrefix(e.path) && !e.path.includes("*"))
      .flatMap((e) => ["own-html", "own-pdf", "own-lesson", "own-l"].map((id) => e.path.replace(/:gameId/g, id === "own-html" ? "word-ladder-hu-en" : "tsunami-english").replace(/:[A-Za-z]+\??/g, id))))]
      .flatMap((p) => (p.includes("material-quizzes") ? [`${p}?classroom=4&limit=10`, `${p}?classroom=4&lessonId=own-l`] : p.includes("/search") ? [`${p}?q=CSALADI`] : p.includes("quiz-bank") ? [p, `${p}?classroom=4`] : [p]));
    assert.ok(paths.length > 60, `bejárt útvonalak: ${paths.length}`);
    const leaks = async (callers: Who[]) => {
      const found: string[] = [];
      for (const path of paths) for (const who of callers) if ((await call(path, who)).text.includes(SECRET)) found.push(path);
      return [...new Set(found)].sort();
    };
    const strangers = [{}, user, other.parent, other.child];
    for (const paywall of [undefined, "on"]) {
      if (paywall) process.env.CONTENT_PAYWALL = paywall; else delete process.env.CONTENT_PAYWALL;
      assert.deepEqual(await leaks(strangers), [], `tartalomzár: ${paywall ?? "ki"}`);
    }
    delete process.env.CONTENT_PAYWALL;
    const mine = await leaks([own.parent, own.child]);
    for (const known of ["/api/html-files/own-html", "/api/lessons/by-file/own-lesson", "/api/games/material-quizzes?classroom=4&lessonId=own-l", "/api/player/own-materials", "/api/learner/own-materials"]) assert.ok(mine.includes(known), `${known} (${mine.join(", ")})`);
    // A közös listák a saját családnak sem mutatják: ott a külön lista szolgál.
    for (const shared of ["/api/html-files", "/api/html-files/search?q=CSALADI", "/api/lessons", "/api/games/quiz-bank/tsunami-english", "/api/games/quiz-bank/word-ladder-hu-en", "/api/games/material-quizzes?classroom=4&limit=10", "/sitemap.xml"]) assert.ok(!mine.includes(shared), shared);
    // Ellenpróba: családi jelölés nélkül a bejárás ezeket is megtalálja.
    await q(`UPDATE html_files SET family_id = NULL WHERE id LIKE 'own-%'`);
    try {
      const open = await leaks([{}]);
      for (const known of ["/api/html-files/search?q=CSALADI", "/api/lessons", "/api/games/quiz-bank/tsunami-english", "/api/games/quiz-bank/word-ladder-hu-en", "/api/games/material-quizzes?classroom=4&limit=10", "/dev/own-html", "/api/pdf/own-pdf"]) assert.ok(open.includes(known), `a bejárás nem érzékeli: ${known} (${open.join(", ")})`);
    } finally { await q(`UPDATE html_files SET family_id = $1 WHERE id LIKE 'own-%'`, [own.familyId]); }
  });

  it("L1: a nem létezővel azonos válasz; az írások is zárva", async () => {
    const missing = await call("/api/html-files/nincs-ilyen"), hidden = await call("/api/html-files/own-html", other.parent);
    assert.deepEqual([hidden.status, hidden.status], [missing.status, 404]);
    for (const path of ["/api/materials/own-html/likes", "/api/materials/own-html/likes/check", "/api/lessons/own-l/results", "/api/lessons/own-l/results/status", "/api/lessons/practice/own-l/start"]) assert.equal((await call(path, user, { method: "POST", body: { fingerprint: "fp-own-material" } })).status, 404, path);
  });

  it("L2: a saját szülő és gyerek megnyitja, bekapcsolt tartalomzárnál és előfizetés nélkül is; idegen nem; az admin igen", async () => {
    for (const paywall of ["", "on"]) {
      process.env.CONTENT_PAYWALL = paywall;
      for (const who of [own.parent, own.child, admin]) assert.deepEqual(await openings(who), every(true), `zár: ${paywall || "ki"}`);
      for (const who of [{}, user, other.parent, other.child]) assert.deepEqual(await openings(who), every(false), `zár: ${paywall || "ki"}`);
    }
    const html = await call("/api/html-files/own-html", own.parent);
    assert.equal(html.headers.get("cache-control"), "private, no-store");
    assert.ok(!("familyId" in html.json()));
    assert.equal((await call(`/dev/own-html?jegy=${issueTicket("own-pdf")}`)).status, 404, "másik anyag jegye");
  });

  it("L2: átadás előtt csak az admin látja; tiltott szülő és gyereke nem", async () => {
    await status("working");
    for (const who of [own.parent, own.child]) assert.deepEqual(await openings(who), every(false));
    assert.deepEqual(await openings(admin), every(true));
    assert.deepEqual((await call("/api/learner/own-materials", own.child)).json(), { lessons: [] });
    await status("done");
    await q(`UPDATE player_accounts SET banned_at = now() WHERE id = $1`, [own.ownerId]);
    try { for (const who of [own.parent, own.child]) assert.deepEqual(await openings(who), every(false)); } finally { await q(`UPDATE player_accounts SET banned_at = NULL WHERE id = $1`, [own.ownerId]); }
  });

  it("az ingyenes jelölés nem érinti a családi anyagot; e-mailben nem küldhető", async () => {
    const list = (await call("/api/admin/material-access", admin)).json() as { materials: { id: string }[] };
    assert.deepEqual(list.materials.map((m) => m.id), ["common"]);
    assert.equal((await call("/api/admin/material-access", admin, { method: "PUT", body: { freeIds: ["own-html"] } })).status, 409);
    assert.equal((await call("/api/admin/material-access", admin, { method: "PUT", body: { freeIds: ["common"] } })).status, 200);
    assert.deepEqual([...new Set((await q<{ a: string }>(`SELECT access_level AS a FROM html_files WHERE family_id IS NOT NULL`)).map((r) => r.a))], ["free"]);
    assert.equal((await call("/api/html-files/own-html/send-email", admin, { method: "POST", body: { email: "x@example.test" } })).status, 409);
  });

  it("L4: visszaállításkor a családi anyag családi marad; megszűnt családé nem áll vissza", async () => {
    const file = (await storage.getAllHtmlFilesWithContent()).find((f) => f.id === "own-html")!;
    const { familyId: _family, ...legacy } = file;
    assert.equal(await storage.restoreMaterials([{ ...legacy, accessLevel: "paid" } as typeof file]), 1);
    assert.deepEqual(await q(`SELECT family_id, access_level FROM html_files WHERE id = 'own-html'`), [{ family_id: own.familyId, access_level: "free" }]);
    assert.equal(await storage.restoreMaterials([{ ...file, id: "own-gone", familyId: "megszunt-csalad" }]), 0);
    assert.equal(await storage.restoreMaterials([{ ...file, id: "own-copy" }]), 1);
    assert.deepEqual(await q(`SELECT id, family_id FROM html_files WHERE id IN ('own-gone', 'own-copy')`), [{ id: "own-copy", family_id: own.familyId }]);
  });
});

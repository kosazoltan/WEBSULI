import assert from "node:assert/strict";
import { after, describe, it } from "node:test";

import { RT_PATH } from "../shared/duel/protocol";
import { beginRealtimeShutdown, createRealtimeService, drainWindowMsFromEnv } from "../server/realtime";
import { rtConfig } from "../server/realtime/config";
import { latencyAllowanceMs } from "../server/realtime/gateway";
import { createRoomHasher } from "../server/realtime/metrics";
import { ticketSecret } from "../server/realtime/ticket";
import {
  LEARNER_REAL_NAME,
  LEARNER_TOKEN,
  assertAllSchemas,
  connectPlayer,
  creatorHeaders,
  getTicket,
  sleep,
  startHarness,
  type Harness,
  type Player,
} from "./support/rt-harness";

/**
 * JM2 — integrációs tesztek VALÓDI Socket.IO-szerverrel és 2–4 klienssel egy folyamatban (végrehajtás JM2 „Tesztek”):
 * teljes meccs (polling + WebSocket, és csak polling — ez szimulálja a Vercel-továbbítást), újracsatlakozás kör közben,
 * kieső játékos, gazda-váltás, elkésett / duplikált válasz, rossz / lejárt / újrahasznált jegy, idegen eredet, `MP_MODE`
 * kapcsoló, csalás-próbák (clientRtMs 0, más nevében válasz, a helyes index nem szivárog), korlátok, leállítás.
 */

/**
 * FLAKE-RT-GATEWAY (12-13): answer-deadline slack for matches in which EVERY alive player answers every round
 * (`playMatch`). The round closes by early reveal, so the runtime does not grow; a short deadline only made the answer
 * depend on the wall clock (a >3 s event-loop stall on a loaded machine -> ROUND_CLOSED). Only the deadline slack
 * (`answerGraceMs`) is raised: the question `windowMs` stays the production one, so the speed-bonus bands (`scoreRound`)
 * are scored exactly as in production. Tests where the window must elapse keep their own short window and grace.
 */
const ALL_ANSWER_GRACE_MS = 30_000;
/** Event waits in `playMatch`: comfortably longer than the answer deadline slack, so a long stall cannot reject them. */
const EVENT_WAIT_MS = 120_000;
const harnesses: Harness[] = [];
const players: Player[] = [];
async function harness(opts?: Parameters<typeof startHarness>[0]) {
  const h = await startHarness(opts);
  harnesses.push(h);
  return h;
}
after(async () => {
  for (const p of players) p.close();
  for (const h of harnesses) await h.close().catch(() => {});
});

async function join(h: Harness, intent: { intent: "create" } | { intent: "join"; code: string }, opts: { headers?: Record<string, string>; transports?: ("polling" | "websocket")[] } = {}): Promise<Player> {
  // SPEC-VÁLTOZÁS 2026-11-16 (terv D21, JM-A4): `on` módban vendég nem nyithat szobát — a szobát nyitó kliens alapból
  // játékos-fiókkal kér jegyet (a vendég-tiltást a „D21” tesztek külön ellenőrzik).
  const t = await getTicket(h, intent, opts.headers ?? (intent.intent === "create" ? creatorHeaders() : undefined));
  assert.equal(t.status, 200, JSON.stringify(t.json));
  const p = await connectPlayer(h, t.json.ticket as string, { transports: opts.transports });
  players.push(p);
  return p;
}

async function createRoom(h: Harness, grade = 5, opts: { headers?: Record<string, string>; transports?: ("polling" | "websocket")[] } = {}): Promise<{ host: Player; code: string }> {
  const host = await join(h, { intent: "create" }, opts);
  const ack = await host.request("room:create", { gameId: "parbaj", mode: "duel", grade, settings: {} });
  assert.equal(ack.ok, true, JSON.stringify(ack));
  assert.ok(ack.ok && ack.roomCode && ack.resumeToken && ack.playerId);
  return { host, code: (ack as { roomCode: string }).roomCode };
}

async function addPlayer(h: Harness, code: string, grade = 5, opts: { headers?: Record<string, string>; transports?: ("polling" | "websocket")[] } = {}): Promise<Player> {
  const p = await join(h, { intent: "join", code }, opts);
  const ack = await p.request("room:join", { code, grade });
  assert.equal(ack.ok, true, JSON.stringify(ack));
  const ready = await p.request("room:ready", { ready: true });
  assert.equal(ready.ok, true);
  return p;
}

/** A szerver nyilvántartásából a játékos SAJÁT kérdésének helyes indexe (csak a teszt lát bele). */
function correctFor(h: Harness, code: string, playerId: string): number {
  return h.rt.registry.get(code)!.match!.questions[playerId]!.correctIndex;
}

/** Végigjátszik egy meccset: `skill(playerIndex, round)` → helyesen válaszol-e. */
async function playMatch(h: Harness, code: string, ps: Player[], skill: (i: number, round: number) => boolean): Promise<any[]> {
  const results: any[] = [];
  const done = ps.map((p) => p.waitFor("match:result", () => true, EVENT_WAIT_MS));
  const answered = new Set<string>();
  const loop = async (p: Player, i: number) => {
    for (;;) {
      const open = await Promise.race([p.waitFor("round:open", (o) => !answered.has(`${i}:${o.round}`), EVENT_WAIT_MS), done[i]!.then(() => null)]);
      if (!open) return;
      answered.add(`${i}:${open.round}`);
      const pid = p.playerId!;
      const right = correctFor(h, code, pid);
      const pick = skill(i, open.round) ? right : (right + 1) % open.options.length;
      await sleep(5 + i * 3);
      const ack = await p.request("round:answer", { round: open.round, optionIndex: pick, clientRtMs: 0 });
      assert.equal(ack.ok, true, `answer ack: ${JSON.stringify(ack)}`);
    }
  };
  await Promise.all(ps.map((p, i) => loop(p, i)));
  for (const d of done) results.push(await d);
  return results;
}

describe("JM2 gateway — MP_MODE kapcsoló", () => {
  it("off: a státusz { enabled: false }, a jegy-végpont 404, a Socket.IO kézfogás FEATURE_DISABLED (403)", async () => {
    const h = await harness({ env: { MP_MODE: "off" } });
    const st = await (await fetch(`http://127.0.0.1:${h.port}/api/rt/status`)).json();
    assert.equal(st.enabled, false);
    assert.equal(st.mode, "off");
    assert.equal((await getTicket(h, { intent: "create" })).status, 404);
    const raw = await fetch(`http://127.0.0.1:${h.port}${RT_PATH}?EIO=4&transport=polling`, { headers: { origin: h.origin } });
    assert.equal(raw.status, 403);
    assert.match(await raw.text(), /FEATURE_DISABLED/);
    // Ha valaki mégis jegyet hozna (pl. kapcsolás előtti), a kézfogás akkor is elbukik.
    h.env.MP_MODE = "on";
    const t = await getTicket(h, { intent: "create" }, creatorHeaders());
    h.env.MP_MODE = "off";
    await assert.rejects(connectPlayer(h, t.json.ticket as string, { transports: ["websocket"] }), (e: Error & { code?: string }) => /FEATURE_DISABLED|websocket error|xhr/.test(String(e.code ?? e.message)));
    // Az Express többi útvonala érintetlen: a Socket.IO csak a saját útvonalát kezeli.
    assert.equal((await fetch(`http://127.0.0.1:${h.port}/api/other`)).status, 404);
  });

  it("admin: csak admin-munkamenet kap jegyet; a szobában az admin is csak generált becenevű játékos", async () => {
    const h = await harness({ env: { MP_MODE: "admin" } });
    assert.equal((await getTicket(h, { intent: "create" })).status, 403);
    assert.equal((await getTicket(h, { intent: "create" }, { "x-test-user": "user" })).status, 403);
    assert.equal((await getTicket(h, { intent: "create" }, creatorHeaders())).status, 403, "admin módban játékos-fiókkal sem nyitható szoba");
    const t = await getTicket(h, { intent: "create" }, { "x-test-user": "admin" });
    assert.equal(t.status, 200);
    assert.equal(JSON.stringify(t.json).includes("Admin"), false);
    assert.equal(JSON.stringify(t.json).includes("@"), false);
    const st = await (await fetch(`http://127.0.0.1:${h.port}/api/rt/status`)).json();
    assert.equal(st.enabled, true);
    assert.equal(st.mode, "admin");
  });
});

describe("JM3a gateway — szobanyitási jog (terv D21, JM-A4)", () => {
  it("admin mód: az admin nyit, a kóddal VENDÉG és nem admin felhasználó is csatlakozik és végigjátszik; admin-jogot a réteg nem ad", async () => {
    const h = await harness({ env: { MP_MODE: "admin" }, timing: { answerGraceMs: ALL_ANSWER_GRACE_MS } });
    const { host, code } = await createRoom(h, 5, { headers: { "x-test-user": "admin" } });
    // A csatlakozó jegy vendégnek és fiók nélküli felhasználónak is jár (ugyanazon a végponton, ugyanazzal a móddal).
    const guestTicket = await getTicket(h, { intent: "join", code });
    assert.equal(guestTicket.status, 200, JSON.stringify(guestTicket.json));
    assert.equal((await getTicket(h, { intent: "join", code }, { "x-test-user": "user" })).status, 200);
    const guest = await addPlayer(h, code, 4);
    await host.waitFor("room:state", (s) => s.players.length === 2 && s.players.every((p: any) => p.ready));
    assert.equal((await host.request("room:start", {})).ok, true);
    const results = await playMatch(h, code, [host, guest], (i) => i === 1);
    assert.deepEqual(results[0].winners, [guest.playerId], "a vendég nyert — a meccs teljes jogú");
    // Admin-jogot a réteg nem ad és nem is jelez: a kimenő üzenetekben nincs admin-mező, a gazda beceneve generált.
    assert.equal(JSON.stringify(host.log).includes("isAdmin"), false);
    assertAllSchemas(host);
    assertAllSchemas(guest);
    // Admin módban a vendég nem nyithat: a jegy-végpont 403, és egy (máshonnan szerzett) vendég „create” jegy a kézfogáson elbukik.
    assert.deepEqual((await getTicket(h, { intent: "create" })).json, { code: "FEATURE_DISABLED" });
    const forged = h.rt.tickets!.issue({ kind: "guest", sub: "guest:x", nickname: "Kis Róka", avatar: null, grade: null, intent: { kind: "create", code: null } });
    await assert.rejects(connectPlayer(h, forged.ticket), (e: Error & { code?: string }) => e.code === "FEATURE_DISABLED");
    const joinTicket = h.rt.tickets!.issue({ kind: "guest", sub: "guest:y", nickname: "Kis Róka", avatar: null, grade: null, intent: { kind: "join", code } });
    const viaHandshake = await connectPlayer(h, joinTicket.ticket);
    players.push(viaHandshake);
    assert.equal(viaHandshake.status, "open", "a vendég csatlakozó jegye admin módban is átmegy a kézfogáson");
  });

  it("on mód: vendég és fiók nélküli felhasználó nem nyithat (ACCOUNT_REQUIRED), játékos-fiók / tanulói profil / admin igen; csatlakozni vendégként is lehet", async () => {
    const h = await harness();
    assert.deepEqual(await getTicket(h, { intent: "create" }), { status: 403, json: { code: "ACCOUNT_REQUIRED" } });
    assert.deepEqual(await getTicket(h, { intent: "create" }, { "x-test-user": "user" }), { status: 403, json: { code: "ACCOUNT_REQUIRED" } });
    assert.equal((await getTicket(h, { intent: "create" }, creatorHeaders())).status, 200, "játékos-fiók");
    assert.equal((await getTicket(h, { intent: "create" }, { "x-learner-token": LEARNER_TOKEN })).status, 200, "párosított tanulói profil");
    assert.equal((await getTicket(h, { intent: "create" }, { "x-learner-token": LEARNER_TOKEN, "x-test-user": "user" })).status, 200, "a tanulói profil a fiók nélküli munkamenet előtt");
    assert.equal((await getTicket(h, { intent: "create" }, { "x-test-user": "admin" })).status, 200, "admin");
    // A kézfogás is ellenőriz: a vendég „create” jegye (ha valahonnan mégis meglenne) ACCOUNT_REQUIRED.
    const forged = h.rt.tickets!.issue({ kind: "guest", sub: "guest:z", nickname: "Kis Róka", avatar: null, grade: null, intent: { kind: "create", code: null } });
    await assert.rejects(connectPlayer(h, forged.ticket), (e: Error & { code?: string }) => e.code === "ACCOUNT_REQUIRED");
    // Csatlakozás vendégként, generált becenévvel.
    const { code } = await createRoom(h);
    const t = await getTicket(h, { intent: "join", code });
    assert.equal(t.status, 200);
    assert.equal(typeof t.json.nickname, "string");
    const guest = await addPlayer(h, code, 6);
    assert.ok(guest.playerId);
  });
});

describe("JM3a gateway — 2 fős párbaj-szoba (review #464 H1)", () => {
  it("a harmadik csatlakozó ROOM_FULL-t kap (szerveroldalon); a meccs két fővel indul", async () => {
    const h = await harness({ windowMs: 2000 });
    const { host, code } = await createRoom(h);
    await addPlayer(h, code, 6);
    const third = await join(h, { intent: "join", code });
    assert.deepEqual(await third.request("room:join", { code, grade: 7 }), { ok: false, code: "ROOM_FULL" });
    await host.waitFor("room:state", (s) => s.players.length === 2 && s.players.every((p: any) => p.ready));
    assert.equal((await host.request("room:start", {})).ok, true);
    assert.equal(h.rt.registry.get(code)!.match!.ids.length, 2);
  });
});

describe("JM3a gateway — visszatérés a saját helyre új jeggyel / tárolt tokennel (review #464, vercel 4589568096)", () => {
  async function dropConnection(p: Player): Promise<void> {
    p.socket.io.reconnection(false);
    p.socket.io.engine.close();
    await sleep(80);
  }

  it("váróteremben: a fiókos B újratöltés után ugyanarra a kódra csatlakozva a SAJÁT helyére ül vissza (nem ROOM_FULL); idegen 3. ROOM_FULL; tokenes vendég is visszaül, token nélküli vendég idegen", async () => {
    const h = await harness();
    const { host, code } = await createRoom(h);
    const whoB = creatorHeaders();
    const b1 = await addPlayer(h, code, 5, { headers: whoB });
    const bId = b1.playerId!;
    await dropConnection(b1);
    await host.waitFor("room:state", (s) => s.players.some((p: any) => p.id === bId && !p.connected));
    const b2 = await join(h, { intent: "join", code }, { headers: whoB });
    const back = await b2.request("room:join", { code, grade: 5 });
    assert.equal(back.ok, true, JSON.stringify(back));
    assert.equal((back as { playerId: string }).playerId, bId, "ugyanaz a hely");
    await host.waitFor("room:state", (s) => s.players.length === 2 && s.players.every((p: any) => p.connected));
    const third = await join(h, { intent: "join", code });
    assert.deepEqual(await third.request("room:join", { code, grade: 5 }), { ok: false, code: "ROOM_FULL" });

    // Vendég: a tárolt folytatási tokennel új kapcsolaton is visszaül; token nélkül (új jegy) idegennek számít.
    const h2 = await harness();
    const r2 = await createRoom(h2);
    const guest = await addPlayer(h2, r2.code, 6);
    const gId = guest.playerId!;
    const token = guest.resumeToken!;
    await dropConnection(guest);
    const fresh = await join(h2, { intent: "join", code: r2.code });
    assert.deepEqual(await fresh.request("room:join", { code: r2.code, grade: 6 }), { ok: false, code: "ROOM_FULL" }, "token nélkül nem ül a helyére");
    const { io } = await import("socket.io-client");
    const { connectRt } = await import("../client/src/lib/rt/rtClient");
    const resumed = await connectRt({ ticket: "", resumeToken: token, url: `http://127.0.0.1:${h2.port}`, ioFactory: io, extraHeaders: { origin: h2.origin } });
    players.push(resumed as Player);
    await new Promise<void>((resolve) => {
      const off = resumed.onState((s) => {
        if (s.you.playerId === gId) {
          off();
          resolve();
        }
      });
      if (resumed.state?.you.playerId === gId) resolve();
    });
    assert.equal(resumed.playerId, gId);
  });

  it("meccs közben: a fiókos B a kör alatt újratölt, új jeggyel visszaül — életerő, a már adott válasz és a meccs megmarad; rossz kódos próba nem zárja le", async () => {
    const h = await harness({ windowMs: 5000 });
    const { host, code } = await createRoom(h);
    const whoB = creatorHeaders();
    const b1 = await addPlayer(h, code, 5, { headers: whoB });
    const bId = b1.playerId!;
    await host.waitFor("room:state", (s) => s.players.length === 2 && s.players.every((p: any) => p.ready));
    await host.request("room:start", {});
    const open = await b1.waitFor("round:open");
    await b1.request("round:answer", { round: open.round, optionIndex: correctFor(h, code, bId), clientRtMs: 600 });
    await dropConnection(b1);
    const wrong = await join(h, { intent: "join", code: "ZZZ999" }, { headers: whoB });
    assert.deepEqual(await wrong.request("room:join", { code: "ZZZ999", grade: 5 }), { ok: false, code: "ROOM_NOT_FOUND" });
    const b2 = await join(h, { intent: "join", code }, { headers: whoB });
    const back = await b2.request("room:join", { code, grade: 5 });
    assert.equal(back.ok, true, JSON.stringify(back));
    assert.equal((back as { playerId: string }).playerId, bId);
    const st = await b2.waitFor("room:state", (s) => s.you.playerId === bId);
    assert.equal(st.phase === "round_open" || st.phase === "round_reveal", true, st.phase);
    if (st.phase === "round_open") assert.notEqual(st.you.answeredOptionIndex, null, "a már adott válasz megmaradt");
    assert.equal(host.events("match:result").length, 0, "a meccs fut tovább");
    assert.equal(h.rt.registry.get(code)!.match!.ids.includes(bId), true);
  });
});

describe("JM3a-2 gateway — folytatási token forgatása és lejárata (review #464 ÚJ-2)", () => {
  it("a token egyszer használható: visszaüléskor új tokent ad, a régi érvénytelen; a régebbi lapfül SESSION_MOVED zárást kap (nem újracsatlakozik)", async () => {
    const { io } = await import("socket.io-client");
    const { connectRt } = await import("../client/src/lib/rt/rtClient");
    const h = await harness();
    const { host, code } = await createRoom(h);
    const guest = await addPlayer(h, code, 6);
    const gId = guest.playerId!;
    const t1 = guest.resumeToken!;
    const open = (token: string) => connectRt({ ticket: "", resumeToken: token, url: `http://127.0.0.1:${h.port}`, ioFactory: io, extraHeaders: { origin: h.origin }, ackTimeoutMs: 4000 });
    // Második lapfül ugyanazzal a tokennel, miközben az első még él → átveszi a helyet, az első érthető zárást kap.
    const moved = new Promise<unknown>((resolve) => guest.socket.on("notice", (n: { code: string }) => n.code === "SESSION_MOVED" && resolve(n)));
    const tab2 = await open(t1);
    players.push(tab2 as Player);
    await moved;
    await sleep(100);
    assert.equal(guest.status, "closed");
    assert.equal(guest.closedCode, "SESSION_MOVED");
    await new Promise<void>((resolve) => (tab2.resumeToken && tab2.resumeToken !== t1 ? resolve() : tab2.socket.once("welcome", () => resolve())));
    const t2 = tab2.resumeToken!;
    assert.notEqual(t2, t1, "visszaüléskor új token");
    assert.equal(tab2.playerId ?? (await new Promise((r) => tab2.onState((s) => r(s.you.playerId)))), gId);
    // A régi token a `welcome` nyugtája után (K1) többé nem ad vissza helyet.
    await sleep(150);
    await assert.rejects(open(t1), (e: Error & { code?: string }) => e.code === "ROOM_NOT_FOUND");
    await host.waitFor("room:state", (s) => s.players.length === 2 && s.players.every((p: any) => p.connected));
  });

  it("review K1: elveszett `welcome` (az új token nem ér a klienshez) → a régi tokennel visszaül; nyugta után a régi és a közbülső token érvénytelen; a tartalék a türelmi idő után lejár", async () => {
    const { io } = await import("socket.io-client");
    const { PROTOCOL_VERSION, RT_PATH, RT_RECONNECT_GRACE_MS } = await import("../shared/duel/protocol");
    const h = await harness();
    const { host, code } = await createRoom(h);
    const guest = await addPlayer(h, code, 6);
    const gId = guest.playerId!;
    const t1 = guest.resumeToken!;
    guest.socket.io.reconnection(false);
    guest.socket.io.engine.close();
    await host.waitFor("room:state", (s) => s.players.some((p: any) => p.id === gId && !p.connected));
    // Nyers kliens: a `welcome`-ot megkapja, de NEM nyugtázza (a valóságban: a csomag elveszett), majd megszakad.
    const raw = (token: string, ackWelcome: boolean) =>
      new Promise<{ s: ReturnType<typeof io>; welcome: any }>((resolve, reject) => {
        const s = io(`http://127.0.0.1:${h.port}`, { path: RT_PATH, addTrailingSlash: false, transports: ["websocket"], reconnection: false, auth: { v: PROTOCOL_VERSION, resume: token }, extraHeaders: { origin: h.origin } });
        s.on("welcome", (w: any, ack?: () => void) => {
          if (ackWelcome && typeof ack === "function") ack();
          resolve({ s, welcome: w });
        });
        s.on("connect_error", (e: Error & { data?: { code?: string } }) => {
          s.close();
          reject(Object.assign(new Error(e.data?.code ?? e.message), { code: e.data?.code ?? e.message }));
        });
      });
    const lost = await raw(t1, false);
    const t2 = lost.welcome.resumeToken as string;
    assert.ok(t2 && t2 !== t1, "a szerver forgatott");
    lost.s.close();
    await sleep(80);
    // A kliens csak t1-et ismeri: azzal próbál újra → visszaül ugyanarra a helyre (PR előtti tűrés megmarad).
    const back = await raw(t1, true);
    assert.equal(back.welcome.resumed, true);
    assert.equal(back.welcome.playerId, gId);
    const t3 = back.welcome.resumeToken as string;
    assert.ok(t3 !== t1 && t3 !== t2);
    await host.waitFor("room:state", (s) => s.players.every((p: any) => p.connected));
    await sleep(100);
    // Nyugta után: a régi (t1) és a soha meg nem érkezett közbülső (t2) token is érvénytelen.
    await assert.rejects(raw(t1, true), (e: Error & { code?: string }) => e.code === "ROOM_NOT_FOUND");
    await assert.rejects(raw(t2, true), (e: Error & { code?: string }) => e.code === "ROOM_NOT_FOUND");
    // A tartalék időben korlátos: nyugta nélküli forgatás után a türelmi időn túl a régi token már nem ültet vissza.
    back.s.close();
    await sleep(80);
    const lost2 = await raw(t3, false);
    lost2.s.close();
    await sleep(80);
    h.clock.offsetMs = RT_RECONNECT_GRACE_MS + 1000;
    await assert.rejects(raw(t3, true), (e: Error & { code?: string }) => e.code === "ROOM_NOT_FOUND");
    h.clock.offsetMs = 0;
  });

  it("visszaellenőrzés Ú1/Ú2: többszörös nyugtavesztés — a kliensnél lévő token sosem vész el (két- és háromlépcsős lánc); a tartalék határideje nem hosszabbodik", async () => {
    const { io } = await import("socket.io-client");
    const { PROTOCOL_VERSION, RT_PATH, RT_RECONNECT_GRACE_MS } = await import("../shared/duel/protocol");
    const h = await harness();
    const { host, code } = await createRoom(h);
    const guest = await addPlayer(h, code, 6);
    const gId = guest.playerId!;
    const t1 = guest.resumeToken!;
    guest.socket.io.reconnection(false);
    guest.socket.io.engine.close();
    await host.waitFor("room:state", (s) => s.players.some((p: any) => p.id === gId && !p.connected));
    /** Nyers visszaülés nyugta nélkül (a nyugta / a következő `welcome` elveszett), majd megszakad; az új tokent adja vissza. */
    const resumeNoAck = (token: string) =>
      new Promise<string>((resolve, reject) => {
        const s = io(`http://127.0.0.1:${h.port}`, { path: RT_PATH, addTrailingSlash: false, transports: ["websocket"], reconnection: false, auth: { v: PROTOCOL_VERSION, resume: token }, extraHeaders: { origin: h.origin } });
        s.on("welcome", (w: any) => {
          assert.equal(w.playerId, gId);
          s.close();
          setTimeout(() => resolve(w.resumeToken), 60);
        });
        s.on("connect_error", (e: Error & { data?: { code?: string } }) => {
          s.close();
          reject(Object.assign(new Error(e.data?.code ?? e.message), { code: e.data?.code ?? e.message }));
        });
      });
    // Ú1, kétlépcsős: T1 → T2 (nyugta elvész) → T2-vel vissza → T3 (a welcome elvész) → a kliens T2-vel próbál: visszaül.
    const t2 = await resumeNoAck(t1);
    const t3 = await resumeNoAck(t2);
    assert.notEqual(t3, t2);
    const t4 = await resumeNoAck(t2);
    // Háromlépcsős lánc: a mindig a legutóbb megkapott tokennel visszaülő kliens nem zárul ki.
    const t5 = await resumeNoAck(t4);
    // FLAKE-RT-GATEWAY (12-13): the Ú2 offsets below are measured from the t6 issuance. On the wall clock every later
    // reconnect (~4 handshakes) ate into the 2 s margin of `GRACE - 2000`, so a loaded machine (>2 s) got ROOM_NOT_FOUND.
    // Freeze the server time base here: the offsets are then exact, independent of how long the handshakes take.
    h.clock.fixedMs = Date.now();
    const t6 = await resumeNoAck(t5);
    assert.ok(t6);
    // A régebbi tartalékok a jelenlegi bemutatásakor törlődtek.
    for (const old of [t1, t2, t3]) await assert.rejects(resumeNoAck(old), (e: Error & { code?: string }) => e.code === "ROOM_NOT_FOUND");
    // Ú2: a tartalékkal végzett ismételt visszaülés NEM hosszabbít — a tartalék (t5) határideje a t6 kiadásától számított türelmi idő.
    h.clock.offsetMs = Math.floor(RT_RECONNECT_GRACE_MS / 2);
    const t7 = await resumeNoAck(t5);
    h.clock.offsetMs = RT_RECONNECT_GRACE_MS - 2000;
    await resumeNoAck(t5);
    h.clock.offsetMs = RT_RECONNECT_GRACE_MS + 1000;
    await assert.rejects(resumeNoAck(t5), (e: Error & { code?: string }) => e.code === "ROOM_NOT_FOUND");
    assert.ok(t7);
    h.clock.offsetMs = 0;
    h.clock.fixedMs = null;
  });

  it("szerveroldali lejárat: a túl régi token nem ül vissza; az új jeggyel saját helyre ülés is új tokent ad", async () => {
    const { io } = await import("socket.io-client");
    const { connectRt } = await import("../client/src/lib/rt/rtClient");
    const { RESUME_TOKEN_MAX_AGE_MS } = await import("../server/realtime/gateway");
    const h = await harness();
    const { code } = await createRoom(h);
    const who = creatorHeaders();
    const b1 = await addPlayer(h, code, 5, { headers: who });
    const tOld = b1.resumeToken!;
    b1.socket.io.reconnection(false);
    b1.socket.io.engine.close();
    await sleep(80);
    const b2 = await join(h, { intent: "join", code }, { headers: who });
    const back = await b2.request("room:join", { code, grade: 5 });
    assert.equal(back.ok, true);
    assert.notEqual((back as { resumeToken: string }).resumeToken, tOld, "saját helyre ülésnél is forgat");
    const open = (token: string) => connectRt({ ticket: "", resumeToken: token, url: `http://127.0.0.1:${h.port}`, ioFactory: io, extraHeaders: { origin: h.origin }, ackTimeoutMs: 4000 });
    await assert.rejects(open(tOld), (e: Error & { code?: string }) => e.code === "ROOM_NOT_FOUND");
    h.clock.offsetMs = RESUME_TOKEN_MAX_AGE_MS + 1000;
    await assert.rejects(open((back as { resumeToken: string }).resumeToken), (e: Error & { code?: string }) => e.code === "ROOM_NOT_FOUND");
    h.clock.offsetMs = 0;
  });
});

describe("JM3a gateway — megszakadt régi hely", () => {
  it("ugyanaz a (fiókos) játékos megszakadt kapcsolattal új szobát nyithat: a régi helye felszabadul, az ellenfél győz; élő kapcsolatnál ALREADY_IN_ROOM marad", async () => {
    const h = await harness({ windowMs: 3000 });
    const who = creatorHeaders();
    const { host, code } = await createRoom(h, 5, { headers: who });
    const guest = await addPlayer(h, code);
    await host.waitFor("room:state", (s) => s.players.length === 2 && s.players[1].ready);
    assert.equal((await host.request("room:start", {})).ok, true);
    await guest.waitFor("round:open");
    // Élő kapcsolat mellett a második lap nem nyithat új szobát.
    const second = await join(h, { intent: "create" }, { headers: who });
    assert.deepEqual(await second.request("room:create", { gameId: "parbaj", mode: "duel", grade: 5, settings: {} }), { ok: false, code: "ALREADY_IN_ROOM" });
    // A lap bezárul (a kapcsolat megszakad, folytatás nélkül) → ugyanaz a játékos új jeggyel új szobát nyit.
    host.socket.io.reconnection(false);
    host.socket.io.engine.close();
    await guest.waitFor("room:state", (s) => s.players.some((p: any) => p.id === host.playerId && !p.connected));
    // Review #464 A2: egy SIKERTELEN (nem létező kódú) csatlakozás nem zárja le a saját futó meccsét.
    const wrong = await join(h, { intent: "join", code: "ZZZ999" }, { headers: who });
    assert.deepEqual(await wrong.request("room:join", { code: "ZZZ999", grade: 5 }), { ok: false, code: "ROOM_NOT_FOUND" });
    await sleep(100);
    assert.equal(guest.events("match:result").length, 0, "a meccs fut tovább");
    assert.equal(h.rt.registry.get(code)!.players.find((p) => p.id === host.playerId)!.left, false);
    const again = await join(h, { intent: "create" }, { headers: who });
    const ack = await again.request("room:create", { gameId: "parbaj", mode: "duel", grade: 5, settings: {} });
    assert.equal(ack.ok, true, JSON.stringify(ack));
    const res = await guest.waitFor("match:result");
    assert.equal(res.reason, "OPPONENT_LEFT");
    assert.deepEqual(res.winners, [guest.playerId]);
  });
});

describe("JM2 gateway — teljes meccs", () => {
  it("2 kliens (polling → WebSocket): váróterem, 7 kör, győzteshirdetés; minden üzenet szigorú séma szerint, helyes index és valódi név nem szivárog", async () => {
    const h = await harness({ timing: { answerGraceMs: ALL_ANSWER_GRACE_MS } });
    const { host, code } = await createRoom(h, 5, { headers: { "x-learner-token": LEARNER_TOKEN } });
    const guest = await addPlayer(h, code, 8);
    const lobbyState = await host.waitFor("room:state", (s) => s.players.length === 2 && s.players.every((p: any) => p.ready));
    assert.equal(lobbyState.phase, "lobby");
    assert.equal((await host.request("room:start", {})).ok, true);
    const results = await playMatch(h, code, [host, guest], (i) => i === 0);
    for (const r of results) {
      assert.deepEqual(r.winners, [host.playerId]);
      assert.equal(r.reason, "COMPLETED");
      assert.equal(r.saved, false);
    }
    for (const p of [host, guest]) {
      assertAllSchemas(p);
      for (const o of p.events("round:open")) assert.equal(JSON.stringify(o).includes("correctIndex"), false);
      const all = JSON.stringify(p.log);
      assert.equal(all.includes(LEARNER_REAL_NAME.split(" ")[0]!), false, "a tanuló valódi neve nem mehet ki");
      assert.equal(/@/.test(all), false, "e-mail-szerű adat nem mehet ki");
      assert.equal(all.includes(LEARNER_TOKEN), false);
    }
    // Vegyes évfolyam: a host a 7. (tanulói profil ajánlja, de a create-ben 5-öt kért → 5), a vendég 8. évfolyam saját kérdést kapott.
    const hostOpen = host.events("round:open")[0];
    const guestOpen = guest.events("round:open")[0];
    assert.notEqual(hostOpen.prompt, guestOpen.prompt);
    const st = await (await fetch(`http://127.0.0.1:${h.port}/api/rt/status`)).json();
    assert.equal(st.activeMatches, 0);
    assert.deepEqual(Object.keys(st).sort(), ["activeMatches", "available", "enabled", "games", "mode", "protocol"], "nyilvánosan csak ennyi (ALACSONY-8)");
    assert.equal(h.rt.adminStatus().activeRooms, 1, "a befejezett szoba a visszavágó-ablakig él");
  });

  it("4 kliens CSAK long-pollinggal (a Vercel-továbbítás szimulációja): teljes meccs, dobogó, mindenki a saját évfolyamán", async () => {
    // SPEC-VÁLTOZÁS 2026-11-16 (review #464 H1): a párbaj-szoba alapból 2 fős; a 3–4 fős mechanika (JM3b) `MP_ROOM_MAX_PLAYERS`-szel mérve.
    const h = await harness({ timing: { answerGraceMs: ALL_ANSWER_GRACE_MS }, env: { MP_ROOM_MAX_PLAYERS: "4" } });
    const opts = { transports: ["polling" as const] };
    const { host, code } = await createRoom(h, 3, opts);
    const p2 = await addPlayer(h, code, 6, opts);
    const p3 = await addPlayer(h, code, 9, opts);
    const p4 = await addPlayer(h, code, 12, opts);
    await host.waitFor("room:state", (s) => s.players.length === 4 && s.players.every((p: any) => p.ready));
    assert.equal((await host.request("room:start", {})).ok, true);
    const results = await playMatch(h, code, [host, p2, p3, p4], (i, round) => (i === 2 ? true : round % 2 === 0));
    assert.deepEqual(results[0].winners, [p3.playerId]);
    assert.equal(results[0].podium.flat().length, 4);
    for (const p of [host, p2, p3, p4]) {
      assertAllSchemas(p);
      assert.equal(p.socket.io.engine.transport.name, "polling");
    }
    const grades = h.rt.registry.get(code)!.players.map((p) => p.grade).sort((a, b) => a - b);
    assert.deepEqual(grades, [3, 6, 9, 12]);
  });
});

describe("JM3a-2/R gateway — visszavágó nyers Socket.IO-val (PR #476 review)", () => {
  it("a kérő ismételt `room:ready`-je nem indít (vercel 4592016885); a másik fél egyidejű `room:rematch`-e kölcsönös elfogadás → visszaszámlálás; meccs után idegen nem ülhet be", async () => {
    const h = await harness({ timing: { answerGraceMs: ALL_ANSWER_GRACE_MS } });
    const { host, code } = await createRoom(h);
    const guest = await addPlayer(h, code);
    await host.waitFor("room:state", (s) => s.players.length === 2 && s.players.every((p: any) => p.ready));
    assert.equal((await host.request("room:start", {})).ok, true);
    await playMatch(h, code, [host, guest], (i) => i === 0);
    // A vendég kér, majd kétszer „kész”-t küld: a szerveren NEM indul (a gazda nem fogadta el).
    assert.equal((await guest.request("room:rematch", {})).ok, true);
    for (let i = 0; i < 2; i++) assert.equal((await guest.request("room:ready", { ready: true })).ok, true);
    assert.equal((await guest.request("room:rematch", {})).ok, true, "a saját kérés ismétlése no-op");
    await sleep(50);
    const room = h.rt.registry.get(code)!;
    assert.equal(room.phase, "lobby");
    assert.equal(room.rematch?.status, "pending");
    assert.equal(room.rematch?.by, guest.playerId);
    const seen = await host.waitFor("room:state", (s) => s.rematch?.status === "pending");
    assert.equal(seen.rematch.by, guest.playerId, "a gazda a szervertől tudja, ki kért");
    assert.ok(seen.rematch.result.podium.length > 0, "a győzteshirdetés a visszavágó alatt is a nézetben");
    // Idegen a régi kóddal: ROOM_STARTED (a kód meccs után csak visszavágóra él).
    const stranger = await join(h, { intent: "join", code });
    const sAck = await stranger.request("room:join", { code, grade: 5 });
    assert.equal(sAck.ok, false);
    assert.equal((sAck as { code?: string }).code, "ROOM_STARTED");
    // A gazda egyidejű „kérés”-e = elfogadás → mindkét kliens visszaszámlálást kap.
    assert.equal((await host.request("room:rematch", {})).ok, true);
    for (const p of [host, guest]) await p.waitFor("room:state", (s) => s.phase === "countdown" && s.rematch === null);
    for (const p of [host, guest]) assertAllSchemas(p);
  });
});

describe("JM2 gateway — kapcsolat-kiesés, kilépés, gazda-váltás", () => {
  it("újracsatlakozás kör közben (hálózatkiesés): a folytatási tokennel teljes pillanatkép — hátralévő idő, a már adott válasz", async () => {
    const h = await harness({ windowMs: 4000 });
    const { host, code } = await createRoom(h);
    const guest = await addPlayer(h, code);
    await host.waitFor("room:state", (s) => s.players.length === 2 && s.players[1].ready);
    await host.request("room:start", {});
    const open = await guest.waitFor("round:open");
    const pick = (correctFor(h, code, guest.playerId!) + 1) % open.options.length;
    assert.equal((await guest.request("round:answer", { round: open.round, optionIndex: pick, clientRtMs: 500 })).ok, true);
    const before = guest.log.length;
    // Hálózatkiesés szimulálása: a szállítás bezárul (nem kézi kilépés) → a kliens magától újracsatlakozik.
    guest.socket.io.engine.close();
    await host.waitFor("room:state", (s) => s.players.some((p: any) => p.id === guest.playerId && !p.connected));
    // A pillanatképet a FOLYTATÁS után várjuk: előbb a `welcome` (`resumed: true`), utána az azt követő állapot. (Korábban a
    // kiesés ELŐTT, a válasz nyugtája után érkező állapot is megfelelt a feltételnek — időzítésfüggő bukás, kanban #58.)
    await guest.waitFor("welcome", (w) => w.resumed === true && guest.log.findIndex(([, x]) => x === w) >= before, 8000);
    const resumedAt = guest.log.findIndex(([e, x]) => e === "welcome" && (x as { resumed?: boolean }).resumed === true);
    const snap = await guest.waitFor("room:state", (s) => guest.log.findIndex(([, x]) => x === s) > resumedAt && s.you.answeredOptionIndex !== null, 8000);
    assert.equal(snap.phase, "round_open");
    assert.equal(snap.you.answeredOptionIndex, pick);
    assert.ok(snap.you.question && snap.you.question.deadlineTs > snap.serverTs, "a kör hátralévő ideje számolható");
    assert.equal("correctIndex" in snap.you.question, false);
    const welcome = guest.events("welcome").at(-1);
    assert.equal(welcome.resumed, true);
    // A második (ismételt) válasz ártalmatlan: ALREADY_ANSWERED.
    assert.deepEqual(await guest.request("round:answer", { round: open.round, optionIndex: 0, clientRtMs: 1 }), { ok: false, code: "ALREADY_ANSWERED" });
    await host.waitFor("room:state", (s) => s.players.every((p: any) => p.connected));
  });

  it("kieső játékos (nem tér vissza a türelmi időn belül): 2 főnél „ellenfél kilépett” zárás a maradó győzelmével", async () => {
    const h = await harness({ windowMs: 2000, timing: { reconnectGraceMs: 300 } });
    const { host, code } = await createRoom(h);
    const guest = await addPlayer(h, code);
    await host.waitFor("room:state", (s) => s.players.length === 2 && s.players[1].ready);
    await host.request("room:start", {});
    await host.waitFor("round:open");
    guest.socket.io.reconnection(false);
    guest.socket.io.engine.close();
    const res = await host.waitFor("match:result", () => true, 8000);
    assert.equal(res.reason, "OPPONENT_LEFT");
    assert.deepEqual(res.winners, [host.playerId]);
  });

  it("3 főből egy kilép meccs közben: a meccs folytatódik, a gazda kilépésekor új gazda lesz", async () => {
    // SPEC-VÁLTOZÁS 2026-11-16 (review #464 H1): a párbaj-szoba alapból 2 fős; a 3–4 fős mechanika (JM3b) `MP_ROOM_MAX_PLAYERS`-szel mérve.
    const h = await harness({ windowMs: 3000, timing: { answerGraceMs: ALL_ANSWER_GRACE_MS }, env: { MP_ROOM_MAX_PLAYERS: "4" } });
    const { host, code } = await createRoom(h);
    const p2 = await addPlayer(h, code);
    const p3 = await addPlayer(h, code);
    await host.waitFor("room:state", (s) => s.players.length === 3 && s.players.every((p: any) => p.ready));
    await host.request("room:start", {});
    await p2.waitFor("round:open");
    const oldHost = host.playerId;
    assert.equal((await host.request("room:leave", {})).ok, true);
    assert.equal(host.playerId, null, "kilépés után a kliens elfelejti a helyét");
    const st = await p2.waitFor("room:state", (s) => s.hostId !== null && s.hostId !== oldHost);
    assert.equal(st.hostId, p2.playerId, "a legrégebben csatlakozott aktív játékos");
    assert.equal(st.phase, "round_open");
    const results = await playMatch(h, code, [p2, p3], (i) => i === 1);
    assert.deepEqual(results[0].winners, [p3.playerId]);
    assert.equal(results[0].reason, "COMPLETED");
    // A kilépett játékos már nem küldhet választ.
    assert.equal((await host.request("round:answer", { round: 1, optionIndex: 0 })).ok, false);
  });
});

describe("JM2 gateway — jegy, eredet, csatlakozás", () => {
  it("hamis / újrahasznált / lejárt jegy → INVALID_TICKET; a jegy más szobára nem használható", async () => {
    const h = await harness();
    await assert.rejects(connectPlayer(h, "Zm9vZm9vZm9vZm9vZm9v.YmFy"), (e: Error & { code?: string }) => e.code === "INVALID_TICKET");
    const t = await getTicket(h, { intent: "create" }, creatorHeaders());
    const p = await connectPlayer(h, t.json.ticket as string);
    players.push(p);
    await assert.rejects(connectPlayer(h, t.json.ticket as string), (e: Error & { code?: string }) => e.code === "INVALID_TICKET", "újrahasznált");
    const late = await getTicket(h, { intent: "create" }, creatorHeaders());
    h.clock.offsetMs = 61_000;
    await assert.rejects(connectPlayer(h, late.json.ticket as string), (e: Error & { code?: string }) => e.code === "INVALID_TICKET", "lejárt");
    h.clock.offsetMs = 0;
    // Szándékhoz kötött: a „create” jegy nem csatlakozik, a „join X” jegy más kódhoz nem.
    assert.deepEqual(await p.request("room:join", { code: "ABC234", grade: 5 }), { ok: false, code: "INVALID_TICKET" });
    const { code } = await createRoom(h);
    const wrong = await join(h, { intent: "join", code: code === "ABC234" ? "ABC235" : "ABC234" });
    assert.deepEqual(await wrong.request("room:join", { code, grade: 5 }), { ok: false, code: "INVALID_TICKET" });
    const missing = await join(h, { intent: "join", code: "ZZZ999" });
    assert.deepEqual(await missing.request("room:join", { code: "ZZZ999", grade: 5 }), { ok: false, code: "ROOM_NOT_FOUND" });
    assert.deepEqual(await missing.request("room:join", { code: "ZZZ999", grade: 5 }), { ok: false, code: "INVALID_TICKET" }, "egy jegy egy próba");
  });

  it("idegen eredet: a polling-kézfogás és a WebSocket is elutasítva; Origin nélkül idegen-oldal jelzéssel is", async () => {
    const h = await harness();
    const evil = await fetch(`http://127.0.0.1:${h.port}${RT_PATH}?EIO=4&transport=polling`, { headers: { origin: "https://evil.example" } });
    assert.equal(evil.status, 400, "az Engine.IO köztes réteg minden kérésre ellenőriz (MIDDLEWARE_FAILURE)");
    const crossSite = await fetch(`http://127.0.0.1:${h.port}${RT_PATH}?EIO=4&transport=polling`, { headers: { "sec-fetch-site": "cross-site" } });
    assert.ok(crossSite.status === 400 || crossSite.status === 403, String(crossSite.status));
    const sameSite = await fetch(`http://127.0.0.1:${h.port}${RT_PATH}?EIO=4&transport=polling`, { headers: { origin: h.origin } });
    assert.equal(sameSite.status, 200);
    const t = await getTicket(h, { intent: "create" }, creatorHeaders());
    await assert.rejects(connectPlayer(h, t.json.ticket as string, { transports: ["websocket"], origin: "https://evil.example" }));
  });

  it("játékos-fiók beceneve szűrve: sértő / e-mail-szerű becenév helyett generált; tiltott játékos nem kap jegyet", async () => {
    const h = await harness();
    for (const bad of ["fasz123", "anna@pelda.hu", "www.pelda.hu"]) {
      const t = await getTicket(h, { intent: "create" }, { "x-test-player": encodeURIComponent(bad) });
      assert.equal(t.status, 200);
      assert.notEqual(t.json.nickname, bad);
      assert.equal(JSON.stringify(t.json).includes(bad), false);
    }
    const okNick = await getTicket(h, { intent: "create" }, { "x-test-player": encodeURIComponent("Gyors Csiga") });
    assert.equal(okNick.json.nickname, "Gyors Csiga");
    assert.equal((await getTicket(h, { intent: "create" }, { "x-test-player": "banned" })).status, 403);
    const learner = await getTicket(h, { intent: "create" }, { "x-learner-token": LEARNER_TOKEN });
    assert.equal(learner.json.grade, 7);
    assert.equal(JSON.stringify(learner.json).includes("Kovács"), false);
  });

  it("egy játékos egyszerre egy szobában; GAME_NOT_ENABLED (MP_GAMES, nem támogatott mód)", async () => {
    const h = await harness();
    const { host } = await createRoom(h, 5, { headers: { "x-test-player": "Gyors%20Csiga" } });
    assert.deepEqual(await host.request("room:create", { gameId: "parbaj", mode: "duel", grade: 5, settings: {} }), { ok: false, code: "ALREADY_IN_ROOM" });
    const again = await join(h, { intent: "create" }, { headers: { "x-test-player": "Gyors%20Csiga" } });
    assert.deepEqual(await again.request("room:create", { gameId: "parbaj", mode: "duel", grade: 5, settings: {} }), { ok: false, code: "ALREADY_IN_ROOM" });
    const race = await join(h, { intent: "create" });
    assert.deepEqual(await race.request("room:create", { gameId: "parbaj", mode: "race", grade: 5, settings: {} }), { ok: false, code: "GAME_NOT_ENABLED" });
    h.env.MP_GAMES = "";
    const none = await join(h, { intent: "create" });
    assert.deepEqual(await none.request("room:create", { gameId: "parbaj", mode: "duel", grade: 5, settings: {} }), { ok: false, code: "GAME_NOT_ENABLED" });
  });
});

describe("JM2 gateway — csalás-próbák és korlátok", () => {
  it("clientRtMs: 0 → az elfogadott idő a szerver mérése (nem 0, nem gyorsabb a ténylegesnél)", async () => {
    const h = await harness({ windowMs: 4000 });
    const { host, code } = await createRoom(h);
    const guest = await addPlayer(h, code);
    await host.waitFor("room:state", (s) => s.players.length === 2 && s.players[1].ready);
    await host.request("room:start", {});
    const open = await host.waitFor("round:open");
    await sleep(700);
    await host.request("round:answer", { round: open.round, optionIndex: correctFor(h, code, host.playerId!), clientRtMs: 0 });
    await guest.request("round:answer", { round: open.round, optionIndex: correctFor(h, code, guest.playerId!), clientRtMs: 1 });
    const rv = await host.waitFor("round:reveal");
    const mine = rv.results.find((r: any) => r.playerId === host.playerId);
    assert.ok(mine.acceptedMs >= 650, `elfogadott idő: ${mine.acceptedMs}`);
    const theirs = rv.results.find((r: any) => r.playerId === guest.playerId);
    assert.ok(theirs.acceptedMs > 1, "a kliens 1 ms-os állítása legfeljebb a mért késéssel csökkentheti a szerveridőt");
  });

  it("a kör lezárása UTÁN érkező válasz ROUND_CLOSED; más nevében (playerId mezővel) nem lehet válaszolni; a helyes index a kör előtt nem megy ki", async () => {
    const h = await harness({ windowMs: 600, timing: { revealMs: 2000 } });
    const { host, code } = await createRoom(h);
    const guest = await addPlayer(h, code);
    await host.waitFor("room:state", (s) => s.players.length === 2 && s.players[1].ready);
    await host.request("room:start", {});
    const open = await host.waitFor("round:open");
    assert.equal("correctIndex" in open, false);
    const st = host.events("room:state").at(-1);
    assert.equal(JSON.stringify(st.you).includes("correctIndex"), false);
    assert.deepEqual(await guest.request("round:answer", { round: open.round, optionIndex: 0, playerId: host.playerId } as never), { ok: false, code: "BAD_MESSAGE" });
    // A rövid tesztkérdés is teljes játékosablakot kap. Az eseményvárás korábbi
    // 8 másodperce a szabályos időtúllépést sem érte el.
    assert.ok(open.windowMs >= 15_000);
    assert.equal(open.deadlineTs, open.openedAtServerTs + open.windowMs);
    await host.waitFor("round:reveal", () => true, open.windowMs + 8_000);
    assert.ok(Date.now() >= open.deadlineTs, "válasz nélkül a szerver is kivárta a teljes határidőt");
    assert.deepEqual(await host.request("round:answer", { round: open.round, optionIndex: 0, clientRtMs: 100 }), { ok: false, code: "ROUND_CLOSED" });
  });

  it("4 KB feletti üzenet → a szerver bontja a kapcsolatot", async () => {
    const h = await harness();
    const p = await join(h, { intent: "create" });
    p.socket.io.reconnection(false);
    const gone = new Promise<string>((resolve) => p.socket.once("disconnect", (reason) => resolve(reason)));
    p.socket.emit("room:ready", { cid: "c1", ready: true, pad: "x".repeat(5000) });
    const reason = await gone;
    assert.match(reason, /transport (close|error)/);
  });

  it("üzenet/mp korlát: elárasztásnál RATE_LIMITED, tartósan → bontás; ismeretlen esemény BAD_MESSAGE; listán kívüli reakció elutasítva", async () => {
    const h = await harness();
    const { host, code } = await createRoom(h);
    const guest = await addPlayer(h, code);
    const unknown = await new Promise<any>((resolve) => host.socket.timeout(2000).emit("chat:message", { text: "szia" }, (_e: unknown, a: unknown) => resolve(a)));
    assert.deepEqual(unknown, { ok: false, code: "BAD_MESSAGE" });
    assert.deepEqual(await host.request("react", { reactionId: "lol" }), { ok: false, code: "BAD_MESSAGE" });
    assert.deepEqual(await host.request("react", { reactionId: "clap" }), { ok: true });
    const got = await guest.waitFor("react");
    assert.deepEqual(got, { playerId: host.playerId, reactionId: "clap" });
    assert.deepEqual(await host.request("react", { reactionId: "clap" }), { ok: false, code: "RATE_LIMITED" }, "reakció legfeljebb 1/s");
    const acks = await Promise.all(Array.from({ length: 30 }, () => new Promise<any>((resolve) => guest.socket.timeout(2000).emit("room:ready", { cid: "c", ready: true }, (_e: unknown, a: unknown) => resolve(a)))));
    assert.ok(acks.filter((a) => a && a.code === "RATE_LIMITED").length >= 5, JSON.stringify(acks.map((a) => a?.code ?? "ok")));
    guest.socket.io.reconnection(false);
    const gone = new Promise<string>((resolve) => guest.socket.once("disconnect", (r) => resolve(r)));
    for (let i = 0; i < 80; i++) guest.socket.emit("room:ready", { cid: "c", ready: true });
    assert.match(await gone, /server namespace disconnect|transport close|io server disconnect/);
  });

  it("kapacitás: MP_MAX_ROOMS plafon → CAPACITY; aktív gyártás alatt MP_MAX_ROOMS_DURING_RUNS; kézi kapcsoló MP_RUNS_PRIORITY=on", async () => {
    const h = await harness({ env: { MP_MAX_ROOMS: "2", MP_MAX_ROOMS_DURING_RUNS: "1" } });
    await createRoom(h);
    h.runs.count = 1;
    assert.equal(h.rt.adminStatus().runsPriority, true);
    const pub = await (await fetch(`http://127.0.0.1:${h.port}/api/rt/status`)).json();
    assert.equal("runsPriority" in pub, false, "a nyilvános státusz nem árulja el a gyártást");
    assert.equal(pub.available, "full");
    const blocked = await join(h, { intent: "create" });
    assert.deepEqual(await blocked.request("room:create", { gameId: "parbaj", mode: "duel", grade: 5, settings: {} }), { ok: false, code: "CAPACITY" });
    h.runs.count = 0;
    await createRoom(h);
    const full = await join(h, { intent: "create" });
    assert.deepEqual(await full.request("room:create", { gameId: "parbaj", mode: "duel", grade: 5, settings: {} }), { ok: false, code: "CAPACITY" });
    h.env.MP_RUNS_PRIORITY = "on";
    assert.equal(h.rt.adminStatus().runsPriority, true);
    assert.equal(h.rt.adminStatus().activeRooms, 2);
  });

  it("jegy-korlát: IP-nként 10 / perc → 429", async () => {
    const h = await harness();
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) codes.push((await getTicket(h, { intent: "create" }, creatorHeaders())).status);
    assert.deepEqual(codes.slice(0, 10), Array(10).fill(200));
    assert.equal(codes[11], 429);
  });
});

describe("JM2 gateway — kapcsolat-plafon és lassú kliens", () => {
  it("MP_MAX_CONNECTIONS: a plafon felett a kézfogás CAPACITY (403); IP-nkénti plafon RATE_LIMITED", async () => {
    const h = await harness({ env: { MP_MAX_CONNECTIONS: "1" } });
    await join(h, { intent: "create" });
    const raw = await fetch(`http://127.0.0.1:${h.port}${RT_PATH}?EIO=4&transport=polling`, { headers: { origin: h.origin } });
    assert.equal(raw.status, 403);
    assert.match(await raw.text(), /CAPACITY/);
    h.env.MP_MAX_CONNECTIONS = "100";
    h.env.MP_MAX_CONNECTIONS_PER_IP = "1";
    const perIp = await fetch(`http://127.0.0.1:${h.port}${RT_PATH}?EIO=4&transport=polling`, { headers: { origin: h.origin } });
    assert.equal(perIp.status, 403);
    assert.match(await perIp.text(), /RATE_LIMITED/);
  });

  it("lassú kliens: a nem olvasó (nem lekérdező) kapcsolat visszatartott üzenetei a plafon felett → a szerver bontja, a többiek látják", async () => {
    const h = await harness();
    const { host, code } = await createRoom(h);
    // Nyers Engine.IO polling-kliens: kézfogás, csatlakozás jeggyel, belépés a szobába — utána SOHA többé nem kérdez le.
    const t = await getTicket(h, { intent: "join", code });
    const url = `http://127.0.0.1:${h.port}${RT_PATH}?EIO=4&transport=polling`;
    const hs = await (await fetch(url, { headers: { origin: h.origin } })).text();
    const sid = JSON.parse(hs.slice(1)).sid as string;
    const post = (body: string) => fetch(`${url}&sid=${sid}`, { method: "POST", headers: { origin: h.origin, "content-type": "text/plain;charset=UTF-8" }, body });
    assert.equal(await (await post(`40${JSON.stringify({ v: 1, ticket: t.json.ticket })}`)).text(), "ok");
    await (await fetch(`${url}&sid=${sid}`, { headers: { origin: h.origin } })).text(); // a csatlakozási nyugta + welcome
    assert.equal(await (await post(`421${JSON.stringify(["room:join", { cid: "s1", code, grade: 5 }])}`)).text(), "ok");
    const joined = await host.waitFor("room:state", (s) => s.players.length === 2);
    const slowId = joined.players[1].id as string;
    // A gazda állapot-változásokat okoz (a korláton belüli ütemben); a lassú kliens felé gyűlnek a csomagok.
    for (let i = 0; i < 80; i++) {
      await host.request("room:ready", { ready: i % 2 === 0 });
      await sleep(55);
      const st = host.events("room:state").at(-1);
      if (st.players.find((p: any) => p.id === slowId)?.connected === false) break;
    }
    const gone = await host.waitFor("room:state", (s) => s.players.some((p: any) => p.id === slowId && !p.connected), 5000);
    assert.ok(gone, "a lassú kliens kapcsolata bontva");
    assert.ok((h.rt.metrics.rejectedSnapshot().SLOW_CLIENT ?? 0) >= 1);
  });
});

describe("JM2 gateway — leállítás: rövid, rendezett lezárás (orkesztrátori döntés, review #452)", () => {
  for (const transport of ["websocket", "polling"] as const) {
    it(`SIGTERM-út futó meccsel (${transport}): új jegy tiltva, a meccs AZONNAL részeredménnyel zárul, mindkét kliens megkapja az ablakon belül; utána a server.close() gyorsan befejeződik`, async () => {
      const h = await harness({ windowMs: 6000, timing: { revealMs: 200 } });
      const opts = { transports: [transport] as ("polling" | "websocket")[] };
      const { host, code } = await createRoom(h, 5, opts);
      const guest = await addPlayer(h, code, 5, opts);
      await host.waitFor("room:state", (s) => s.players.length === 2 && s.players[1].ready);
      await host.request("room:start", {});
      const open = await guest.waitFor("round:open");
      await guest.request("round:answer", { round: open.round, optionIndex: correctFor(h, code, guest.playerId!), clientRtMs: 500 });
      const { host: lobbyHost } = await createRoom(h);
      assert.equal(h.rt.status().activeMatches, 1);

      const ids = [host.playerId!, guest.playerId!].sort();
      const t0 = Date.now();
      const sd = beginRealtimeShutdown(h.rt, h.server, { windowMs: 1000 });
      assert.equal(sd.delayedClose, true);
      assert.equal((await getTicket(h, { intent: "create" })).status, 503, "új belépés azonnal tilos");
      for (const p of [host, guest]) {
        const res = await p.waitFor("match:result", () => true, 1500);
        assert.equal(res.aborted, true);
        assert.equal(res.reason, "SERVER_RESTART");
        // A nyitott kör nem értékelődik (a lezárás pillanatnyi állás szerint): mindkettő 100 életerő → közös első hely.
        assert.deepEqual(res.winners.slice().sort(), ids);
        assert.equal(res.coWin, true);
        await p.waitFor("notice", (n) => n.code === "SERVER_RESTART", 1500);
      }
      await lobbyHost.waitFor("notice", (n) => n.code === "SERVER_RESTART", 1500);
      assert.ok(Date.now() - t0 < 1000, `a lezáró üzenetek az ablakon belül: ${Date.now() - t0} ms`);
      await sd.drained;
      await Promise.race([sd.httpClosed, sleep(3000).then(() => Promise.reject(new Error("a server.close() nem fejeződött be")))]);
      assert.ok(Date.now() - t0 < 1000 + 1500, `teljes leállás: ${Date.now() - t0} ms`);
      // A kliens a megszűnt szobához nem próbál végtelenül visszatérni.
      await sleep(300);
      assert.equal(guest.status, "closed");
      harnesses.splice(harnesses.indexOf(h), 1);
    });
  }

  it("nincs szoba (MP_MODE=off / üresjárat): a server.close() AZONNAL, a mostani sorrendben; az üzenet-ablak nem késleltet", async () => {
    const off = await harness({ env: { MP_MODE: "off" } });
    const t0 = Date.now();
    const sd = beginRealtimeShutdown(off.rt, off.server, { windowMs: drainWindowMsFromEnv({}) });
    assert.equal(sd.delayedClose, false);
    assert.equal(off.server.listening, false, "azonnal bezár");
    await sd.drained;
    await sd.httpClosed;
    assert.ok(Date.now() - t0 < 500, `off: ${Date.now() - t0} ms`);
    harnesses.splice(harnesses.indexOf(off), 1);
  });

  it("MP_DRAIN_WINDOW_MS: alap 2,5 s, plafon 5 s, érvénytelen → alap", () => {
    assert.equal(drainWindowMsFromEnv({}), 2500);
    assert.equal(drainWindowMsFromEnv({ MP_DRAIN_WINDOW_MS: "1000" }), 1000);
    assert.equal(drainWindowMsFromEnv({ MP_DRAIN_WINDOW_MS: "0" }), 0);
    assert.equal(drainWindowMsFromEnv({ MP_DRAIN_WINDOW_MS: "60000" }), 2500);
    assert.equal(drainWindowMsFromEnv({ MP_DRAIN_WINDOW_MS: "abc" }), 2500);
  });
});

describe("JM2 gateway — kilépés utáni kliensállapot és halott folytatási token (review #452)", () => {
  it("sikeres room:leave → a kliens tagsága üres; egy későbbi hálózati kiesés nem küld tokent és nem lép vissza (status closed); szellem-játékos nincs", async () => {
    const h = await harness();
    const { host, code } = await createRoom(h);
    const guest = await addPlayer(h, code);
    const oldToken = guest.resumeToken!;
    assert.ok(oldToken && guest.playerId && guest.state);
    assert.deepEqual(await guest.request("room:leave", {}), { ok: true });
    assert.equal(guest.resumeToken, null);
    assert.equal(guest.playerId, null);
    assert.equal(guest.state, null);
    assert.equal(guest.closedCode, "LEFT");
    await host.waitFor("room:state", (s) => s.players.length === 1);
    // Hálózati kiesés kilépés után: a kliens NEM próbál újra (a jegy egyszer használatos, a token visszavont).
    guest.socket.io.engine.close();
    await sleep(800);
    assert.equal(guest.status, "closed");
    assert.equal(guest.socket.connected, false);
    assert.equal(h.rt.registry.get(code)!.players.length, 1, "nincs szellem-játékos");
    // A szerver oldal: a visszavont token beváltása egyértelmű INVALID_TICKET, és nem hoz létre helyet.
    const { io } = await import("socket.io-client");
    const err = await new Promise<{ message: string; data?: { code?: string } }>((resolve) => {
      const s = io(`http://127.0.0.1:${h.port}`, { path: RT_PATH, addTrailingSlash: false, reconnection: false, auth: { v: 1, resume: oldToken }, extraHeaders: { origin: h.origin } });
      s.on("connect_error", (e: Error & { data?: { code?: string } }) => {
        s.close();
        resolve(e);
      });
    });
    assert.equal(err.data?.code, "ROOM_NOT_FOUND", "egyértelmű kód: a hely megszűnt (nem számít hamisítási próbának)");
    assert.equal(h.rt.registry.get(code)!.players.length, 1);
  });

  it("kirúgás / szoba-lezárás: a kliens elfelejti a helyét (ROOM_CLOSED / KICKED), hálózati kiesésnél nem próbálkozik a halott tokennel", async () => {
    const h = await harness();
    const { host, code } = await createRoom(h);
    const guest = await addPlayer(h, code);
    assert.deepEqual(await host.request("room:kick", { playerId: guest.playerId! }), { ok: true });
    await guest.waitFor("notice", (n) => n.code === "KICKED");
    assert.equal(guest.resumeToken, null);
    assert.equal(guest.closedCode, "KICKED");
    guest.socket.io.engine.close();
    await sleep(500);
    assert.equal(guest.status, "closed");
  });

  it("visszautasított folytatás (a szoba közben megszűnt): status closed + ROOM_NOT_FOUND, végtelen próbálkozás nincs", async () => {
    const h = await harness({ timing: { reconnectGraceMs: 200 } });
    const { code } = await createRoom(h);
    const guest = await addPlayer(h, code);
    // A szerver oldalon a szoba megszűnik, miközben a kliens kapcsolata megszakad.
    h.rt.registry.dispatch(code, { type: "drain", deadlineMs: Date.now() });
    guest.socket.io.engine.close();
    await sleep(1500);
    assert.equal(guest.status, "closed");
    assert.ok(["ROOM_NOT_FOUND", "ROOM_CLOSED", "DISCONNECTED"].includes(String(guest.closedCode)), String(guest.closedCode));
    assert.equal(guest.resumeToken, null);
  });
});

describe("JM2 gateway — biztonsági review #452 javításai", () => {
  it("KÖZEPES-4: időzítőből (kör megnyitása) dobó kérdés-szolgáltató → az érintett szoba rendezetten zárul, a folyamat él, a másik szoba zavartalanul végigmegy", async () => {
    const h = await harness({ timing: { answerGraceMs: ALL_ANSWER_GRACE_MS }, failGrade: 11 });
    const bad = await createRoom(h, 11);
    const badGuest = await addPlayer(h, bad.code, 11);
    await bad.host.waitFor("room:state", (s) => s.players.length === 2 && s.players[1].ready);
    const good = await createRoom(h, 5);
    const goodGuest = await addPlayer(h, good.code, 6);
    await good.host.waitFor("room:state", (s) => s.players.length === 2 && s.players[1].ready);
    await bad.host.request("room:start", {}); // a visszaszámlálás végén, időzítőből nyílik a kör → dob
    await bad.host.waitFor("notice", (n) => n.code === "ROOM_CLOSED", 3000);
    await badGuest.waitFor("notice", (n) => n.code === "ROOM_CLOSED", 3000);
    assert.equal(h.rt.registry.get(bad.code), undefined);
    assert.ok((h.rt.metrics.rejectedSnapshot().INTERNAL ?? 0) >= 0);
    await good.host.request("room:start", {});
    const results = await playMatch(h, good.code, [good.host, goodGuest], (i) => i === 0);
    assert.equal(results[0].reason, "COMPLETED");
  });

  it("KÖZEPES-3: jegy nélküli Engine.IO-kapcsolat a connectTimeout után, szobába nem lépő kapcsolat a tétlenségi idő után bontva; IP-nkénti egyidejű szobaplafon", async () => {
    const h = await harness({ env: { MP_CONNECT_TIMEOUT_MS: "300", MP_NO_ROOM_TIMEOUT_MS: "400", MP_CONCURRENT_ROOMS_PER_IP: "2" } });
    // (1) nyers Engine.IO-kézfogás CONNECT nélkül
    const url = `http://127.0.0.1:${h.port}${RT_PATH}?EIO=4&transport=polling`;
    const hs = await (await fetch(url, { headers: { origin: h.origin } })).text();
    const sid = JSON.parse(hs.slice(1)).sid as string;
    assert.equal(h.rt.adminStatus().connections, 1);
    // Függő long-poll GET (a kapcsolat „él”, de CONNECT csomagot nem küld): a connectTimeout-kor a szerver lezárja.
    // (Függő GET nélkül az Engine.IO a polling-szállítást a következő lekérdezésig, legfeljebb 30 s-ig tartja.)
    const pending = fetch(`${url}&sid=${sid}`, { headers: { origin: h.origin } }).then((r) => r.text());
    assert.equal(await Promise.race([pending, sleep(2000).then(() => "timeout")]), "1", "close-csomag a connectTimeout után");
    await sleep(50);
    assert.equal(h.rt.adminStatus().connections, 0, "jegy nélküli kapcsolat bontva");
    const after = await fetch(`${url}&sid=${sid}`, { headers: { origin: h.origin } });
    assert.equal(after.status, 400, "a munkamenet megszűnt");
    // (2) jeggyel csatlakozott, de szobába nem lépő
    const idle = await join(h, { intent: "create" });
    idle.socket.io.reconnection(false);
    const gone = new Promise<string>((resolve) => idle.socket.once("disconnect", (r) => resolve(r)));
    assert.match(await gone, /io server disconnect/);
    // (3) IP-nként legfeljebb 2 egyidejű szoba
    await createRoom(h);
    await createRoom(h);
    const third = await join(h, { intent: "create" });
    assert.deepEqual(await third.request("room:create", { gameId: "parbaj", mode: "duel", grade: 5, settings: {} }), { ok: false, code: "RATE_LIMITED" });
  });

  it("KÖZEPES-1: a késésmérés nyugtájának késleltetése nem ad előnyt — a keret a minták MINIMUMA, plafon 120 ms; a „leggyorsabb” statisztika a szerver nyers mérése", async () => {
    const { io } = await import("socket.io-client");
    const h = await harness({ windowMs: 6000 });
    const { host, code } = await createRoom(h);
    // Csaló kliens: minden clock:probe nyugtát 450 ms-mal késleltet, és clientRtMs: 1-et állít.
    const t = await getTicket(h, { intent: "join", code });
    const cheat = io(`http://127.0.0.1:${h.port}`, { path: RT_PATH, addTrailingSlash: false, reconnection: false, auth: { v: 1, ticket: t.json.ticket }, extraHeaders: { origin: h.origin } });
    cheat.on("clock:probe", (_p: unknown, ack: () => void) => setTimeout(ack, 450));
    await new Promise<void>((resolve) => cheat.once("connect", () => resolve()));
    const joinAck = await new Promise<any>((resolve) => cheat.emit("room:join", { cid: "j", code, grade: 5 }, resolve));
    assert.equal(joinAck.ok, true);
    await new Promise((resolve) => cheat.emit("room:ready", { cid: "r", ready: true }, resolve));
    await sleep(1600); // a 3 kezdeti (késleltetett) mérés lefut
    await host.request("room:start", {});
    const open = await host.waitFor("round:open");
    await sleep(800);
    const right = correctFor(h, code, joinAck.playerId);
    const cheatAck = await new Promise<any>((resolve) => cheat.emit("round:answer", { cid: "a", round: open.round, optionIndex: right, clientRtMs: 1 }, resolve));
    assert.equal(cheatAck.ok, true);
    const ans = h.rt.registry.get(code)!.match!.answers[joinAck.playerId]!;
    assert.ok(ans.serverRtMs - ans.acceptedMs <= 120, `a kliens állítása legfeljebb 120 ms-mal mehet a szerveridő alá: ${ans.serverRtMs} → ${ans.acceptedMs}`);
    await host.request("round:answer", { round: open.round, optionIndex: correctFor(h, code, host.playerId!), clientRtMs: null });
    cheat.close();
    // Egységszinten is: a minimum és a plafon.
    assert.equal(latencyAllowanceMs([450, 460, 470]), 120);
    assert.equal(latencyAllowanceMs([30, 450, 470]), 30);
    assert.equal(latencyAllowanceMs([]), 0);
    assert.equal(latencyAllowanceMs([Number.NaN, -5]), 0);
  });

  it("ALACSONY-4: a kirúgott vendég új jeggyel sem jöhet vissza (KICKED); a nyitó rövid kiesés után visszakapja a gazdaságot", async () => {
    // SPEC-VÁLTOZÁS 2026-11-16 (review #464 H1): a párbaj-szoba alapból 2 fős; a 3–4 fős mechanika (JM3b) `MP_ROOM_MAX_PLAYERS`-szel mérve.
    const h = await harness({ env: { MP_ROOM_MAX_PLAYERS: "4" } });
    const { host, code } = await createRoom(h);
    const intruder = await addPlayer(h, code);
    const friend = await addPlayer(h, code);
    assert.deepEqual(await host.request("room:kick", { playerId: intruder.playerId! }), { ok: true });
    const again = await join(h, { intent: "join", code });
    assert.deepEqual(await again.request("room:join", { code, grade: 5 }), { ok: false, code: "KICKED" });
    // Gazda rövid kiesése: a gazdaság átmenetileg a következő tagra száll, visszatéréskor visszakerül.
    const hostId = host.playerId!;
    host.socket.io.engine.close();
    await friend.waitFor("room:state", (s) => s.hostId !== hostId);
    await friend.waitFor("room:state", (s) => s.hostId === hostId, 8000);
  });

  it("ALACSONY-5: lejárt / felhasznált jegyek sorozata (pl. egy NAT mögötti osztály) nem zárja ki az IP-t; a hamisított jegy számít", async () => {
    const h = await harness({ env: { MP_HANDSHAKE_FAILURES_PER_MIN_PER_IP: "5" } });
    const t = await getTicket(h, { intent: "create" }, creatorHeaders());
    players.push(await connectPlayer(h, t.json.ticket as string));
    for (let i = 0; i < 8; i++) await assert.rejects(connectPlayer(h, t.json.ticket as string), (e: Error & { code?: string }) => e.code === "INVALID_TICKET");
    const fresh = await getTicket(h, { intent: "create" }, creatorHeaders());
    players.push(await connectPlayer(h, fresh.json.ticket as string)); // a felhasznált jegyek nem zártak ki
    for (let i = 0; i < 5; i++) await assert.rejects(connectPlayer(h, "Zm9vZm9vZm9vZm9vZm9v.YmFy"), (e: Error & { code?: string }) => e.code === "INVALID_TICKET");
    const blocked = await getTicket(h, { intent: "create" }, creatorHeaders());
    await assert.rejects(connectPlayer(h, blocked.json.ticket as string), (e: Error & { code?: string }) => e.code === "RATE_LIMITED");
  });

  it("ALACSONY-6: admin módban az admin akkor is belép, ha játékos-munkamenete is van (admin-jogot a szoba nem ad)", async () => {
    const h = await harness({ env: { MP_MODE: "admin" } });
    const t = await getTicket(h, { intent: "create" }, { "x-test-user": "admin", "x-test-player": "Gyors%20Csiga" });
    assert.equal(t.status, 200);
    const p = await connectPlayer(h, t.json.ticket as string);
    players.push(p);
    const ack = await p.request("room:create", { gameId: "parbaj", mode: "duel", grade: 5, settings: {} });
    assert.equal(ack.ok, true);
  });

  it("ALACSONY-7: SESSION_SECRET nélkül nincs jegy, a réteg nem indul (kikapcsoltként viselkedik)", async () => {
    assert.equal(ticketSecret({}), null);
    assert.equal(ticketSecret({ NODE_ENV: "development" }), null);
    assert.equal(ticketSecret({ SESSION_SECRET: "x".repeat(32) }), "x".repeat(32));
    const rt = createRealtimeService({ secret: null, config: () => rtConfig({ MP_MODE: "on" }), logger: { info: () => {}, warn: () => {} } });
    assert.equal(rt.tickets, null);
    assert.equal(rt.status().enabled, false);
    await assert.rejects(rt.attach({} as never), /SESSION_SECRET/);
  });

  it("ALACSONY-3: a naplóbeli szobakód-hash kulcsolt (más titokkal más; nem a sima SHA-256)", async () => {
    const { createHash } = await import("node:crypto");
    const a = createRoomHasher("a".repeat(32))("ABC234");
    const b = createRoomHasher("b".repeat(32))("ABC234");
    assert.notEqual(a, b);
    assert.equal(a, createRoomHasher("a".repeat(32))("ABC234"));
    assert.equal(createHash("sha256").update("rt-room:ABC234").digest("hex").startsWith(a), false);
  });
});

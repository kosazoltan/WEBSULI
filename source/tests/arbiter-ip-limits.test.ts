import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import test from "node:test";
import express from "express";

import { ARBITER_DAILY_LIMIT } from "../server/arbiter/arbiter";
import { ARBITER_IP_LIMITS, ARBITER_PAID_CALLS_PER_REQUEST, createArbiterLimiters } from "../server/arbiter/limits";

/**
 * SEC-03 (docs/specs/2026-12-02-sec-03-dontobiro-ip-napi.md): the public arbiter calls a paid model. With only 60 / 15 min per
 * IP, one IP could send 5760 requests a day — more than the GLOBAL 2000/day budget, so a single attacker exhausted it for
 * everyone. A per-IP daily cap bounds one IP to a small share of the global budget.
 */

test("SEC-03: egy IP legfeljebb a globális napi keret 10%-át foglalhatja", () => {
  assert.ok(ARBITER_IP_LIMITS.daily.windowMs >= 24 * 60 * 60 * 1000);
  // Review #790: one request can cost up to ARBITER_PAID_CALLS_PER_REQUEST paid calls (primary + fallback, each with its own
  // global reservation), so the 10% share is counted in PAID CALLS, not HTTP requests.
  const worstCase = ARBITER_IP_LIMITS.daily.max * ARBITER_PAID_CALLS_PER_REQUEST;
  assert.ok(worstCase * 10 <= ARBITER_DAILY_LIMIT, `${worstCase} paid calls > ${ARBITER_DAILY_LIMIT}/10`);
  assert.deepEqual(ARBITER_IP_LIMITS.burst, { windowMs: 15 * 60 * 1000, max: 60 });
});

test("SEC-03 HTTP: a napi korlát után 429, a többi IP-t nem érinti", async () => {
  const app = express();
  app.set("trust proxy", true); // test only: the client IP comes from X-Forwarded-For
  app.use("/api/lessons/arbiter", ...createArbiterLimiters({ daily: { windowMs: 24 * 60 * 60 * 1000, max: 3 }, keyGenerator: (req) => req.ip ?? "" }));
  app.post("/api/lessons/arbiter", (_req, res) => { res.json({ ok: true }); });
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const hit = (ip: string) => fetch(`${base}/api/lessons/arbiter`, { method: "POST", headers: { "x-forwarded-for": ip } }).then((r) => r.status);
  try {
    const first = [await hit("203.0.113.7"), await hit("203.0.113.7"), await hit("203.0.113.7")];
    assert.deepEqual(first, [200, 200, 200]);
    assert.equal(await hit("203.0.113.7"), 429);
    assert.equal(await hit("198.51.100.9"), 200);
  } finally {
    server.close();
  }
});

test("SEC-03 (review #790): a döntőbíró kérésenként legfeljebb ARBITER_PAID_CALLS_PER_REQUEST modellt hív", () => {
  const src = readFileSync(new URL("../server/arbiter/routes.ts", import.meta.url), "utf8");
  const models = src.match(/for \(const model of \[([^\]]*)\]\)/);
  assert.ok(models, "callArbiterModels model list not found");
  assert.equal(models[1].split(",").length, ARBITER_PAID_CALLS_PER_REQUEST);
});

test("SEC-03: az index.ts a modul korlátjait köti be a döntőbíróra", () => {
  const src = readFileSync(new URL("../server/index.ts", import.meta.url), "utf8");
  assert.match(src, /app\.use\("\/api\/lessons\/arbiter", \.\.\.createArbiterLimiters\(\)\)/);
});

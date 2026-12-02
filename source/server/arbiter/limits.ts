import rateLimit, { type Options } from "express-rate-limit";
import type { RequestHandler } from "express";
import { clientIpKeyGenerator } from "../lib/client-ip";

/**
 * The public arbiter's per-IP limits (it calls a paid model). Tételgyár T7.1 (owner decision 2026-10-15): 60 requests / 15 min
 * per IP. SEC-03 (docs/specs/2026-12-02-sec-03-dontobiro-ip-napi.md): plus a per-IP DAILY cap — 60 / 15 min alone is 5760 a
 * day, more than the global 2000/day budget (`ARBITER_DAILY_LIMIT`), so one IP could exhaust it for every pupil. 100 requests
 * a day still serves a whole class behind one school NAT; a 429 only keeps the deterministic verdict (the client's
 * `bestVerdict` never lowers a score). Review #790: one request can cost up to ARBITER_PAID_CALLS_PER_REQUEST paid calls
 * (primary + fallback, each with its own global reservation), so the worst case is 100 * 2 = 200 paid calls = 10%.
 */
export const ARBITER_PAID_CALLS_PER_REQUEST = 2;

export const ARBITER_IP_LIMITS = {
  burst: { windowMs: 15 * 60 * 1000, max: 60 },
  daily: { windowMs: 24 * 60 * 60 * 1000, max: 100 },
} as const;

const MESSAGE = "Túl sok ellenőrzési kérés. Próbáld újra később!";

type Overrides = { daily?: { windowMs: number; max: number }; keyGenerator?: Options["keyGenerator"] };

/** [burst, daily] — mount both on `/api/lessons/arbiter`. `overrides` is for tests only. */
export function createArbiterLimiters(overrides: Overrides = {}): RequestHandler[] {
  const keyGenerator = overrides.keyGenerator ?? clientIpKeyGenerator;
  const common = { message: MESSAGE, standardHeaders: true, legacyHeaders: false } as const;
  return [
    rateLimit({ ...common, keyGenerator, ...ARBITER_IP_LIMITS.burst }),
    rateLimit({ ...common, keyGenerator, ...(overrides.daily ?? ARBITER_IP_LIMITS.daily) }),
  ];
}

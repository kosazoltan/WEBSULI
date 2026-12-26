/**
 * P-018 — client-side multiplayer error report: POST /api/mp-error `{ kind, code }` (docs/specs/2026-12-02-p018-mp-hibanaplo.md).
 * Guests have no CSRF token, so — like /api/client-error — the Origin/Referer allowlist (fail-closed) and an IP limit guard it.
 * Only an enumerated kind and a sanitised code are kept; the body's other fields are dropped (no personal data).
 */
import { Router, type RequestHandler } from "express";
import rateLimit from "express-rate-limit";
import { clientIpKeyGenerator } from "../lib/client-ip";
import { enforceOriginAllowlist } from "../lib/origin-guard";
import { mpErrorLog, parseMpClientError, type MpErrorLog, type MpErrorSummaryRow } from "../realtime/mp-error-log";

export function createMpErrorRouter(opts: { log?: MpErrorLog; perMinute?: number } = {}): Router {
  const log = opts.log ?? mpErrorLog;
  const router = Router();
  router.post(
    "/",
    enforceOriginAllowlist,
    rateLimit({
      keyGenerator: clientIpKeyGenerator, windowMs: 60_000, max: opts.perMinute ?? 30,
      message: { code: "RATE_LIMITED" }, standardHeaders: true, legacyHeaders: false,
    }),
    (req, res) => {
      const parsed = parseMpClientError(req.body);
      if (!parsed) return res.status(400).json({ code: "BAD_MESSAGE" });
      log.record("client", parsed.kind, parsed.code);
      return res.status(204).end();
    },
  );
  return router;
}

/** The caller must mount this behind isAuthenticatedAdmin. Never return stale counts as a successful refresh. */
export function mpSummaryHandler(log: MpErrorLog, read: () => Promise<MpErrorSummaryRow[]>, onFailure: () => void): RequestHandler {
  return async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      await log.flushOrThrow();
      res.json({ rows: await read() });
    } catch {
      onFailure();
      res.status(500).json({ error: "mp-errors summary failed" });
    }
  };
}

import express, { type Request, type RequestHandler } from "express";

/**
 * Body-size policy per route (#162, split from index.ts so it is unit-testable).
 *
 * Only authenticated upload/AI paths may send huge bodies: admin material
 * uploads (base64 PDFs), the Enhanced Material Creator, admin backup import,
 * and the Studio (source extraction sends images/PDF pages as base64 data
 * URLs — 5 phone photos are several MB, which is what produced the measured
 * ERR_413 on /api/studio/maps/extract). Everything else stays at the standard
 * limit so an anonymous client cannot exhaust memory on cheap public routes.
 *
 * SEC-02 (docs/specs/2026-12-02-sec-02-nagy-body-auth.md): the former session-cookie precheck was forgeable — any client
 * could send `Cookie: connect.sid=x` and make the server parse 150 MB before the 401 (measured: +232 MB RSS for a 40 MB
 * body). The large parser is now chosen only AFTER the session / Passport layer, for an authenticated admin.
 */

export const LARGE_BODY_LIMIT = "150mb";
export const STANDARD_BODY_LIMIT = "1mb";

export const LARGE_BODY_PREFIXES = [
  "/api/html-files", // admin material create/update (base64 PDF payloads)
  "/api/admin/", // backup import, improvement apply, ...
  "/api/studio/", // knowledge-map extraction: image/PDF sources as data URLs (#162)
] as const;

/** Methods that carry a request body; GET/DELETE/HEAD never need the 150 MB parser. */
const BODY_METHODS: ReadonlySet<string> = new Set(["POST", "PUT", "PATCH"]);

/** A body-carrying request on an upload/AI prefix — a candidate for the large parser (not a permission). */
export function isLargeBodyRoute(req: Request): boolean {
  const method = typeof req.method === "string" ? req.method.toUpperCase() : "";
  return BODY_METHODS.has(method) && LARGE_BODY_PREFIXES.some((prefix) => req.path.startsWith(prefix));
}

/** The large parser only for an upload/AI route AND an authenticated admin (decided after the session layer). */
export function needsLargeBody(req: Request, isAdminRequest: (req: Request) => boolean): boolean {
  return isLargeBodyRoute(req) && isAdminRequest(req);
}

/** JSON first, then urlencoded — both skip an already parsed body (`req._body`), like the separate global parsers did. */
function bothParsers(limit: string): RequestHandler {
  const json = express.json({ limit });
  const urlencoded = express.urlencoded({ extended: false, limit });
  return (req, res, next) => json(req, res, (err?: unknown) => (err ? next(err) : urlencoded(req, res, next)));
}

/**
 * The two body-parsing stages. `early` runs before the session (index.ts): it defers large-body candidates unparsed and
 * gives every other request the standard parser. `afterAuth` runs right after `setupAuth` (app-routes.ts): the deferred
 * request gets the large parser only for an authenticated admin, everyone else the standard one (413 above 1 MB).
 */
export function createBodyParsers(isAdminRequest: (req: Request) => boolean): { early: RequestHandler; afterAuth: RequestHandler } {
  const large = bothParsers(LARGE_BODY_LIMIT);
  const standard = bothParsers(STANDARD_BODY_LIMIT);
  return {
    early: (req, res, next) => (isLargeBodyRoute(req) ? next() : standard(req, res, next)),
    afterAuth: (req, res, next) => {
      if (!isLargeBodyRoute(req)) return next();
      return needsLargeBody(req, isAdminRequest) ? large(req, res, next) : standard(req, res, next);
    },
  };
}

/**
 * Családi fiók végpontjai (docs/specs/2026-12-26-elofizetes-s2a-csaladi-fiok.md), a `/api/player` alatt. Őrsorrend: PLAYER_ACCOUNTS →
 * FAMILY_ACCOUNTS (alapból KI → 404) → Origin (írásnál) → korlát → `requirePlayer` (401 / tiltott 403). A CSRF-őr a routes.ts-ben globális.
 *
 *   GET    /family                → { family: { children } | null, maxChildren, consentVersions }
 *   POST   /family                → { terms: true, privacy: true, guardian: true }
 *   POST   /family/children       → { name, grade }
 *   PATCH  /family/children/:id   → { name?, grade? }
 *   DELETE /family/children/:id   → { confirm: true }
 * Napló: becenév és azonosító soha.
 */
import express, { type Request, type RequestHandler, type Response, type Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { FAMILY_CONSENT_VERSIONS, FAMILY_MAX_CHILDREN, isFamilyGrade } from "@shared/family";
import { NICKNAME_MESSAGES, checkPlayerNickname } from "@shared/player-nickname";
import { clientIpKeyGenerator } from "../lib/client-ip";
import { logger } from "../lib/logger";
import { enforceOriginAllowlist } from "../lib/origin-guard";
import type { ChildResult, FamilyStore } from "./family-store";
import { createRequirePlayer, requirePlayerAccountsFlag } from "./require-player";
import { getPlayerSessionId } from "./session";
import type { PlayerStore } from "./store";

/** Élesben a „tervezet” jogi szöveg mellett a kapcsoló hatástalan: jóváhagyott szöveg nélkül nem gyűjtünk hozzájárulást. */
export function familyAccountsEnabled(env: NodeJS.ProcessEnv = process.env, versions: Readonly<Record<string, string>> = FAMILY_CONSENT_VERSIONS): boolean {
  if (!["on", "1", "true"].includes((env.FAMILY_ACCOUNTS ?? "").trim().toLowerCase())) return false;
  return env.NODE_ENV !== "production" || !Object.values(versions).includes("tervezet");
}

const requireFamilyFlag: RequestHandler = (_req, res, next) => {
  if (!familyAccountsEnabled()) return res.status(404).json({ message: "Not found" });
  next();
};

const consentSchema = z.object({ terms: z.literal(true), privacy: z.literal(true), guardian: z.literal(true) }).strict();
const childSchema = z.object({ name: z.string().max(64), grade: z.number() }).strict();
const patchSchema = childSchema.partial().refine((v) => v.name !== undefined || v.grade !== undefined);
const removeSchema = z.object({ confirm: z.literal(true) }).strict();
const STATUS = { NO_FAMILY: 409, NOT_FOUND: 404, LIMIT: 409, NAME_TAKEN: 409 } as const;

function limiter(max: number): RequestHandler {
  return rateLimit({
    windowMs: 15 * 60_000, max, standardHeaders: true, legacyHeaders: false, message: { ok: false, code: "RATE_LIMITED", message: "Túl sok kérés. Próbáld újra egy kicsit később!" },
    keyGenerator: (req) => { const id = getPlayerSessionId(req as Request); return id ? `family:${id}` : `ip:${clientIpKeyGenerator(req as Request)}`; },
  });
}

export function createFamilyRouter(deps: { store: Pick<PlayerStore, "getPlayer">; families: FamilyStore }): Router {
  const router = express.Router();
  const requirePlayer = createRequirePlayer(deps.store);
  const read = [requirePlayerAccountsFlag, requireFamilyFlag, limiter(120), requirePlayer];
  const write = [requirePlayerAccountsFlag, requireFamilyFlag, enforceOriginAllowlist, limiter(60), requirePlayer];

  const handle = (what: string, work: (req: Request, res: Response, ownerId: string) => Promise<unknown>): RequestHandler => async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try { await work(req, res, (res.locals.player as { id: string }).id); } catch (error) {
      logger.error(`[FAMILY] ${what} hiba:`, error instanceof Error ? error.message : "ismeretlen hiba");
      res.status(500).json({ ok: false, code: "SERVER_ERROR" });
    }
  };
  const bad = (res: Response, code: string, messages?: string[]) => res.status(400).json({ ok: false, code, messages });
  const send = (res: Response, result: ChildResult, created = false) =>
    result.ok ? res.status(created ? 201 : 200).json({ ok: true, child: result.child }) : res.status(STATUS[result.code]).json({ ok: false, code: result.code });
  /** A becenév és az évfolyam ellenőrzése; hibánál a választ is elküldi, és null-t ad. */
  const validChild = <T extends { name?: string; grade?: number }>(res: Response, input: T): T | null => {
    if (input.grade !== undefined && !isFamilyGrade(input.grade)) { bad(res, "BAD_GRADE"); return null; }
    if (input.name === undefined) return input;
    const check = checkPlayerNickname(input.name);
    if (!check.ok) { bad(res, "BAD_NAME", check.problems.map((p) => NICKNAME_MESSAGES[p])); return null; }
    return { ...input, name: check.nickname };
  };

  router.get("/family", ...read, handle("lekérés", async (_req, res, ownerId) =>
    res.json({ family: await deps.families.getFamily(ownerId), maxChildren: FAMILY_MAX_CHILDREN, consentVersions: FAMILY_CONSENT_VERSIONS })));

  router.post("/family", ...write, handle("nyitás", async (req, res, ownerId) => {
    if (!consentSchema.safeParse(req.body).success) return bad(res, "CONSENT_REQUIRED");
    return res.json({ ok: true, family: await deps.families.openFamily(ownerId, FAMILY_CONSENT_VERSIONS) });
  }));

  router.post("/family/children", ...write, handle("gyerek felvétele", async (req, res, ownerId) => {
    const parsed = childSchema.safeParse(req.body);
    if (!parsed.success) return bad(res, "BAD_REQUEST");
    const child = validChild(res, parsed.data);
    return child && send(res, await deps.families.addChild(ownerId, child), true);
  }));

  router.patch("/family/children/:id", ...write, handle("gyerek módosítása", async (req, res, ownerId) => {
    const parsed = patchSchema.safeParse(req.body);
    if (!parsed.success) return bad(res, "BAD_REQUEST");
    const child = validChild(res, parsed.data);
    return child && send(res, await deps.families.updateChild(ownerId, req.params.id!, child));
  }));

  router.delete("/family/children/:id", ...write, handle("gyerek törlése", async (req, res, ownerId) => {
    if (!removeSchema.safeParse(req.body).success) return bad(res, "CONFIRM_REQUIRED");
    return await deps.families.removeChild(ownerId, req.params.id!) ? res.json({ ok: true }) : res.status(404).json({ ok: false, code: "NOT_FOUND" });
  }));

  return router;
}

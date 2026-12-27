/**
 * Előfizetés F8 (docs/specs/2026-12-27-elofizetes-f8-sajat-tananyag.md) — a szülő végpontjai a `/api/player` alatt, a családi fiók őrsorával; és a
 * gyerek saját leckéinek listája. A lap nyers bájtként érkezik, egyesével.
 *
 *   GET    /own-materials            → { credits, requests }
 *   POST   /own-materials            → { grade, subject, topic, note } → { id } (piszkozat)
 *   POST   /own-materials/:id/files  → a fájl bájtjai (kép vagy PDF)
 *   POST   /own-materials/:id/submit → beküldés, egy egység fogy
 *   DELETE /own-materials/:id        → visszavonás, amíg a készítés nem indult el
 *   GET    /api/learner/own-materials (x-learner-token) → { lessons }
 * Napló: kérésazonosító; téma, megjegyzés és fájlnév soha.
 */
import express, { type Request, type RequestHandler, type Response, type Router } from "express";
import { z } from "zod";
import { isFamilyGrade } from "@shared/family";
import { OWN_MATERIAL_MAX_BYTES, OWN_MATERIAL_SUBJECTS, OWN_MATERIAL_TYPES } from "@shared/own-materials";
import { logger } from "../lib/logger";
import { enforceOriginAllowlist } from "../lib/origin-guard";
import { limiter, requireFamilyFlag } from "../player/family-routes";
import { createRequirePlayer, requirePlayerAccountsFlag } from "../player/require-player";
import type { PlayerStore } from "../player/store";
import { normalizeSourceFile } from "./source-file";
import type { OwnMaterialStore } from "./store";

const plain = (min: number, max: number) => z.string().trim().min(min).max(max).refine((v) => ![...v].some((c) => (c < " " && c !== "\n") || c === "\u007f"));
const draftSchema = z.object({ grade: z.number().refine(isFamilyGrade), subject: z.enum(OWN_MATERIAL_SUBJECTS), topic: plain(3, 200), note: plain(0, 1000).default("") }).strict();
const STATUS = { NO_FAMILY: 409, NO_CREDIT: 409, NO_FILES: 409, TOO_MANY: 409, NOT_FOUND: 404 } as const;

export function createOwnMaterialRouter(deps: { store: Pick<PlayerStore, "getPlayer">; materials: OwnMaterialStore; onSubmitted: (requestId: string) => void }): Router {
  const router = express.Router();
  const requirePlayer = createRequirePlayer(deps.store);
  const read = [requirePlayerAccountsFlag, requireFamilyFlag, limiter(120), requirePlayer];
  const write = [requirePlayerAccountsFlag, requireFamilyFlag, enforceOriginAllowlist, limiter(60), requirePlayer];
  const handle = (what: string, work: (req: Request, res: Response, ownerId: string) => Promise<unknown>): RequestHandler => async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try { await work(req, res, (res.locals.player as { id: string }).id); } catch (error) {
      logger.error(`[OWN-MATERIAL] ${what} hiba: ${error instanceof Error ? error.name : "ismeretlen"}`);
      res.status(500).json({ ok: false, code: "SERVER_ERROR" });
    }
  };
  const fail = (res: Response, code: keyof typeof STATUS) => res.status(STATUS[code]).json({ ok: false, code });
  const raw = express.raw({ type: [...OWN_MATERIAL_TYPES], limit: OWN_MATERIAL_MAX_BYTES });
  /** A túl nagy vagy megszakadt feltöltés a kliensnek érthető kóddal; a nyers olvasó csak belépett szülőnek fut. */
  const body: RequestHandler = (req, res, next) => raw(req, res, (error?: unknown) => {
    if (!error) return next();
    const tooLarge = (error as { type?: string }).type === "entity.too.large";
    res.status(tooLarge ? 413 : 400).json({ ok: false, code: tooLarge ? "TOO_LARGE" : "BAD_FILE" });
  });

  router.get("/own-materials", ...read, handle("lekérés", async (_req, res, ownerId) => {
    const now = new Date();
    await deps.materials.grantVip(now, ownerId); // a most kifizetett hónap egysége azonnal látszik
    return res.json(await deps.materials.stateOf(ownerId, now) ?? { credits: [], requests: [] });
  }));

  router.post("/own-materials", ...write, handle("új kérés", async (req, res, ownerId) => {
    const parsed = draftSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ ok: false, code: "BAD_REQUEST" });
    const now = new Date();
    await deps.materials.grantVip(now, ownerId);
    const result = await deps.materials.createDraft(ownerId, parsed.data, now);
    return result.ok ? res.status(201).json(result) : fail(res, result.code);
  }));

  router.post("/own-materials/:id/files", ...write, body, handle("lap feltöltése", async (req, res, ownerId) => {
    const file = Buffer.isBuffer(req.body) && req.body.length ? await normalizeSourceFile(req.body) : null;
    if (!file) return res.status(400).json({ ok: false, code: "BAD_FILE" });
    const result = await deps.materials.addFile(ownerId, req.params.id!, file);
    return result === "ok" ? res.status(201).json({ ok: true }) : fail(res, result);
  }));

  router.post("/own-materials/:id/submit", ...write, handle("beküldés", async (req, res, ownerId) => {
    const result = await deps.materials.submit(ownerId, req.params.id!, new Date());
    if (!result.ok) return fail(res, result.code);
    if (result.fresh) { logger.info(`[OWN-MATERIAL] új kérés: ${req.params.id}`); deps.onSubmitted(req.params.id!); }
    return res.json({ ok: true });
  }));

  router.delete("/own-materials/:id", ...write, handle("visszavonás", async (req, res, ownerId) =>
    await deps.materials.withdraw(ownerId, req.params.id!) ? res.json({ ok: true }) : fail(res, "NOT_FOUND")));

  return router;
}

/** A gyerek eszközén a főoldal kérdezi: a család átadott leckéi. Érvénytelen jelnél üres lista. */
export function createLearnerOwnMaterialRouter(deps: { materials: OwnMaterialStore; learnerIdOf: (token: string | undefined) => Promise<string | null> }): Router {
  const router = express.Router();
  router.get("/own-materials", requirePlayerAccountsFlag, requireFamilyFlag, limiter(240), async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const learnerId = await deps.learnerIdOf(req.get("x-learner-token"));
      res.json({ lessons: learnerId ? await deps.materials.lessonsOfLearner(learnerId) : [] });
    } catch (error) {
      logger.error(`[OWN-MATERIAL] gyerek listája hiba: ${error instanceof Error ? error.name : "ismeretlen"}`);
      res.status(500).json({ ok: false, code: "SERVER_ERROR" });
    }
  });
  return router;
}

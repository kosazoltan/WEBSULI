/**
 * Előfizetés F8 (docs/specs/2026-12-27-elofizetes-f8-sajat-tananyag.md) — ki láthat egy családi anyagot. A tartalomzártól és az előfizetéstől
 * független, mindig érvényes. Aki nem láthatja, ugyanazt kapja, mint a nem létező anyagra. Adatbázishiba esetén a tartalom nem megy ki.
 */
import type { Request, RequestHandler } from "express";
import type { Pool } from "pg";
import { verifyTicket } from "../billing/ticket";
import { dbPool } from "../db";
import { resolveLearner } from "../learners";
import { isAdminUser } from "../lib/admin-access";
import { asyncRoute } from "../lib/async-route";
import { getPlayerSessionId } from "../player/session";

type Queryable = Pick<Pool, "query">;

/** Az anyag vagy lecke azonosítójához tartozó CSALÁDI anyag azonosítója; közös vagy nem létező anyagnál null. */
export async function familyMaterialOf(id: string, pool: Queryable = dbPool): Promise<string | null> {
  return (await pool.query<{ id: string }>(
    `SELECT h.id FROM html_files h WHERE h.family_id IS NOT NULL AND (h.id = $1 OR h.id IN (SELECT l.html_file_id FROM lessons l WHERE l.id = $1)) LIMIT 1`, [id])).rows[0]?.id ?? null;
}

/** Admin mindig; a (nem tiltott) szülő és a gyereke csak az átadott anyagot. */
export async function seesFamilyMaterial(req: Request, materialId: string, pool: Queryable = dbPool): Promise<boolean> {
  if (isAdminUser(req.user as Parameters<typeof isAdminUser>[0])) return true;
  const parentId = getPlayerSessionId(req), learner = await resolveLearner(req.get("x-learner-token"));
  if (!parentId && !learner) return false;
  return (await pool.query(
    `SELECT 1 FROM own_material_requests r JOIN families f ON f.id = r.family_id JOIN player_accounts p ON p.id = f.owner_account_id AND p.banned_at IS NULL
      WHERE r.html_file_id = $1 AND r.status = 'done'
        AND (p.id = $2 OR EXISTS (SELECT 1 FROM family_children c WHERE c.family_id = f.id AND c.learner_id = $3))`, [materialId, parentId ?? null, learner?.id ?? null])).rows.length > 0;
}

/** Olvasható-e a hívónak a lecke (a kérdések lekérdezéséhez, ahol az azonosító nem az útvonalban van). */
export async function mayReadLesson(req: Request, lessonId: string): Promise<boolean> {
  const material = await familyMaterialOf(lessonId);
  return material === null || seesFamilyMaterial(req, material);
}

/**
 * Minden anyag- vagy leckeazonosítós nyilvános útvonal; új ilyen útvonalat ide is fel kell venni (a bejáró teszt L1 jelzi). Az azonosítót nem
 * hordozó útvonalak (lista, kereső, kérdésbank) a lekérdezésükben szűrnek.
 */
export const FAMILY_GUARDED_PATHS = [
  "/api/html-files/:id", "/api/materials/:id", "/api/learner/view/:id", "/api/lessons/by-file/:id", "/api/lessons/practice/:id", "/api/lessons/review/:id", "/api/lessons/:id",
];
/** Más eredeten vagy fejléc nélkül töltődő tartalom: itt a rövid életű jegy igazol. */
export const FAMILY_TICKET_PATHS = ["/dev/:id", "/api/pdf/:id"];

const deny = (res: Parameters<RequestHandler>[1]) => { res.setHeader("Cache-Control", "private, no-store"); res.status(404).json({ message: "Tananyag nem található" }); };

export const familyMaterialGuard: RequestHandler = asyncRoute(async (req, res, next) => {
  const material = await familyMaterialOf(String(req.params.id));
  if (!material) return next();
  if (!await seesFamilyMaterial(req, material)) return deny(res);
  res.locals.familyMaterial = true;
  res.setHeader("Cache-Control", "private, no-store");
  next();
});

export const familyTicketGuard: RequestHandler = asyncRoute(async (req, res, next) => {
  const material = await familyMaterialOf(String(req.params.id));
  if (material && !verifyTicket(material, req.query.jegy)) return deny(res);
  next();
});

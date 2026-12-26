/** Előfizetés F9a (docs/specs/2026-12-26-elofizetes-f9a-ingyenes-jeloles.md) — melyik tananyag ingyenes; csak admin. */
import type { Express, RequestHandler } from "express";
import type { Pool } from "pg";
import { z } from "zod";
import { logger } from "../lib/logger";
import { contentPaywallEnabled } from "./gate";

const bodySchema = z.object({ freeIds: z.array(z.string().min(1).max(64)).min(1).max(1000) }).strict();

export function registerMaterialAccess(app: Express, admin: RequestHandler, pool: Pick<Pool, "query">): void {
  const handle = (work: RequestHandler): RequestHandler => async (req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    try { await work(req, res, next); } catch (error) {
      logger.error("[MATERIAL-ACCESS] hiba:", error instanceof Error ? error.message : "ismeretlen hiba");
      res.status(500).json({ message: "A művelet nem sikerült" });
    }
  };
  const list = async () => ({
    paywall: contentPaywallEnabled(),
    materials: (await pool.query<{ id: string; title: string; classroom: number; free: boolean }>(`SELECT id, title, classroom, access_level = 'free' AS free FROM html_files ORDER BY classroom, title, id`)).rows,
  });

  app.get("/api/admin/material-access", admin, handle(async (_req, res) => { res.json(await list()); }));

  app.put("/api/admin/material-access", admin, handle(async (req, res) => {
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ message: "Legalább egy ingyenes tananyagot válassz!" }); return; }
    const ids = [...new Set(parsed.data.freeIds)];
    // Egyetlen utasítás: ismeretlen azonosítónál (közben törölt anyag) egy sor sem változik.
    const { rowCount } = await pool.query(
      `UPDATE html_files SET access_level = CASE WHEN id = ANY($1::text[]) THEN 'free' ELSE 'paid' END
        WHERE (SELECT count(*) FROM html_files WHERE id = ANY($1::text[])) = $2`, [ids, ids.length]);
    if (!rowCount) { res.status(409).json({ message: "A lista közben megváltozott. Frissítsd az oldalt!" }); return; }
    logger.info(`[MATERIAL-ACCESS] ingyenes: ${ids.length}, fizetős: ${rowCount - ids.length}`);
    res.json(await list());
  }));

  app.delete("/api/admin/material-access", admin, handle(async (_req, res) => {
    await pool.query(`UPDATE html_files SET access_level = 'free' WHERE access_level <> 'free'`);
    logger.info("[MATERIAL-ACCESS] minden tananyag ingyenes");
    res.json(await list());
  }));
}

/** Előfizetés F9a (docs/specs/2026-12-26-elofizetes-f9a-ingyenes-jeloles.md) — melyik tananyag ingyenes; csak admin. */
import type { Express, RequestHandler, Response } from "express";
import type { Pool } from "pg";
import { z } from "zod";
import { logger } from "../lib/logger";
import { contentPaywallEnabled } from "./gate";

const bodySchema = z.object({ freeIds: z.array(z.string().min(1).max(64)).min(1).max(1000) }).strict();

/** Minden végpont közvetlenül a route-ban ír, hogy a workflow-őr (tests/s7-workflow-guard.test.ts) név szerint lássa. */
export function registerMaterialAccess(app: Express, admin: RequestHandler, pool: Pick<Pool, "query">): void {
  const failed = (res: Response, error: unknown) => {
    logger.error("[admin-access] hiba:", error instanceof Error ? error.message : "ismeretlen hiba");
    res.status(500).json({ message: "A művelet nem sikerült" });
  };
  const list = async () => ({
    paywall: contentPaywallEnabled(),
    materials: (await pool.query<{ id: string; title: string; classroom: number; free: boolean }>(`SELECT id, title, classroom, access_level = 'free' AS free FROM html_files WHERE family_id IS NULL ORDER BY classroom, title, id`)).rows,
  });

  app.get("/api/admin/material-access", admin, async (_req, res) => {
    res.set("Cache-Control", "private, no-store");
    try { res.json(await list()); } catch (error) { failed(res, error); }
  });

  app.put("/api/admin/material-access", admin, async (req, res) => {
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Legalább egy ingyenes tananyagot válassz!" });
    const ids = [...new Set(parsed.data.freeIds)];
    try {
      // Egyetlen utasítás: ismeretlen azonosítónál (közben törölt anyag) egy sor sem változik.
      const { rowCount } = await pool.query(
        `UPDATE html_files SET access_level = CASE WHEN id = ANY($1::text[]) THEN 'free' ELSE 'paid' END
          WHERE family_id IS NULL AND (SELECT count(*) FROM html_files WHERE id = ANY($1::text[]) AND family_id IS NULL) = $2`, [ids, ids.length]);
      if (!rowCount) return res.status(409).json({ message: "A lista közben megváltozott. Frissítsd az oldalt!" });
      logger.info(`[admin-access] free=${ids.join(",")} paid=${rowCount - ids.length} by admin=${req.user!.id}`);
      res.json(await list());
    } catch (error) { failed(res, error); }
  });

  app.delete("/api/admin/material-access", admin, async (req, res) => {
    try {
      const { rowCount } = await pool.query(`UPDATE html_files SET access_level = 'free' WHERE access_level <> 'free'`);
      logger.info(`[admin-access] all free (${rowCount ?? 0} changed) by admin=${req.user!.id}`);
      res.json(await list());
    } catch (error) { failed(res, error); }
  });
}

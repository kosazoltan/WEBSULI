/** Előfizetés F8 (docs/specs/2026-12-27-elofizetes-f8-sajat-tananyag.md) — várólista: a lapok megnézése, a készítés indítása, átadás, elutasítás; csak admin. */
import { createHash, randomUUID } from "node:crypto";
import type { Express, RequestHandler, Response } from "express";
import type { Pool } from "pg";
import { z } from "zod";
import { logger } from "../lib/logger";
import { LESSON_PLACEHOLDER_HTML } from "../studio/pipeline-store";
import { RUN_FAILED, type OwnMaterialStore } from "./store";

type Production = { title: string; instructions: string; files: { name: string; kind: "image" | "pdf"; content: string }[] };
type Told = { ownerId: string; topic: string };
const reasonSchema = z.object({ reason: z.string().trim().min(5).max(500) }).strict();

export function registerOwnMaterialAdmin(app: Express, admin: RequestHandler, deps: {
  pool: Pick<Pool, "query">; materials: OwnMaterialStore;
  /** A meglévő gyártó indítása egy létező anyagba (`target`), háttérben. */
  start: (request: Production, adminId: string, target: { htmlFileId: string; baseline: string }, runId: string) => void;
  onClosed: (kind: "done" | "rejected", told: Told, reason?: string) => void;
}): void {
  const failed = (res: Response, error: unknown) => {
    logger.error(`[admin-own-materials] hiba: ${error instanceof Error ? error.name : "ismeretlen"}`);
    res.status(500).json({ message: "A művelet nem sikerült" });
  };
  const stale = (res: Response) => res.status(409).json({ message: "A kérés állapota közben megváltozott. Frissítsd az oldalt!" });

  app.get("/api/admin/own-materials", admin, async (_req, res) => {
    res.set("Cache-Control", "private, no-store");
    try { res.json(await deps.materials.list()); } catch (error) { failed(res, error); }
  });

  app.get("/api/admin/own-materials/:id/files/:fileId", admin, async (req, res) => {
    try {
      const file = await deps.materials.file(req.params.id!, req.params.fileId!);
      if (!file) return res.status(404).json({ message: "Nincs ilyen lap" });
      // A szülő fájlja: a böngésző nem értelmezheti másként, és nem futtathat belőle semmit.
      res.set({ "Cache-Control": "private, no-store", "Content-Type": file.mime, "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox",
        "Content-Disposition": `${file.mime === "image/jpeg" ? "inline" : "attachment"}; filename="lap.${file.mime === "image/jpeg" ? "jpg" : "pdf"}"` });
      res.send(file.bytes);
    } catch (error) { failed(res, error); }
  });

  app.post("/api/admin/own-materials/:id/start", admin, async (req, res) => {
    const id = req.params.id!, adminId = req.user!.id, runId = randomUUID();
    try {
      // Egy utasítás: a kérés foglalása és az üres CSALÁDI anyag együtt jön létre. Megállt gyártás ugyanabba az anyagba indul újra.
      const { rows } = await deps.pool.query<{ htmlFileId: string; grade: number; subject: string; topic: string; note: string }>(
        `WITH picked AS (
           SELECT r.* FROM own_material_requests r LEFT JOIN one_step_runs run ON run.id = r.run_id
            WHERE r.id = $1 AND (r.status = 'waiting' OR (r.status = 'working' AND ${RUN_FAILED}
              AND NOT EXISTS (SELECT 1 FROM lessons l WHERE l.html_file_id = r.html_file_id AND l.published_at IS NOT NULL))) FOR UPDATE OF r),
         shell AS (
           INSERT INTO html_files (title, content, description, classroom, content_type, access_level, family_id, user_id)
           SELECT topic, $2, NULL, grade, 'html', 'free', family_id, $3 FROM picked WHERE html_file_id IS NULL RETURNING id)
         UPDATE own_material_requests r SET status = 'working', run_id = $4, run_started_at = now(), handled_by = $3, html_file_id = coalesce(p.html_file_id, (SELECT id FROM shell))
           FROM picked p WHERE r.id = p.id RETURNING r.html_file_id AS "htmlFileId", r.grade, r.subject, r.topic, r.note`, [id, LESSON_PLACEHOLDER_HTML, adminId, runId]);
      const request = rows[0];
      if (!request) return stale(res);
      const files = (await deps.materials.filesOf(id)).map((f, i) => ({ name: `lap-${i + 1}.${f.mime === "image/jpeg" ? "jpg" : "pdf"}`, kind: f.mime === "image/jpeg" ? "image" as const : "pdf" as const, content: `data:${f.mime};base64,${f.bytes.toString("base64")}` }));
      deps.start({
        title: request.topic, files,
        instructions: `${request.grade}. osztályos tananyag. Tantárgy: ${request.subject}. Téma: ${request.topic}.${request.note ? `\nA szülő megjegyzése: ${request.note}` : ""}`,
      }, adminId, { htmlFileId: request.htmlFileId, baseline: createHash("sha256").update(LESSON_PLACEHOLDER_HTML).digest("hex") }, runId);
      logger.info(`[admin-own-materials] készítés indítva: ${id} by admin=${adminId}`);
      res.status(202).json(await deps.materials.list());
    } catch (error) { failed(res, error); }
  });

  app.post("/api/admin/own-materials/:id/deliver", admin, async (req, res) => {
    try {
      const told = await deps.materials.deliver(req.params.id!, req.user!.id, new Date());
      if (!told) return stale(res);
      logger.info(`[admin-own-materials] átadva: ${req.params.id} by admin=${req.user!.id}`);
      deps.onClosed("done", told);
      res.json(await deps.materials.list());
    } catch (error) { failed(res, error); }
  });

  app.post("/api/admin/own-materials/:id/reject", admin, async (req, res) => {
    const parsed = reasonSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Írd meg az elutasítás okát (5–500 karakter)! A szülő ezt a szöveget látja." });
    try {
      const told = await deps.materials.reject(req.params.id!, req.user!.id, parsed.data.reason, new Date());
      if (!told) return stale(res);
      logger.info(`[admin-own-materials] elutasítva: ${req.params.id} by admin=${req.user!.id}`);
      deps.onClosed("rejected", told, parsed.data.reason);
      res.json(await deps.materials.list());
    } catch (error) { failed(res, error); }
  });
}

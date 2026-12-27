/** Előfizetés F6 (docs/specs/2026-12-27-elofizetes-f6-szamlazas.md) — számlák és sztornók listája, a vevő adatainak javítása, újraindítás; csak admin. */
import type { Express, RequestHandler, Response } from "express";
import { logger } from "../lib/logger";
import type { CorrectResult, DocumentStore } from "./documents";
import { addressSchema } from "./routes";

export function registerDocumentAdmin(app: Express, admin: RequestHandler, deps: { store: DocumentStore; ready: () => boolean; run: () => Promise<void> }): void {
  const failed = (res: Response, error: unknown) => {
    logger.error(`[admin-documents] hiba: ${error instanceof Error ? error.name : "ismeretlen"}`);
    res.status(500).json({ message: "A művelet nem sikerült" });
  };
  const list = async () => ({ ready: deps.ready(), documents: await deps.store.list() });
  async function reply(res: Response, id: string, adminId: string, what: string, result: CorrectResult) {
    if (result === "NOT_FOUND") return res.status(404).json({ message: "Nincs ilyen bizonylat" });
    if (result === "ISSUED") return res.status(409).json({ message: "Ez a bizonylat már elkészült, nem módosítható" });
    logger.info(`[admin-documents] ${what}: ${id} by admin=${adminId}`);
    await deps.run();
    return res.json(await list());
  }

  app.get("/api/admin/billing-documents", admin, async (_req, res) => {
    res.set("Cache-Control", "private, no-store");
    try { res.json(await list()); } catch (error) { failed(res, error); }
  });

  app.post("/api/admin/billing-documents/:id/retry", admin, async (req, res) => {
    try { await reply(res, req.params.id!, req.user!.id, "újraindítva", await deps.store.retry(req.params.id!, req.user!.id, new Date())); } catch (error) { failed(res, error); }
  });

  app.put("/api/admin/billing-documents/:id/buyer", admin, async (req, res) => {
    const buyer = addressSchema.safeParse(req.body);
    if (!buyer.success) return res.status(400).json({ message: "Nézd át az adatokat! Az irányítószám négy számjegy." });
    try { await reply(res, req.params.id!, req.user!.id, "vevő javítva", await deps.store.correct(req.params.id!, req.user!.id, { ...buyer.data, country: "HU" }, new Date())); } catch (error) { failed(res, error); }
  });
}

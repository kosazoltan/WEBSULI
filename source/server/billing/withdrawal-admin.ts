/** Előfizetés F7 (docs/specs/2026-12-26-elofizetes-f7-elallas.md) — az elállások listája és a visszatérítés jóváhagyása; csak admin. */
import type { Express, RequestHandler, Response } from "express";
import { logger } from "../lib/logger";
import type { BillingService } from "./service";
import type { WithdrawalStore } from "./withdrawals";

export function registerWithdrawalAdmin(app: Express, admin: RequestHandler, deps: { store: WithdrawalStore; service: () => BillingService | null }): void {
  const failed = (res: Response, error: unknown) => {
    logger.error(`[admin-withdrawals] hiba: ${error instanceof Error ? error.name : "ismeretlen"}`);
    res.status(500).json({ message: "A művelet nem sikerült" });
  };

  app.get("/api/admin/withdrawals", admin, async (_req, res) => {
    res.set("Cache-Control", "private, no-store");
    try { res.json(await deps.store.list()); } catch (error) { failed(res, error); }
  });

  app.post("/api/admin/withdrawals/:id/approve", admin, async (req, res) => {
    const id = req.params.id!;
    try {
      const service = deps.service();
      if (!service) return res.status(503).json({ message: "A Stripe nincs bekötve, ezért most nem indítható visszatérítés." });
      const result = await deps.store.approve(id, req.user!.id, new Date());
      if (result === "NOT_FOUND") return res.status(404).json({ message: "Nincs ilyen elállás" });
      if (result === "ALREADY") return res.status(409).json({ message: "Ezt a visszatérítést már jóváhagyták" });
      logger.info(`[admin-withdrawals] jóváhagyva: ${id} by admin=${req.user!.id}`);
      await service.withdrawals.run(id);
      res.json(await deps.store.list());
    } catch (error) { failed(res, error); }
  });
}

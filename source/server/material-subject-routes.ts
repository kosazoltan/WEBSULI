/**
 * ADMIN-TARGY-FELULIRAS (docs/specs/2026-12-07-admin-targy-feluliras.md): `PUT /api/html-files/:id/subject` — the admin sets the
 * card subject (catalog key or „Egyéb”) or returns it to automatic (null). Admin-only (`guard` = `isAuthenticatedAdmin`), under
 * the global CSRF protection, zod-validated; the save empties the list cache (the same `invalidateHtmlFilesCache` as PATCH) and
 * writes an audit line (material, old → new, admin). Dependencies are injected so the route is tested with the real guard.
 */
import type { Express, RequestHandler } from "express";
import { subjectOverrideBodySchema } from "../shared/subject-override";
import { MATERIAL_ID_PATTERN } from "./material-classroom";
import type { SubjectOverrideChange } from "./material-subject";
import { logger } from "./lib/logger";

export type MaterialSubjectRouteDeps = {
  guard: RequestHandler;
  save: (id: string, value: string | null, userId: string) => Promise<SubjectOverrideChange | null>;
  invalidateFiles: () => Promise<void>;
  audit?: (line: string) => void;
};

const label = (v: string | null) => v ?? "auto";

export function registerMaterialSubjectRoutes(app: Express, deps: MaterialSubjectRouteDeps): void {
  const audit = deps.audit ?? ((line: string) => logger.info(line));
  app.put("/api/html-files/:id/subject", deps.guard, async (req, res) => {
    const id = req.params.id;
    if (!MATERIAL_ID_PATTERN.test(id)) return res.status(400).json({ message: "Érvénytelen anyag-azonosító" });
    const parsed = subjectOverrideBodySchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Ismeretlen tantárgy" });
    const value = parsed.data.subjectOverride;
    // Defence in depth: the guard already demands an admin; never write without a known actor.
    const userId = (req.user as { id?: string } | undefined)?.id;
    if (!userId) return res.status(401).json({ message: "Unauthorized" });
    try {
      const change = await deps.save(id, value, userId);
      if (!change) return res.status(404).json({ message: "Nincs ilyen tananyag" });
      audit(`[admin-subject] material=${id} subject ${label(change.before)} -> ${label(change.after)} by admin=${userId}`);
      await deps.invalidateFiles();
      res.json({ id, subjectOverride: value });
    } catch (error) {
      logger.error("[admin-subject] a tantárgy mentése nem sikerült:", error);
      res.status(500).json({ message: "A mentés nem sikerült" });
    }
  });
}

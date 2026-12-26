/**
 * Előfizetés F1 (docs/specs/2026-12-26-elofizetes-f1-tartalomzar.md) — ki nyithat meg fizetős tananyagot. Kikapcsolt zárnál egyik függvény
 * sem olvas adatbázist. A hiba továbbmegy a hívóhoz: a fizetős tartalom hiba esetén sem nyílik ki.
 */
import { eq } from "drizzle-orm";
import type { Request, RequestHandler } from "express";
import { BILLING_LAUNCH_BLOCKERS, entitlementOf } from "@shared/billing";
import { htmlFiles, lessons } from "@shared/schema";
import { db, dbPool } from "../db";
import { resolveLearner } from "../learners";
import { isAdminUser } from "../lib/admin-access";
import { asyncRoute } from "../lib/async-route";
import { getPlayerSessionId } from "../player/session";
import { createBillingStore } from "./store";

/** Élesben bármely nyitott indulási akadály (shared/billing.ts) mellett a kapcsoló hatástalan. */
export function contentPaywallEnabled(env: NodeJS.ProcessEnv = process.env, blockers: readonly string[] = BILLING_LAUNCH_BLOCKERS): boolean {
  if (!["on", "1", "true"].includes((env.CONTENT_PAYWALL ?? "").trim().toLowerCase())) return false;
  return env.NODE_ENV !== "production" || blockers.length === 0;
}

const billing = createBillingStore(dbPool);

/** Admin; az admin által felvett tanuló; előfizető szülő; előfizető család gyereke. */
export async function mayOpenPaid(req: Request, now: Date = new Date()): Promise<boolean> {
  if (isAdminUser(req.user as Parameters<typeof isAdminUser>[0])) return true;
  const parentId = getPlayerSessionId(req);
  if (parentId && entitlementOf(await billing.liveSubscriptionOf(parentId), now).tier !== "none") return true;
  const learner = await resolveLearner(req.get("x-learner-token"));
  if (!learner) return false;
  const access = await billing.accessOfLearner(learner.id);
  return access !== null && (!access.familyManaged || entitlementOf(access.subscription, now).tier !== "none");
}

/** Csak ingyenes tartalom mehet-e a hívónak (kérdésbank, kvízek). */
export const freeContentOnly = async (req: Request): Promise<boolean> => contentPaywallEnabled() && !(await mayOpenPaid(req));

export const SUBSCRIPTION_REQUIRED = { message: "Ez a tananyag előfizetéssel nyitható meg.", code: "SUBSCRIPTION_REQUIRED" } as const;

/** A lecke végpontjainak őre. Az anyag nélküli lecke besorolása ismeretlen, ezért fizetősnek számít; a nem létezőről a kezelő dönt. */
export function requireLessonAccess(param: string, by: "lesson" | "file" = "lesson"): RequestHandler {
  return asyncRoute(async (req, res, next) => {
    if (!contentPaywallEnabled()) return next();
    const id = req.params[param]!;
    const [row] = by === "file"
      ? await db.select({ level: htmlFiles.accessLevel }).from(htmlFiles).where(eq(htmlFiles.id, id)).limit(1)
      : await db.select({ level: htmlFiles.accessLevel }).from(lessons).leftJoin(htmlFiles, eq(lessons.htmlFileId, htmlFiles.id)).where(eq(lessons.id, id)).limit(1);
    if (!row || row.level === "free") return next();
    res.setHeader("Cache-Control", "private, no-store");
    if (await mayOpenPaid(req)) return next();
    res.status(402).json(SUBSCRIPTION_REQUIRED);
  });
}

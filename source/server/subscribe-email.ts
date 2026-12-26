import type { RequestHandler } from "express";
import { logger } from "./lib/logger";
import { maskEmail } from "./lib/mask-email";

export type SubscribeEmailDeps = {
  /** Throws on a duplicate address (`storage.addExtraEmail`). */
  addExtraEmail(email: string, classrooms: number[], addedBy: null): Promise<unknown>;
  /** SEC-06b (server/subscribe-confirm.ts): bekapcsolva a cím csak a levélben kapott linkkel iratkozik fel; addig semmi nem tárolódik. */
  confirmation?: { enabled(): boolean; request(s: { email: string; classrooms: number[] }): boolean };
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SUCCESS = { success: true, message: "Sikeresen feliratkoztál az email értesítésekre" } as const;
const PENDING = { success: true, pending: true, message: "Megerősítő levelet küldtünk. Kattints benne a gombra, és kész a feliratkozás!" } as const;
const isDuplicate = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes("duplicate") || message.includes("unique");
};

/**
 * PUBLIC `POST /api/subscribe-email` (no authentication; CSRF + subscription limiter in front of it).
 * SEC-06 (docs/specs/2026-12-02-sec-06-feliratkozas.md): an already subscribed address gets the SAME answer as a new one —
 * the former 400 "already subscribed" let anyone test whether an address is on the list. The existing row is unchanged.
 */
export function createSubscribeEmailHandler(deps: SubscribeEmailDeps): RequestHandler {
  return async (req, res) => {
    const { email, classrooms } = (req.body ?? {}) as { email?: unknown; classrooms?: unknown };
    if (!email || typeof email !== "string") return res.status(400).json({ message: "Email cím megadása kötelező" });
    if (!Array.isArray(classrooms) || classrooms.length === 0) {
      return res.status(400).json({ message: "Legalább egy osztály kiválasztása kötelező" });
    }
    // 0 = Programming, 1–12 = grades
    if (!classrooms.every((c: unknown) => typeof c === "number" && Number.isInteger(c) && c >= 0 && c <= 12)) {
      return res.status(400).json({ message: "Minden osztálynak 0 és 12 között kell lennie" });
    }
    const address = email.trim();
    if (!EMAIL_RE.test(address)) return res.status(400).json({ message: "Érvénytelen email cím formátum" });
    if (deps.confirmation?.enabled()) {
      return deps.confirmation.request({ email: address, classrooms: classrooms as number[] }) ? res.json(PENDING)
        : res.status(503).json({ message: "A feliratkozás most nem érhető el. Próbáld újra később." });
    }
    try {
      await deps.addExtraEmail(address, classrooms as number[], null);
      logger.info(`[EMAIL SUBSCRIBE] Public subscription: ${maskEmail(address)}`);
    } catch (error: unknown) {
      if (!isDuplicate(error)) {
        logger.error("Error subscribing email:", error);
        return res.status(500).json({ message: "Nem sikerült feliratkozni. Próbáld újra később." });
      }
      logger.info(`[EMAIL SUBSCRIBE] Already subscribed (same answer as new): ${maskEmail(address)}`);
    }
    return res.json(SUCCESS);
  };
}

/**
 * SEC-06b (docs/specs/2026-12-26-potlas-nyitott-hibak.md, H11): kétlépcsős feliratkozás. A megerősítésig SEMMI nem tárolódik — a cím, az
 * osztályok és a lejárat az aláírt linkben utazik (a `#` után, amelyet a böngésző nem küld el a szervernek). Alapból KI.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import type { RequestHandler } from "express";
import { logger } from "./lib/logger";
import { learnerLinkSecret } from "./lib/learner-token";
import { maskEmail } from "./lib/mask-email";
import { ViewDedup } from "./lib/view-dedup";
import { playerLinkBaseUrl } from "./player/email-template";

export const SUBSCRIBE_LINK_TTL_MS = 48 * 60 * 60_000;
const MAIL_COOLDOWN_MS = 10 * 60_000;
export type Subscription = { email: string; classrooms: number[] };
export type ConfirmMail = { subject: string; html: string; text: string };

export const subscribeConfirmEnabled = (env: NodeJS.ProcessEnv = process.env): boolean => ["on", "1", "true"].includes((env.SUBSCRIBE_CONFIRM ?? "").trim().toLowerCase());

const signature = (payload: string, secret: string) => createHmac("sha256", secret).update(`subscribe-confirm|${payload}`).digest();

export function signSubscription(s: Subscription, secret: string, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify([s.email, s.classrooms, now + SUBSCRIBE_LINK_TTL_MS])).toString("base64url");
  return `${payload}.${signature(payload, secret).toString("base64url")}`;
}

export function readSubscription(token: unknown, secret: string, now = Date.now()): Subscription | null {
  if (typeof token !== "string" || token.length > 1000) return null;
  const [payload, sig, ...rest] = token.split(".");
  if (!payload || !sig || rest.length) return null;
  const given = Buffer.from(sig, "base64url"), expected = signature(payload, secret);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const [email, classrooms, expires] = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as [string, number[], number];
  return expires > now ? { email, classrooms } : null;
}

export function buildConfirmMail(link: string): ConfirmMail {
  return {
    subject: "Erősítsd meg a feliratkozásodat – WebSuli",
    text: `Szia!\n\nEzzel a címmel értesítést kértek a WebSuli új tananyagairól. Ha te voltál, erősítsd meg itt (48 óráig él):\n${link}\n\nHa nem te kérted, nincs teendőd: megerősítés nélkül nem írunk többet, és a címedet nem tároljuk.\n`,
    html: `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#222"><p>Szia!</p><p>Ezzel a címmel értesítést kértek a WebSuli új tananyagairól. Ha te voltál, erősítsd meg:</p>`
      + `<p><a href="${link}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#226493;color:#fff;text-decoration:none;font-weight:bold">Feliratkozás megerősítése</a></p>`
      + `<p style="color:#555;font-size:14px">A link 48 óráig él. Ha nem te kérted, nincs teendőd: megerősítés nélkül nem írunk többet, és a címedet nem tároljuk.</p></div>`,
  };
}

export type ConfirmDeps = {
  /** Aktív feliratkozó-e már (neki nem megy levél, de a válasz ugyanaz). */
  isSubscribed(email: string): Promise<boolean>;
  subscribe(s: Subscription): Promise<unknown>;
  send(to: string, mail: ConfirmMail): Promise<unknown>;
  mailReady(): boolean;
  secret?: () => string | null;
  baseUrl?: () => string | null;
  now?: () => number;
};

export function createSubscribeConfirm(deps: ConfirmDeps) {
  const secret = deps.secret ?? learnerLinkSecret, baseUrl = deps.baseUrl ?? playerLinkBaseUrl, now = deps.now ?? Date.now;
  const cooldown = new ViewDedup(MAIL_COOLDOWN_MS, 5000);
  return {
    /** Elindítja a megerősítést. false: a levélküldés nincs beállítva. A cím ismertségéről a hívó semmit nem tud meg (háttérben fut). */
    request(s: Subscription): boolean {
      const key = secret(), base = baseUrl();
      if (!key || !base || !deps.mailReady()) return false;
      const address = s.email.toLowerCase();
      void (async () => {
        if (await deps.isSubscribed(s.email) || !cooldown.shouldRecord(address)) return;
        try { await deps.send(s.email, buildConfirmMail(`${base}/feliratkozas#t=${signSubscription(s, key, now())}`)); }
        catch (error) { cooldown.forget(address); throw error; }
        logger.info(`[EMAIL SUBSCRIBE] megerősítő levél elküldve: ${maskEmail(s.email)}`);
      })().catch((error: unknown) => logger.error(`[EMAIL SUBSCRIBE] a megerősítő levél nem ment el: ${error instanceof Error ? error.name : "ismeretlen hiba"}`));
      return true;
    },
    /** PUBLIC `POST /api/subscribe-email/confirm` { token } — a cím birtokosa a levélben kapott linkkel iratkozik fel. */
    confirm: (async (req, res) => {
      res.setHeader("Cache-Control", "no-store");
      const key = secret();
      const s = key ? readSubscription((req.body as { token?: unknown } | undefined)?.token, key, now()) : null;
      if (!s) return res.status(400).json({ message: "Ez a megerősítő link hibás vagy lejárt. Iratkozz fel újra!" });
      try { await deps.subscribe(s); } catch (error) {
        logger.error(`[EMAIL SUBSCRIBE] a megerősítés nem íródott: ${error instanceof Error ? error.name : "ismeretlen hiba"}`);
        return res.status(500).json({ message: "Nem sikerült feliratkozni. Próbáld újra később." });
      }
      return res.json({ success: true });
    }) satisfies RequestHandler,
  };
}

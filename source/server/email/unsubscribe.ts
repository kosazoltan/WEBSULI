/**
 * Leiratkozás az értesítő levelekről (docs/specs/2026-12-27-leiratkozas.md). A kapcsoló a meglévő három jelző — ugyanaz, amelyet a
 * visszapattanás és a spam-panasz is átállít (server/email/resend-webhook.ts). A link a címet titkosítva viszi, nem jár le, és ugyanarra a
 * címre mindig ugyanaz (az ismételt küldés idempotencia-kulcsa azonos levéltörzset vár). A GET soha nem iratkoztat le.
 */
import { createCipheriv, createDecipheriv, createHmac } from "node:crypto";
import type { Express, RequestHandler } from "express";
import { sql, type SQL } from "drizzle-orm";
import { PROVIDER } from "@shared/legal";
import { logger } from "../lib/logger";
import { learnerLinkSecret } from "../lib/learner-token";
import { resolveAppBaseUrl } from "../resend";

export const UNSUBSCRIBE_PATH = "/api/email/unsubscribe";
export const UNSUBSCRIBE_PAGE = "/leiratkozas";
const normalize = (email: string) => email.trim().toLowerCase();
const derive = (secret: string, what: string) => createHmac("sha256", secret).update(`unsubscribe|${what}`).digest();

export function unsubscribeToken(email: string, secret: string): string {
  const address = normalize(email);
  const iv = derive(secret, `iv|${address}`).subarray(0, 12);
  const cipher = createCipheriv("aes-256-gcm", derive(secret, "key"), iv);
  const body = Buffer.concat([cipher.update(address, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

export function readUnsubscribeToken(token: unknown, secret: string): string | null {
  if (typeof token !== "string" || token.length > 600 || !/^[\w-]+$/.test(token)) return null;
  const raw = Buffer.from(token, "base64url");
  if (raw.length < 29) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", derive(secret, "key"), raw.subarray(0, 12), { authTagLength: 16 });
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
  } catch { return null; }
}

/** A levél a leiratkozó sorral és a levelezők saját „Leiratkozás” gombját bekapcsoló fejlécekkel (RFC 8058). */
export function withUnsubscribe(email: string, html: string, env: { secret?: string | null; baseUrl?: string; learner?: boolean } = {}): { html: string; headers?: Record<string, string> } {
  const secret = env.secret === undefined ? learnerLinkSecret() : env.secret, base = env.baseUrl ?? resolveAppBaseUrl();
  const token = secret && !env.learner ? unsubscribeToken(email, secret) : null;
  const how = token ? `<a href="${base}${UNSUBSCRIBE_PAGE}#t=${token}" style="color:#475569">Leiratkozás</a>` : `Írj nekünk: ${PROVIDER.email}`;
  const text = env.learner ? `A leveleket a szülő kérésére állítjuk le: ${PROVIDER.email}` : `Nem kérsz több értesítést a WebSulitól? ${how}`;
  const line = `<p style="font-family:Arial,sans-serif;font-size:13px;line-height:1.5;color:#475569;text-align:center;margin:16px 0">${text}</p>`;
  const end = html.lastIndexOf("</body>");
  return {
    html: end < 0 ? html + line : html.slice(0, end) + line + html.slice(end),
    ...(token ? { headers: { "List-Unsubscribe": `<${base}${UNSUBSCRIBE_PATH}?t=${token}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } } : {}),
  };
}

/**
 * Az értesítő a küldéshez. A név szerint felvett tanuló levelében nincs link: a gyerek ne állíthassa le a tanulását, a szülő kérheti
 * (a tulajdonos döntése, 2026-10-18 és 2026-12-27). Ha a lista nem olvasható, szintén a postacímes sor megy.
 */
export async function noticeMail(email: string, html: string): Promise<{ html: string; headers?: Record<string, string> }> {
  let learner = true;
  try {
    const { db } = await import("../db");
    learner = (await db.execute(sql`SELECT 1 FROM extra_email_addresses WHERE lower(email) = ${normalize(email)} AND is_active
      AND (learner_id IS NOT NULL OR btrim(coalesce(student_name, '')) <> '') LIMIT 1`)).rows.length > 0;
  } catch (error) { logger.warn(`[UNSUBSCRIBE] a címlista nem olvasható, a levél link nélkül megy: ${error instanceof Error ? error.name : "ismeretlen hiba"}`); }
  return withUnsubscribe(email, html, { learner });
}

/** Minden értesítő kikapcsolása erre a címre. A szülő a Családom oldalon, a feliratkozó megerősített feliratkozással kapcsolhatja vissza. */
export async function switchOffMail(tx: { execute(query: SQL): Promise<unknown> }, address: string): Promise<void> {
  const email = normalize(address);
  await tx.execute(sql`UPDATE email_subscriptions SET is_subscribed = false, updated_at = now() WHERE lower(email) = ${email} AND is_subscribed`);
  await tx.execute(sql`UPDATE extra_email_addresses SET is_active = false, updated_at = now() WHERE lower(email) = ${email} AND is_active`);
  await tx.execute(sql`UPDATE families SET result_emails = false FROM player_accounts p WHERE p.id = families.owner_account_id AND p.email = ${email} AND families.result_emails`);
}

/** Az admin kézi küldése és felvétele előtt: ez a cím leiratkozott-e (vagy a levelezője letiltotta). */
export async function mailSwitchedOff(address: string): Promise<boolean> {
  const { db } = await import("../db");
  const email = normalize(address);
  const { rows } = await db.execute<{ off: boolean }>(sql`SELECT EXISTS (SELECT 1 FROM extra_email_addresses WHERE lower(email) = ${email} AND NOT is_active)
    OR (EXISTS (SELECT 1 FROM email_subscriptions WHERE lower(email) = ${email} AND NOT is_subscribed)
        AND NOT EXISTS (SELECT 1 FROM extra_email_addresses WHERE lower(email) = ${email} AND is_active)) AS off`);
  return rows[0]?.off === true;
}

export type UnsubscribeDeps = { switchOff(email: string): Promise<void>; secret?: () => string | null };
const dbDeps: UnsubscribeDeps = {
  async switchOff(email) { const { db } = await import("../db"); await db.transaction((tx) => switchOffMail(tx, email)); },
};

/** `POST` { token } (a mi oldalunk) vagy `?t=` (a levelező gombja, RFC 8058): munkamenet és CSRF-token nélkül, a titkosított link a jogosultság. */
export function unsubscribeHandler(deps: UnsubscribeDeps = dbDeps): RequestHandler {
  return async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const secret = (deps.secret ?? learnerLinkSecret)();
    const email = secret ? readUnsubscribeToken((req.body as { token?: unknown } | undefined)?.token ?? req.query.t, secret) : null;
    if (!email) return res.status(400).json({ message: "Ez a leiratkozó link hibás." });
    try { await deps.switchOff(email); } catch (error) {
      logger.error(`[UNSUBSCRIBE] nem íródott: ${error instanceof Error ? error.name : "ismeretlen hiba"}`);
      return res.status(500).json({ message: "Most nem sikerült leiratkozni. Próbáld újra később!" });
    }
    logger.info("[UNSUBSCRIBE] egy cím leiratkozott");
    return res.json({ success: true });
  };
}

export function registerUnsubscribe(app: Express, deps?: UnsubscribeDeps): void {
  app.post("/api/email/unsubscribe", unsubscribeHandler(deps));
  // Aki a fejléc címét böngészőben nyitja meg, a gombos oldalra jut: megnyitástól (link-ellenőrzőtől) senki nem iratkozik le.
  app.get("/api/email/unsubscribe", (req, res) => {
    const token = typeof req.query.t === "string" && /^[\w-]{1,600}$/.test(req.query.t) ? req.query.t : "";
    res.setHeader("Cache-Control", "no-store");
    res.redirect(302, `${resolveAppBaseUrl()}${UNSUBSCRIBE_PAGE}#t=${token}`);
  });
}

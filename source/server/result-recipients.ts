/**
 * Ki kapja a tanuló eredménylevelét (docs/specs/2026-12-26-elofizetes-s2d-szuloi-level.md). Az adatból dönt, nem a kapcsolóból: családi
 * gyereknél csak a szülő, mindenki másnál az ADMIN_EMAILS listája. Adatbázishibánál DOB — a gyerek eredménye tartalékként sem mehet az adminhoz.
 */
import { sql } from "drizzle-orm";
import { db } from "./db";
import { resolveAdminRecipients } from "./lib/material-result";
import { FRONTEND_FAMILY_PATH } from "@shared/family";
import { resolveAppBaseUrl } from "./resend";

/** `key`: a kézbesítés tárolt nyoma — szülőnél a fiók azonosítója, hogy a cím a fiók törlése után ne maradjon meg. */
export type ResultRecipient = { to: string; key: string };
export type ResultRecipients = { recipients: ResultRecipient[]; family: boolean };

const admins = (): ResultRecipients => ({
  family: false,
  recipients: resolveAdminRecipients({ ADMIN_EMAILS: process.env.ADMIN_EMAILS, ADMIN_EMAIL: process.env.ADMIN_EMAIL }).map((to) => ({ to, key: to })),
});

export async function resultRecipientsFor(learnerId: string | null | undefined): Promise<ResultRecipients> {
  if (!learnerId) return admins();
  const [row] = (await db.execute<{ family_managed: boolean; owner: string | null; email: string | null; send: boolean | null }>(sql`
    SELECT l.family_managed, p.id AS owner, p.email, (f.result_emails AND p.banned_at IS NULL AND p.email_verified_at IS NOT NULL) AS send
      FROM learners l LEFT JOIN family_children c ON c.learner_id = l.id LEFT JOIN families f ON f.id = c.family_id
      LEFT JOIN player_accounts p ON p.id = f.owner_account_id WHERE l.id = ${learnerId}`)).rows;
  // Tanulóprofilt csak a család töröl: a közben törölt gyerek eredménye sehova nem megy.
  if (row && !row.family_managed) return admins();
  return { family: true, recipients: row?.send && row.owner && row.email ? [{ to: row.email, key: `family:${row.owner}` }] : [] };
}

/** A szülői levél alja: miért kapta, és hol kapcsolhatja ki. */
export const familyMailFooter = (): string =>
  `<p style="color:#555;font-size:13px">Azért kaptad ezt a levelet, mert a gyermeked a WebSuli családi fiókodban tanul. Kikapcsolhatod itt: <a href="${resolveAppBaseUrl()}${FRONTEND_FAMILY_PATH}">Családom</a>.</p>`;
/** Az `email_logs` sorában a szülő címe helyett. */
export const FAMILY_LOG_RECIPIENT = "csaladi-fiok";

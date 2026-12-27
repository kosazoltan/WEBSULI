import { Resend } from 'resend';
import { storage } from './storage';
import { sanitizeText } from './utils/sanitize';
import { logger } from "./lib/logger";
import { checkResendSender } from "./lib/resend-sender";
import { maskEmail } from "./lib/mask-email";
import { noticeMail } from "./email/unsubscribe";

let resendClient: Resend | null = null;
let fromEmail: string = '';

export function resolveAppBaseUrl(): string {
  const frontend = process.env.FRONTEND_URL?.trim();
  if (frontend) {
    return frontend.replace(/\/+$/, '');
  }

  const base = process.env.BASE_URL?.trim();
  if (base) {
    return base.replace(/\/+$/, '');
  }

  const customDomain = process.env.CUSTOM_DOMAIN?.trim();
  if (customDomain) {
    return `https://${customDomain.replace(/^https?:\/\//, '').replace(/\/+$/, '')}`;
  }

  return 'https://websuli.vip';
}

export function isResendConfigured(): { ok: boolean; reason?: string; fromEmail?: string } {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    return { ok: false, reason: 'RESEND_API_KEY hiányzik' };
  }

  const configuredFrom = (process.env.RESEND_FROM_EMAIL || '').trim();
  if (!configuredFrom) {
    return {
      ok: false,
      reason: 'RESEND_FROM_EMAIL hiányzik (pl. WEBSULI <noreply@websuli.vip>)',
    };
  }

  // The resend.dev sandbox sender only delivers to the account owner — treat it as misconfigured.
  const sender = checkResendSender(configuredFrom);
  if (!sender.ok) {
    return { ok: false, reason: sender.reason };
  }

  return { ok: true, fromEmail: configuredFrom };
}

function getResendClient() {
  if (resendClient) {
    return { client: resendClient, fromEmail };
  }

  const apiKey = process.env.RESEND_API_KEY;
  
  if (!apiKey) {
    throw new Error('RESEND_API_KEY environment variable is not set');
  }

  // Explicit "from" address is required so production deliveries are reliable.
  const configuredFrom = (process.env.RESEND_FROM_EMAIL || '').trim();
  if (!configuredFrom) {
    throw new Error('RESEND_FROM_EMAIL environment variable is not set');
  }
  const sender = checkResendSender(configuredFrom);
  if (!sender.ok) {
    throw new Error(sender.reason);
  }

  // Cache the client only after the config validated, so a bad config is never memoized.
  fromEmail = configuredFrom;
  resendClient = new Resend(apiKey);

  logger.info('[RESEND] Client initialized, from:', fromEmail);
  
  return { client: resendClient, fromEmail };
}

export async function sendNewMaterialNotification(
  recipientEmail: string,
  recipientName: string,
  materialTitle: string,
  materialDescription: string | null,
  fileId: string
) {
  try {
    const { client, fromEmail } = getResendClient();
    
    const baseUrl = resolveAppBaseUrl();
    
    // XSS Protection: Sanitize all user-generated content
    const safeRecipientName = sanitizeText(recipientName);
    const safeMaterialTitle = sanitizeText(materialTitle);
    const safeMaterialDescription = materialDescription ? sanitizeText(materialDescription) : '';
    const safeFileId = sanitizeText(fileId);
    
    const htmlContent = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8">
          <style>
            body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
            .container { max-width: 600px; margin: 0 auto; padding: 20px; }
            .header { background-color: #2563eb; color: white; padding: 20px; text-align: center; }
            .content { background-color: #f9fafb; padding: 30px; }
            .material-title { font-size: 20px; font-weight: bold; color: #1e40af; margin: 15px 0; }
            .material-description { color: #6b7280; margin: 10px 0; }
            .footer { text-align: center; padding: 20px; color: #9ca3af; font-size: 12px; }
            .button { display: inline-block; background-color: #2563eb; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; margin: 20px 0; }
          </style>
        </head>
        <body>
          <div class="container">
            <div class="header">
              <h1>Új Tananyag Elérhető</h1>
            </div>
            <div class="content">
              <p>Kedves ${safeRecipientName}!</p>
              <p>Örömmel értesítünk, hogy egy új tananyag került feltöltésre az <strong>Anyagok Profiknak</strong> platformra.</p>
              
              <div class="material-title">${safeMaterialTitle}</div>
              ${safeMaterialDescription ? `<div class="material-description">${safeMaterialDescription}</div>` : ''}
              
              <p>Kattints az alábbi linkre a tananyag közvetlen megtekintéséhez:</p>
              <a href="${baseUrl}/preview/${safeFileId}" class="button">
                Tananyag Megtekintése
              </a>
              
              <p style="margin-top: 15px; font-size: 14px;">
                <strong>Közvetlen link:</strong> <a href="${baseUrl}/preview/${safeFileId}">${baseUrl}/preview/${safeFileId}</a><br>
                <strong>Új anyag:</strong> ${safeMaterialTitle}<br>
                ${safeMaterialDescription ? `<em style="color: #6b7280;">${safeMaterialDescription}</em>` : ''}
              </p>
            </div>
            <div class="footer">
              <p>Ez egy automatikus értesítés az Anyagok Profiknak platformról.</p>
            </div>
          </div>
        </body>
      </html>
    `;

    logger.info(`[RESEND] Email küldése: ${maskEmail(recipientEmail)} részére (${materialTitle})`);
    
    const result = await client.emails.send({
      from: fromEmail,
      to: [recipientEmail],
      subject: `Új Tananyag: ${safeMaterialTitle}`,
      ...(await noticeMail(recipientEmail, htmlContent)),
    });

    // Check if the result contains an error
    if (result && 'error' in result && result.error) {
      logger.error('[RESEND] Email küldési hiba:', maskEmail(recipientEmail), 'error:', result.error);
      
      // Log failed email to database
      await storage.createEmailLog({
        htmlFileId: fileId,
        recipientEmail,
        status: 'failed',
        error: `Resend error: ${result.error.message || 'Unknown error'}`,
      });
      
      // Jelöljük, hogy már logoltuk — a catch blokk NE logolja újra (dupla email_logs sor).
      const err = new Error(`Resend error: ${result.error.message || 'Unknown error'}`) as Error & { alreadyLogged?: boolean };
      err.alreadyLogged = true;
      throw err;
    }

    logger.info('[RESEND] Email sikeresen elküldve:', maskEmail(recipientEmail), 'result:', result);
    
    // Log successful email to database. Resend already accepted the mail, so a log-write
    // failure must not fall into the catch below and be recorded as a failed delivery.
    try {
      await storage.createEmailLog({
        htmlFileId: fileId,
        recipientEmail,
        status: 'sent',
        resendId: result.data?.id,
      });
    } catch (logError) {
      logger.error('[RESEND] Email log mentési hiba (a levél elküldve):', logError);
    }

    return result;
  } catch (error: unknown) {
    const err = error instanceof Error ? error : new Error(String(error));
    logger.error('[RESEND] Email küldési hiba:', error);
    
    // Log failed email to database — kivéve ha a try-blokk már logolta
    // (result.error ág), különben dupla failed-sor keletkezne.
    const alreadyLogged = (err as Error & { alreadyLogged?: boolean }).alreadyLogged === true;
    if (!alreadyLogged) {
      try {
        await storage.createEmailLog({
          htmlFileId: fileId,
          recipientEmail,
          status: 'failed',
          error: err.message || 'Unknown error',
        });
      } catch (logError) {
        logger.error('[RESEND] Email log mentési hiba:', logError);
      }
    }
    
    throw error;
  }
}

// Admin notification email
export async function sendAdminNotification(
  subject: string,
  htmlBody: string,
  adminEmail?: string,
  /** Review #292: a tanulói levél címzettje és tárgya (név) nem kerül az alkalmazásnaplóba — a részletek az adatbázisban. */
  /** Review (2026-11-17): `idempotencyKey` — a szolgáltató ugyanazzal a kulccsal érkező ismételt küldést nem kézbesíti másodszor. */
  /** S2d: `logRecipient` — szülőnél ez kerül a cím helyett az `email_logs`-ba (a cím a fiók törlése után nem maradhat meg). */
  /** `notice`: szülőnek, gyereknek vagy feliratkozónak szóló értesítő — leiratkozó sorral és fejléccel megy (server/email/unsubscribe.ts). */
  opts: { quiet?: boolean; idempotencyKey?: string; logRecipient?: string; notice?: boolean } = {},
) {
  const recipientEmail = adminEmail || process.env.ADMIN_EMAIL || 'admin@websuli.org';
  // Admin mails (daily view summary, material results) are logged too, so the diagnostics
  // panel's failure alert sees them. A log-write error never changes the send outcome.
  const logOutcome = async (entry: { status: 'sent' | 'failed'; resendId?: string; error?: string }) => {
    try {
      await storage.createEmailLog({ htmlFileId: null, recipientEmail: opts.logRecipient ?? recipientEmail, ...entry });
    } catch (logError) {
      logger.error('[RESEND] Admin email log mentési hiba:', logError);
    }
  };

  let result: Awaited<ReturnType<Resend['emails']['send']>>;
  try {
    const { client, fromEmail } = getResendClient();

    if (opts.quiet) logger.info('[RESEND] Értesítés küldése (címzett és tárgy a naplóban elrejtve)');
    else logger.info(`[RESEND] Admin értesítés küldése: ${maskEmail(recipientEmail)} (${subject})`);

    result = await client.emails.send({
      from: fromEmail,
      to: [recipientEmail],
      subject: subject,
      ...(opts.notice ? await noticeMail(recipientEmail, htmlBody) : { html: htmlBody }),
    }, opts.idempotencyKey ? { idempotencyKey: opts.idempotencyKey } : undefined);

    if (result && 'error' in result && result.error) {
      const failure = new Error(`Resend error: ${result.error.message || 'Unknown error'}`);
      // Ugyanaz az idempotencia-kulcs más tartalommal: a szolgáltató ezzel a kulccsal 24 órán belül már küldött levelet.
      if (result.error.name === 'invalid_idempotent_request') failure.name = 'ResendIdempotencyConflict';
      throw failure;
    }
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    const safeMessage = message.replaceAll(recipientEmail, opts.quiet ? '[címzett]' : maskEmail(recipientEmail));
    logger.error('[RESEND] Admin értesítés küldési hiba:', safeMessage);
    await logOutcome({ status: 'failed', error: `admin: ${opts.logRecipient ? safeMessage : message}` });
    throw error;
  }

  if (opts.quiet) logger.info('[RESEND] Értesítés elküldve');
  else logger.info(`[RESEND] Admin értesítés sikeresen elküldve:`, result);
  await logOutcome({ status: 'sent', resendId: result.data?.id });
  return result;
}

/**
 * JM7a: a játékos belépő levele (kód + link). A címzett és a tartalom (kód, link) SOHA nem kerül a naplóba, és az
 * email_logs táblába sem (adattakarékosság: a cím csak a player_accounts / player_auth_codes sorban él).
 */
export const sendPlayerLoginEmail = (recipientEmail: string, mail: { subject: string; html: string; text: string }) => sendPrivateEmail(recipientEmail, mail, "Játékos belépő levél");

/** Levél, amelynek címzettje és tartalma sehol nem naplózódik (belépő levél, feliratkozás megerősítése); `what` a naplósor neve. */
export async function sendPrivateEmail(recipientEmail: string, mail: { subject: string; html: string; text: string }, what: string, idempotencyKey?: string) {
  const { client, fromEmail } = getResendClient();
  const result = await client.emails.send({ from: fromEmail, to: [recipientEmail], subject: mail.subject, html: mail.html, text: mail.text }, idempotencyKey ? { idempotencyKey } : undefined);
  if (result && 'error' in result && result.error) {
    throw new Error(`Resend error: ${result.error.message || 'Unknown error'}`.replaceAll(recipientEmail, maskEmail(recipientEmail)));
  }
  logger.info(`[RESEND] ${what} elküldve`);
}

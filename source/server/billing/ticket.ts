/**
 * Előfizetés F1 — rövid életű jegy egy fizetős anyaghoz. A `/dev/:id` és a PDF más eredeten, illetve fejléc nélkül töltődik, ezért ott nem a
 * munkamenet, hanem ez igazolja a hozzáférést. Csak a `GET /api/html-files/:id` ad ilyet, a jogosultság ellenőrzése után.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { playerAuthKey } from "../player/codes";

export const TICKET_TTL_SECONDS = 5 * 60;
const SHAPE = /^([1-9]\d{9})\.([A-Za-z0-9_-]{43})$/;
const sign = (materialId: string, expires: number): string => createHmac("sha256", playerAuthKey()).update(`material-ticket:${expires}:${materialId}`).digest("base64url");

export function issueTicket(materialId: string, now: Date = new Date()): string {
  const expires = Math.floor(now.getTime() / 1000) + TICKET_TTL_SECONDS;
  return `${expires}.${sign(materialId, expires)}`;
}

export function verifyTicket(materialId: string, ticket: unknown, now: Date = new Date()): boolean {
  const match = typeof ticket === "string" ? SHAPE.exec(ticket) : null;
  if (!match) return false;
  const expires = Number(match[1]);
  return now.getTime() < expires * 1000 && timingSafeEqual(Buffer.from(match[2]!), Buffer.from(sign(materialId, expires)));
}

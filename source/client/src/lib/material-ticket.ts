import { useEffect, useState } from "react";
import type { HtmlFile } from "@shared/schema";

/** Előfizetés F1: a `GET /api/html-files/:id` válasza; `locked` = zárt (üres tartalom), `ticket` = a jogosult rövid életű jegye. */
export type MaterialResponse = HtmlFile & { locked?: true; ticket?: string };

/** A szerver 5 perces jegyéből ennyi után már nem indítunk új betöltést (a két időpont ugyanazé az óráé, a pontatlan óra nem számít). */
const FRESH_MS = 4 * 60_000;

/**
 * A megnyitott anyag jegye: megnyitáskor rögzül, a későbbi újralekérés nem cseréli — különben a keret újratöltődne, és a tanuló elveszítené
 * a megkezdett munkáját. `renew` csak kérésre (Újratöltés gomb) kér újat. `waiting`: a tárolt válasz jegye már túl régi, friss jön.
 */
export function useMaterialTicket(id: string | undefined, material: MaterialResponse | undefined, updatedAt: number, refetch: () => Promise<{ data?: MaterialResponse }>) {
  const [held, setHeld] = useState<{ id: string; ticket: string } | null>(null);
  const ticket = material?.ticket, current = held?.id === id ? held : null;
  useEffect(() => {
    if (!id || !ticket || current) return;
    if (Date.now() - updatedAt < FRESH_MS) setHeld({ id, ticket });
    else void refetch();
  }, [id, ticket, updatedAt, current, refetch]);
  const renew = async () => {
    const next = (await refetch()).data?.ticket;
    if (id && next) setHeld({ id, ticket: next });
  };
  return { ticket: current?.ticket ?? null, waiting: !!ticket && !current, renew };
}

/** `jegy` hozzáfűzése egy anyag-URL-hez. */
export const withTicket = (url: string, ticket: string | null): string => (ticket ? `${url}${url.includes("?") ? "&" : "?"}jegy=${encodeURIComponent(ticket)}` : url);

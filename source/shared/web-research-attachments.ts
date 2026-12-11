import { z } from "zod";
import { SOURCE_KINDS } from "./knowledge-map-schema";

/**
 * WEB-GYARTAS-MELLEKLET (docs/specs/2026-12-11-web-gyartas-melleklet.md, tulajdonos #382): photo / document / link attachments of
 * the web-sourced manufacture. They steer the search (search message, Claude image / document blocks) and become primary sources
 * of the Studio run (files first, link pages before the search results). Pure — no I/O here.
 */
export const ATTACHMENT_LIMITS = { links: 10, files: 6, linkChars: 2000, excerptChars: 1500, claudeBlocks: 4, totalChars: 25_000_000 } as const;
export const SEARCH_MESSAGE_MAX = 8000;

const httpUrl = z.string().trim().max(ATTACHMENT_LIMITS.linkChars).refine((value) => {
  try { const u = new URL(value); return u.protocol === "https:" || u.protocol === "http:"; } catch { return false; }
}, { message: "Csak http(s) link csatolható." });

export const webResearchAttachmentsSchema = z.object({
  links: z.array(httpUrl).max(ATTACHMENT_LIMITS.links).optional(),
  files: z.array(z.object({ name: z.string().trim().min(1).max(255), kind: z.enum(SOURCE_KINDS), content: z.string().min(1) }))
    .max(ATTACHMENT_LIMITS.files)
    .refine((files) => new Set(files.map((f) => f.name)).size === files.length, { message: "Azonos nevű csatolmányok nem tölthetők fel együtt." })
    // The job input is stored durably (web-research job row) — the whole attachment payload stays bounded.
    .refine((files) => files.reduce((n, f) => n + f.content.length, 0) <= ATTACHMENT_LIMITS.totalChars, { message: "A csatolt fájlok együtt legfeljebb kb. 18 MB-osak lehetnek." })
    .optional(),
});
export type WebResearchAttachments = z.infer<typeof webResearchAttachmentsSchema>;
type AttachmentFile = NonNullable<WebResearchAttachments["files"]>[number];

const hasAny = (a: WebResearchAttachments | undefined): a is WebResearchAttachments => Boolean(a?.links?.length || a?.files?.length);

/** A text attachment's readable text (plain text, or a text data URL); binary kinds have none here (the Studio extracts them). */
function textOf(file: AttachmentFile): string {
  if (file.kind !== "text") return "";
  const m = /^data:[^,]*?(;base64)?,(.*)$/s.exec(file.content);
  if (!m) return file.content;
  try { return m[1] ? new TextDecoder().decode(Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0))) : decodeURIComponent(m[2]); } catch { return ""; }
}

/** R2: the search request — the teacher's request first (never cut), then the attachment block, shortened to fit 8000 chars. */
export function searchMessageOf(message: string, attachments: WebResearchAttachments | undefined): string {
  if (!hasAny(attachments)) return message;
  const lines = ["", "", "CSATOLT ANYAGOK (a tanár adta — a keresés kiindulópontja, a tananyag elsődleges forrásai):"];
  for (const link of attachments.links ?? []) lines.push(`- link: ${link}`);
  for (const f of attachments.files ?? []) {
    const excerpt = textOf(f).replace(/\s+/g, " ").trim().slice(0, ATTACHMENT_LIMITS.excerptChars);
    lines.push(`- ${f.kind === "image" ? "fénykép" : "dokumentum"}: ${f.name}${excerpt ? ` — részlet: ${excerpt}` : ""}`);
  }
  const room = SEARCH_MESSAGE_MAX - message.length;
  const block = lines.join("\n");
  if (room <= 0) return message;
  return message + (block.length <= room ? block : `${block.slice(0, Math.max(0, room - 1))}…`);
}

/** Anthropic content blocks of the images / PDFs (≤ 4) — the primary search model sees them directly. */
export type AttachmentBlock =
  | { type: "image"; source: { type: "base64"; media_type: "image/jpeg" | "image/png" | "image/gif" | "image/webp"; data: string } }
  | { type: "document"; source: { type: "base64"; media_type: "application/pdf"; data: string } };
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);
export function attachmentImageBlocks(attachments: WebResearchAttachments | undefined): AttachmentBlock[] {
  const out: AttachmentBlock[] = [];
  for (const f of attachments?.files ?? []) {
    if (out.length >= ATTACHMENT_LIMITS.claudeBlocks) break;
    const m = /^data:([^;,]+);base64,(.+)$/s.exec(f.content);
    if (!m) continue;
    if (f.kind === "image" && IMAGE_TYPES.has(m[1])) out.push({ type: "image", source: { type: "base64", media_type: m[1] as "image/png", data: m[2] } });
    else if (f.kind === "pdf" && m[1] === "application/pdf") out.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: m[2] } });
  }
  return out;
}

/** R4: the attached files for the Studio run — a name clashing with a downloaded page's file gets a `csatolt-` prefix. */
export function attachmentFilesForStudio(attachments: WebResearchAttachments | undefined, taken: Set<string>): AttachmentFile[] {
  return (attachments?.files ?? []).map((f) => ({ ...f, name: taken.has(f.name) ? `csatolt-${f.name}`.slice(0, 255) : f.name }));
}

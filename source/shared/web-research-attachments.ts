import { z } from "zod";
import { SOURCE_KINDS } from "./knowledge-map-schema";

/**
 * WEB-GYARTAS-MELLEKLET (docs/specs/2026-12-11-web-gyartas-melleklet.md, tulajdonos #382): photo / document / link attachments of
 * the web-sourced manufacture. They steer the search (search message, image / document blocks) and become primary sources
 * of the Studio run (files first, link pages before the search results). Pure — no I/O here.
 */
export const ATTACHMENT_LIMITS = { links: 10, files: 6, linkChars: 2000, excerptChars: 1500, visualBlocks: 4, totalChars: 25_000_000 } as const;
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

/** Marks the start of the attachment block inside the search message (the GPT search keeps the block whole). */
export const ATTACHMENT_BLOCK_MARKER = "\n\nCSATOLT ANYAGOK (a tanár adta";
const SENSITIVE_PARAM = /token|sig|key|auth|secret|pass|pwd|credential|session|expires|x-amz|x-goog|sas|jwt|code/i;
/** The model prompt never carries a bearer secret of a signed link: userinfo and sensitive query values are masked (the fetch uses the original). */
export function redactLink(link: string): string {
  try {
    const u = new URL(link);
    u.username = ""; u.password = ""; u.hash = "";
    for (const name of [...u.searchParams.keys()]) if (SENSITIVE_PARAM.test(name)) u.searchParams.set(name, "REDACTED");
    return u.toString();
  } catch { return "(érvénytelen link)"; }
}
export const SEARCH_BLOCK_MIN = 1500;

/** R2: the search request — the attachment block always keeps room (≥ 1500 chars): a very long request is shortened, not the block. */
export function searchMessageOf(message: string, attachments: WebResearchAttachments | undefined): string {
  if (!hasAny(attachments)) return message;
  const lines = [`${ATTACHMENT_BLOCK_MARKER} — a keresés kiindulópontja, a tananyag elsődleges forrásai):`];
  for (const link of attachments.links ?? []) lines.push(`- link: ${redactLink(link)}`);
  for (const f of attachments.files ?? []) {
    const excerpt = textOf(f).replace(/\s+/g, " ").trim().slice(0, ATTACHMENT_LIMITS.excerptChars);
    lines.push(`- ${f.kind === "image" ? "fénykép" : "dokumentum"}: ${f.name}${excerpt ? ` — részlet: ${excerpt}` : ""}`);
  }
  const block = lines.join("\n");
  if (message.length + block.length <= SEARCH_MESSAGE_MAX) return message + block;
  const blockRoom = Math.min(block.length, Math.max(SEARCH_BLOCK_MIN, SEARCH_MESSAGE_MAX - message.length));
  const head = message.slice(0, SEARCH_MESSAGE_MAX - blockRoom);
  return head + (block.length <= blockRoom ? block : `${block.slice(0, blockRoom - 1)}…`);
}

/** The effective search input (message + attachment block): the search checkpoint keys and the resumability check use THIS. */
export function searchInputOf<T extends { message: string; attachments?: WebResearchAttachments }>(input: T): T {
  return input.attachments ? { ...input, message: searchMessageOf(input.message, input.attachments) } : input;
}

/** Anthropic content blocks of the images / PDFs (≤ 4). */
export type AttachmentBlock =
  | { type: "image"; source: { type: "base64"; media_type: "image/jpeg" | "image/png" | "image/gif" | "image/webp"; data: string } }
  | { type: "document"; source: { type: "base64"; media_type: "application/pdf"; data: string } };
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);
/** Both search providers receive the same bounded selection, in upload order. */
export function visualAttachments(attachments: WebResearchAttachments | undefined) {
  const out: Array<{ file: AttachmentFile; block: AttachmentBlock }> = [];
  for (const f of attachments?.files ?? []) {
    if (out.length >= ATTACHMENT_LIMITS.visualBlocks) break;
    const m = /^data:([^;,]+);base64,(.+)$/s.exec(f.content);
    if (!m) continue;
    if (f.kind === "image" && IMAGE_TYPES.has(m[1])) out.push({ file: f, block: { type: "image", source: { type: "base64", media_type: m[1] as "image/png", data: m[2] } } });
    else if (f.kind === "pdf" && m[1] === "application/pdf") out.push({ file: f, block: { type: "document", source: { type: "base64", media_type: "application/pdf", data: m[2] } } });
  }
  return out;
}

export function attachmentImageBlocks(attachments: WebResearchAttachments | undefined): AttachmentBlock[] {
  return visualAttachments(attachments).map(({ block }) => block);
}

/** R4: the attached files for the Studio run — a name clashing with a downloaded page's file is renamed, unique against every taken and attached name. */
export function attachmentFilesForStudio(attachments: WebResearchAttachments | undefined, taken: Set<string>): AttachmentFile[] {
  const files = attachments?.files ?? [];
  const used = new Set([...taken, ...files.map((f) => f.name)]);
  return files.map((f) => {
    if (!taken.has(f.name)) return f;
    let name = `csatolt-${f.name}`.slice(0, 255);
    for (let i = 2; used.has(name); i++) name = `csatolt-${i}-${f.name}`.slice(0, 255);
    used.add(name);
    return { ...f, name };
  });
}

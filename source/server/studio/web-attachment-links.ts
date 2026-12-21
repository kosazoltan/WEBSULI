import { fetchPublicPage, type PublicPage } from "./safe-fetch";
import { redactLink } from "../../shared/web-research-attachments";
import { sourceIsErrorPage, type FetchedTeachingSource } from "./web-teaching-review";

/**
 * WEB-GYARTAS-MELLEKLET (R3, docs/specs/2026-12-11-web-gyartas-melleklet.md): the teacher's own links are downloaded with the same
 * SSRF-safe fetch as the search results. The "teachable page" filter does NOT apply (the teacher chose the page on purpose) —
 * only the error-page check and a minimal text length (a page with images / a scanned document stays for its visuals).
 */
export const LINK_MIN_CHARS = 200;
export const LINK_CONCURRENCY = 3;
export const LINK_TOTAL_BUDGET = 40_000_000;
export async function fetchAttachmentLinks(
  links: string[],
  signal?: AbortSignal,
  download: (url: string, signal?: AbortSignal) => Promise<PublicPage> = (url, s) => fetchPublicPage(url, { signal: s, documents: true }),
): Promise<{ sources: FetchedTeachingSource[]; failed: string[] }> {
  // Keep the original spelling of ordinary URLs for deduplication. Never store a signed URL as a failure or fallback title.
  const displayLink = (url: string) => {
    const masked = redactLink(url);
    try { return masked === new URL(url).toString() ? url : masked; } catch { return masked; }
  };
  const sources: FetchedTeachingSource[] = [];
  const failed: string[] = [];
  // Bounded: LINK_CONCURRENCY downloads at a time and an aggregate retained-bytes budget per job.
  let retained = 0;
  // Each batch is accepted / rejected right after it settles, so rejected pages are released before the next batch downloads.
  const accept = (result: PromiseSettledResult<PublicPage>, link: string): void => {
    if (result.status !== "fulfilled") { failed.push(displayLink(link)); return; }
    const page = result.value;
    const size = page.text.length + (page.images ?? []).reduce((n, img) => n + (img.dataUrl?.length ?? 0), 0) + (page.scan?.dataUrl?.length ?? 0);
    if (retained + size > LINK_TOTAL_BUDGET) { failed.push(displayLink(link)); return; }
    retained += size;
    // The downloaded page keeps its URL unless it carries a bearer secret (userinfo / sensitive query value): then the masked form goes on.
    const safeUrl = displayLink(page.url);
    const source: FetchedTeachingSource = {
      url: safeUrl, title: !page.title || page.title === page.url || page.title === link ? safeUrl : page.title, text: page.text,
      ...(page.format ? { format: page.format } : {}), ...(page.images?.length ? { images: page.images } : {}),
      ...(page.needsOcr ? { needsOcr: true } : {}), ...(page.scan ? { scan: page.scan } : {}),
    };
    const visual = Boolean(page.images?.length || page.needsOcr || page.scan);
    if (sourceIsErrorPage(source) || (!visual && page.text.trim().length < LINK_MIN_CHARS)) { failed.push(displayLink(link)); return; }
    if (!sources.some((s) => s.url === source.url)) sources.push(source);
  };
  for (let i = 0; i < links.length; i += LINK_CONCURRENCY) {
    signal?.throwIfAborted();
    const batch = links.slice(i, i + LINK_CONCURRENCY);
    const results = await Promise.allSettled(batch.map((url) => download(url, signal)));
    results.forEach((result, j) => accept(result, batch[j]));
  }
  return { sources, failed };
}

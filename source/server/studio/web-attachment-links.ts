import { fetchPublicPage, type PublicPage } from "./safe-fetch";
import { sourceIsErrorPage, type FetchedTeachingSource } from "./web-teaching-review";

/**
 * WEB-GYARTAS-MELLEKLET (R3, docs/specs/2026-12-11-web-gyartas-melleklet.md): the teacher's own links are downloaded with the same
 * SSRF-safe fetch as the search results. The "teachable page" filter does NOT apply (the teacher chose the page on purpose) —
 * only the error-page check and a minimal text length (a page with images / a scanned document stays for its visuals).
 */
export const LINK_MIN_CHARS = 200;
export async function fetchAttachmentLinks(
  links: string[],
  signal?: AbortSignal,
  download: (url: string, signal?: AbortSignal) => Promise<PublicPage> = (url, s) => fetchPublicPage(url, { signal: s, documents: true }),
): Promise<{ sources: FetchedTeachingSource[]; failed: string[] }> {
  const sources: FetchedTeachingSource[] = [];
  const failed: string[] = [];
  const settled = await Promise.allSettled(links.map((url) => download(url, signal)));
  settled.forEach((result, i) => {
    if (result.status !== "fulfilled") { failed.push(links[i]); return; }
    const page = result.value;
    const source: FetchedTeachingSource = {
      url: page.url, title: page.title || page.url, text: page.text,
      ...(page.format ? { format: page.format } : {}), ...(page.images?.length ? { images: page.images } : {}),
      ...(page.needsOcr ? { needsOcr: true } : {}), ...(page.scan ? { scan: page.scan } : {}),
    };
    const visual = Boolean(page.images?.length || page.needsOcr || page.scan);
    if (sourceIsErrorPage(source) || (!visual && page.text.trim().length < LINK_MIN_CHARS)) { failed.push(links[i]); return; }
    if (!sources.some((s) => s.url === source.url)) sources.push(source);
  });
  return { sources, failed };
}

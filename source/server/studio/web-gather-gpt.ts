import { CROSS_FAMILY_FALLBACK_EFFORT } from "../ai/models";
import { studioConnection } from "../ai/studio-provider";
import { createHash } from "node:crypto";
import { ATTACHMENT_BLOCK_MARKER, visualAttachments, type WebResearchAttachments } from "../../shared/web-research-attachments";
import { withSupportSkill } from "./support-skills";
import { workflowCheckpoint, workflowSkillPrompt, workflowUsage } from "../workflows/engine";
import { fetchPublicPage, type PublicPage } from "./safe-fetch";
import { isTeachingContent, sourceIsErrorPage, TEACHING_SOURCE_FILTER, type FetchedTeachingSource } from "./web-teaching-review";
import { webResearchGatherParts, type WebResearchChatRequest, type WebResearchEvent } from "./web-research-agent";

/**
 * Az elsődleges modell a Responses API `web_search` eszközével keres (az OpenAI keresője NEM ad oldalszöveget), a WEBSULI szerver a talált oldalakat
 * védetten tölti le (`safe-fetch`), és ugyanazt a szűrőt alkalmazza, mint a Claude-út: hibaoldal kiszűrve, és csak tanítható szöveg
 * (`classifyTeachingSource`: ≥ 600 karakter folyó szöveg, nem tanterv / katalógus / linklista) — kivétel a valódi képi / szkennelt
 * forrás (kép, képes dokumentum, szövegréteg nélküli PDF), amelyet a látó út olvas. Csak-meta találatnál egy célzott újrakeresés.
 */
export const GPT_GATHER_MAX_CANDIDATES = 12;
export const GPT_GATHER_MAX_SOURCES = 8;
export const GPT_GATHER_CONCURRENCY = 4;
const MIN_SOURCE_CHARS = 80;

type ResponsesOutputItem = {
  type?: string;
  action?: { sources?: Array<{ url?: unknown }> };
  content?: Array<{ annotations?: Array<{ type?: string; url?: unknown; title?: unknown }> }>;
};

/** URL-jelöltek: előbb a válasz hivatkozásai (`url_citation`), utána a `sources` lista; https, egyedi, legfeljebb 12. */
export function candidateUrls(output: readonly ResponsesOutputItem[], max = GPT_GATHER_MAX_CANDIDATES): string[] {
  const cited: string[] = [];
  const consulted: string[] = [];
  for (const item of output) {
    for (const block of item.content ?? []) for (const a of block.annotations ?? []) if (a.type === "url_citation" && typeof a.url === "string") cited.push(a.url);
    for (const s of item.action?.sources ?? []) if (typeof s.url === "string") consulted.push(s.url);
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of [...cited, ...consulted]) {
    let url: URL;
    try { url = new URL(raw); } catch { continue; }
    if (url.protocol !== "https:") continue;
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) if (/^utm_/i.test(key)) url.searchParams.delete(key);
    const key = url.href;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(key);
    if (result.length >= max) break;
  }
  return result;
}

/** A letöltött oldal a Claude-úttal azonos szabállyal forrás-e (min. 80 karakter, nem hibaoldal). */
/** W1b: forrásonként legfeljebb ennyi kép kerül tovább, egyenként legfeljebb ekkora (a mentett munkafolyamat mérete miatt). */
export const SOURCE_IMAGE_LIMITS = { perSource: 3, maxBytes: 1024 * 1024 } as const;

/** W1b: a gyűjtés teljes vizuális terhe (képek + szkennelt PDF) — a mentett munkafolyamat-ellenőrzőpont mérete miatt. */
export const GATHER_VISUAL_BUDGET = 12 * 1024 * 1024;
const visualBytes = (s: FetchedTeachingSource) => (s.images ?? []).reduce((n, i) => n + i.bytes, 0) + (s.scan ? Math.ceil(s.scan.dataUrl.length * 3 / 4) : 0);
/**
 * A keret fölött a forrás vizuális része elhagyva: a szöveges forrás szövegként marad, a csak vizuális forrás kimarad.
 * `used`: az eddig elfogadott források vizuális terhe.
 */
export function fitVisualBudget(source: FetchedTeachingSource, used: number): FetchedTeachingSource | undefined {
  if (used + visualBytes(source) <= GATHER_VISUAL_BUDGET) return source;
  if (source.text.trim().length < MIN_SOURCE_CHARS) return undefined;
  const { images: _images, scan: _scan, ...textOnly } = source;
  return textOnly;
}

/** Review #876: letöltött, nem hibaoldal, de nem tananyag (tanterv / katalógus / linklista) — a célzott újrakeresés jele. */
export function isMetaPage(page: PublicPage): boolean {
  const source = { url: page.url, title: page.title || page.url, text: page.text ?? "", ...(page.format ? { format: page.format } : {}),
    ...(page.images?.length ? { images: page.images } : {}), ...(page.needsOcr ? { needsOcr: true } : {}), ...(page.scan ? { scan: page.scan } : {}) };
  return !sourceIsErrorPage(source) && !isTeachingContent(source);
}
export const GPT_META_RETRY = "Az előző keresés találatai tantervek, tankönyvkatalógusok vagy linklisták voltak — ezek nem források. Most olyan oldalakat keress, amelyek a témakört TANÍTJÁK: magyarázat, definíció, kidolgozott példa, feladat (pl. nkp.hu digitális tankönyv fejezete, tankönyv- vagy jegyzet-PDF, oktatási oldal, Wikipédia).";

export function usableSource(page: PublicPage): FetchedTeachingSource | undefined {
  const images = (page.images ?? []).filter(i => i.bytes <= SOURCE_IMAGE_LIMITS.maxBytes).slice(0, SOURCE_IMAGE_LIMITS.perSource);
  const source: FetchedTeachingSource = { url: page.url, title: page.title || page.url, text: page.text,
    // Review #592: a dokumentum-mód metaadatai (formátum, képek, szkennelt rész) a W1b-nek megmaradnak.
    ...(page.format ? { format: page.format } : {}), ...(images.length ? { images } : {}), ...(page.needsOcr ? { needsOcr: true } : {}), ...(page.scan ? { scan: page.scan } : {}) };
  if (sourceIsErrorPage(source)) return undefined;
  // WEB-TANANYAG-VALODI (R2): tanterv, katalógus, linklista nem forrás (a csak-kép / szkennelt forrás az osztályozón is átmegy).
  if (!isTeachingContent(source)) return undefined;
  if (source.text.trim().length >= MIN_SOURCE_CHARS) return source;
  // W1b: szöveg nélkül is forrás a kép (JPG/PNG…), a szkennelt PDF és a csak képet tartalmazó dokumentum (DOCX/PPTX…) — a
  // gyártás látó útja írja át. Review #593: a döntés a méretszűrés után megmaradt képek jelenlétén múlik, nem a formátumon.
  return images.length || page.scan ? source : undefined;
}

/** Review #593: dokumentum- vagy képcím (a vizuális kiegészítés célpontjai) — HTML oldalból nincs kép. */
const VISUAL_URL = /\.(pdf|docx?|pptx?|ppt|odp|odt|mht(ml)?|jpe?g|png|webp|gif)$/i;
export const VISUAL_ENRICH_MAX = 6;
/**
 * Review #593: az ELSŐDLEGES (Claude) gyűjtés a szövegeket a saját letöltőjével kapja, a képeket és a szkennelt PDF-et nem. Ezért
 * a sikeres gyűjtés után a dokumentum- és képcímeket (legfeljebb 6) a védett dokumentum-móddal letöltjük, és ugyanazokkal a
 * keretekkel (forrásonként ≤3 kép, összesen 12 MB) a forráshoz csatoljuk / csak vizuális forrásként hozzáadjuk. Hibatűrő: a
 * kiegészítés hibája a szöveges gyűjtést nem rontja.
 */
export async function enrichWithVisuals(downloaded: FetchedTeachingSource[], urls: string[], opts: { signal?: AbortSignal; download?: (url: string, signal?: AbortSignal) => Promise<PublicPage> } = {}): Promise<FetchedTeachingSource[]> {
  const download = opts.download ?? ((url: string, signal?: AbortSignal) => fetchPublicPage(url, { signal, documents: true }));
  const isVisualUrl = (u: string) => { try { return VISUAL_URL.test(new URL(u).pathname); } catch { return false; } };
  const targets = [...new Set([...downloaded.map(s => s.url), ...urls])].filter(isVisualUrl).slice(0, VISUAL_ENRICH_MAX);
  if (!targets.length || opts.signal?.aborted) return downloaded;
  const out = [...downloaded];
  const settled = await Promise.allSettled(targets.map(url => download(url, opts.signal)));
  for (const result of settled) {
    if (result.status !== "fulfilled" || opts.signal?.aborted) continue;
    const usable = usableSource(result.value);
    if (!usable || (!usable.images?.length && !usable.scan)) continue;
    const used = out.reduce((n, s) => n + visualBytes(s), 0);
    const at = out.findIndex(s => s.url === usable.url || s.url === result.value.url);
    if (at >= 0) {
      const current = out[at];
      const merged = { ...current, ...(usable.images?.length ? { images: usable.images } : {}), ...(usable.scan ? { scan: usable.scan } : {}) };
      const fit = fitVisualBudget(merged, used - visualBytes(current));
      if (fit) out[at] = fit;
    } else if (out.length < GPT_GATHER_MAX_SOURCES) {
      const fit = fitVisualBudget(usable, used);
      if (fit && (fit.images?.length || fit.scan || fit.text.trim().length >= MIN_SOURCE_CHARS)) out.push(fit);
    }
  }
  return out;
}

export function gptSearchInput(user: string, attachments?: WebResearchAttachments) {
  const blocks = visualAttachments(attachments).map(({ file }) => file.kind === "image"
    ? { type: "input_image", image_url: file.content }
    : { type: "input_file", filename: file.name, file_data: file.content });
  return blocks.length ? [{ role: "user", content: [...blocks, { type: "input_text", text: user }] }] : user;
}

export type GptSearch = (request: { model: string; system: string; user: string; attachments?: WebResearchAttachments; signal?: AbortSignal }) => Promise<{ output: ResponsesOutputItem[]; usage?: { input_tokens?: number; output_tokens?: number } }>;

/** Az alapértelmezett keresés: közvetlen OpenAI Responses API, `web_search` (high kontextus, HU), medium effort. */
export const openAiWebSearch: GptSearch = async ({ model, system, user, attachments, signal }) => {
  const OpenAI = (await import("openai")).default;
  const connection = studioConnection(model);
  const client = new OpenAI({ apiKey: connection.apiKey, baseURL: connection.baseURL, timeout: 300_000, maxRetries: 1 });
  const response = await client.responses.create({
    model: connection.model,
    reasoning: { effort: CROSS_FAMILY_FALLBACK_EFFORT },
    tools: [{ type: "web_search", search_context_size: "high", user_location: { type: "approximate", country: "HU" } }],
    include: ["web_search_call.action.sources"],
    instructions: system,
    input: gptSearchInput(user, attachments),
    store: false,
  } as never, { signal }) as unknown as { output: ResponsesOutputItem[]; usage?: { input_tokens?: number; output_tokens?: number } };
  return response;
};

/**
 * Review #222: a keresés témája ugyanaz, mint a Claude-úton — az előzmény első felhasználói üzenete (vagy az aktuális), és a
 * releváns előzmény is a kérésbe kerül (követő válasz, pl. „igen, készítsd el”, nem viheti el a keresést). A checkpoint-kulcs az
 * előzményt is tartalmazza, hogy eltérő beszélgetések ne használják ugyanazt a mentett eredményt.
 */
export function gptGatherRequest(input: WebResearchChatRequest): { topicSeed: string; history: string; request: string } {
  const users = (input.conversationHistory ?? []).filter((m) => m.role === "user" && typeof m.content === "string").map((m) => m.content as string);
  const topicSeed = (users[0] ?? input.message).slice(0, 200);
  // The attachment block (links, names, excerpts) rides separately: the 300-char cut applies to the request text only.
  const at = input.message.indexOf(ATTACHMENT_BLOCK_MARKER);
  const current = at < 0 ? input.message : input.message.slice(0, at);
  const block = at < 0 ? "" : input.message.slice(at).trim();
  const history = [...users, current].map((m) => m.trim()).filter(Boolean).slice(-6).map((m) => `- ${m.slice(0, 300)}`).join("\n");
  const parts = webResearchGatherParts(input.classroom, input.title, topicSeed);
  return { topicSeed, history, request: `${parts.request}\nA felhasználó kérései (a téma ezekből, legelső a fő téma):\n${history}${block ? `\n\n${block}` : ""}` };
}
export function gptGatherCheckpointInput(input: WebResearchChatRequest, model: string) {
  const { request } = gptGatherRequest(input);
  const key = { model, request, contract: "web-gather-gpt-3", sourceFilter: TEACHING_SOURCE_FILTER };
  const { files, links } = input.attachments ?? {};
  if (!files?.length && !links?.length) return key;
  // A név és a kivonat azonos maradhat. A kulcs csak lenyomatot kap, a fájlokat nem másoljuk bele.
  const hash = createHash("sha256").update(JSON.stringify(links ?? []));
  for (const file of files ?? []) {
    hash.update(JSON.stringify([file.name, file.kind, file.content.length])).update(file.content);
  }
  return { ...key, attachmentHash: hash.digest("hex") };
}

/**
 * Az Astra csak URL-eket keres. A letöltés és az ellenőrzés a szerver dolga, ezért a
 * rögzített skillből csak a keresési lépéseket és a tilalmakat adjuk át. A régi
 * csomag a kivonatolást is itt írta elő, így csak a keresésre vonatkozó sorok kerülhetnek át.
 */
function searchInstructions(): string {
  return withSupportSkill("web-research", "").split("\n")
    .filter(line => line.startsWith("===") || line === "## Tilalmak" || line.startsWith("- ")
      || line.startsWith("1. Olyan magyar") || line.startsWith("3. Újrakérésnél"))
    .join("\n");
}

export async function gatherWebSourcesGpt(input: WebResearchChatRequest, opts: {
  model: string;
  signal?: AbortSignal;
  onEvent?: (event: WebResearchEvent) => void;
  search?: GptSearch;
  download?: (url: string, signal?: AbortSignal) => Promise<PublicPage>;
}): Promise<FetchedTeachingSource[]> {
  const gather = gptGatherRequest(input);
  const system = [
    searchInstructions(),
    "Te a WEBSULI forrásgyűjtő ügynöke vagy. A feladatod KERESÉS: magyar nyelvű oldalakat keresel, amelyek a kért témakört TANÍTJÁK (magyarázat, definíció, kidolgozott példa, feladat — pl. nkp.hu digitális tankönyv fejezete, tankönyv- vagy jegyzet-PDF, oktatási oldal, Wikipédia).",
    "A tanterv / NAT / tanrend csak a témakör azonosítására szolgál — tanterv, tankönyvkatalógus, webáruház, linklista nem forrás.",
    `Keress legalább ${GPT_GATHER_MAX_SOURCES} különböző, a témához tartozó, nyilvánosan olvasható oldalt, és a válaszban sorold fel a legjobbakat (cím + URL).`,
    "Tananyagot, HTML-t, összefoglalót NE írj — az oldalak szövegét a program tölti le.",
  ].join("\n") + workflowSkillPrompt("web-research");
  return workflowCheckpoint("web-gather-gpt", gptGatherCheckpointInput(input, opts.model), async () => {
    opts.onEvent?.({ type: "status", message: `Forrásgyűjtés (${opts.model}): keresés az interneten…` });
    const search = async (user: string) => {
      const response = await (opts.search ?? openAiWebSearch)({ model: opts.model, system, user, attachments: input.attachments, signal: opts.signal });
      await workflowUsage({ input_tokens: response.usage?.input_tokens, output_tokens: response.usage?.output_tokens });
      return candidateUrls(response.output);
    };
    // W1a: dokumentum-mód — a talált PDF / irodai dokumentum / prezentáció / MHT / kép is letöltve (docs/specs/2026-11-25-w1-forrasformatumok.md).
    const download = opts.download ?? ((url: string, signal?: AbortSignal) => fetchPublicPage(url, { signal, documents: true }));
    const sources: FetchedTeachingSource[] = [];
    let metaCount = 0;
    const collect = async (urls: string[]) => {
      opts.onEvent?.({ type: "status", message: `Forrásgyűjtés: ${urls.length} találat letöltése…` });
      for (let i = 0; i < urls.length && sources.length < GPT_GATHER_MAX_SOURCES; i += GPT_GATHER_CONCURRENCY) {
        opts.signal?.throwIfAborted();
        const batch = await Promise.allSettled(urls.slice(i, i + GPT_GATHER_CONCURRENCY).map((url) => download(url, opts.signal)));
        for (const result of batch) {
          if (result.status !== "fulfilled") continue;
          const usable = usableSource(result.value);
          if (!usable && isMetaPage(result.value)) metaCount += 1;
          const source = usable && fitVisualBudget(usable, sources.reduce((n, s) => n + visualBytes(s), 0));
          if (source && !sources.some((s) => s.url === source.url) && sources.length < GPT_GATHER_MAX_SOURCES) sources.push(source);
        }
      }
    };
    const candidates = await search(gather.request);
    await collect(candidates);
    // Review #876: csak tanterv / katalógus / linklista jött le → EGY célzott újrakeresés a téma tananyagáért, utána érthető hiba.
    if (!sources.length && metaCount > 0) {
      const more = (await search(`${gather.request}\n${GPT_META_RETRY}`)).filter((url) => !candidates.includes(url));
      candidates.push(...more);
      await collect(more);
      if (!sources.length) throw new Error(`Nem találtam tanítható szöveget a témához: a ${metaCount} letöltött oldal tanterv, katalógus vagy linklista. Pontosítsd a témát (pl. a témakör nevével).`);
    }
    if (!sources.length) throw new Error(`A forrásgyűjtés ${candidates.length} találatából egy oldal sem volt letölthető forrás.`);
    opts.onEvent?.({ type: "sources", sources: sources.map(({ url, title }) => ({ url, title })) });
    return sources;
  });
}

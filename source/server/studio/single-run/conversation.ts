/**
 * Egyfutásos tananyaggyártás — a beszélgetés-réteg (docs/specs/2026-10-16-egy-futas.md, A; végrehajtás: S2).
 *
 * Tulajdonosi döntés 2026-10-16: a tananyagot EGY modell készíti el, EGY üzenetfolyamban — Claude Opus 5.6 (low effort). Ha az Opus nem
 * elérhető, GPT-6.3 Astra (medium), amely a teljes eddigi beszélgetéssel egyedül viszi tovább. Nincs ügynökök közötti átadás: minden forduló
 * ugyanahhoz a beszélgetéshez fűződik, a korábbi fordulók a szolgáltató prompt-gyorsítótárából jönnek.
 */
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { claudeSourceBlock } from "../source-block";
import { LESSON_MODELS, lessonEffortForModel } from "../../ai/models";
import type { ExtractorFile } from "../extractor";

export const SINGLE_RUN_PRIMARY_MODEL = LESSON_MODELS.primary;
export const SINGLE_RUN_FALLBACK_MODEL = LESSON_MODELS.fallback;
/**
 * Egy forduló kimeneti kerete = a modellek plafonja (Opus 5.6 és GPT-6.3 Astra: 128 000, `server/ai/models.ts`). Csak a ténylegesen generált
 * token fizetendő, a levágás viszont a már kifizetett kimenetet eldobja és újragenerálást kér — spec 2026-10-20-bank-kimeneti-keret
 * (mért: job be3bd5d2, a 64 000-es keretnél levágott bankcsomag). A tömörséget a bank szerződésének kimeneti kerete kéri előre.
 */
export const SINGLE_RUN_MAX_TOKENS = 128_000;
/** Egy forduló időkerete: a hosszú, gondolkodó fordulók streamelve futnak. */
export const SINGLE_RUN_TIMEOUT_MS = 30 * 60_000;

/** Spec 2026-10-19-eroforras-s3a: `cache` — a blokk végén 1 órás gyorsítótár-töréspont (állandó előtag / ismétlődő forrás). */
export type TurnBlock = { type: "text"; text: string; cache?: boolean } | { type: "source"; file: ExtractorFile };
/** Kérésenként legfeljebb ennyi blokk-jelölő (+ a rendszerblokk és a kérés-szintű jelölő ≤ 4, az API korlátja). */
export const MAX_BLOCK_CACHE_MARKERS = 2;
export type Turn = { role: "user" | "assistant"; blocks: TurnBlock[] };
/** Kép / PDF natív tartalomblokk (data URL); minden más forrás már kinyert szöveg — szövegként megy. */
const isBinarySource = (file: ExtractorFile) => /^data:[^;,]+;base64,/.test(file.content) && (file.kind === "image" || file.kind === "pdf");
// Review #259 (P1): a determinisztikusan kinyert szöveg (docx / szöveges PDF) megy, nem a nyers (base64) tartalom.
const sourceAsText = (file: ExtractorFile) => `FORRÁS (${file.name}):
${file.extractedText ?? file.content}`;

export type ModelReply = { text: string; model: string; truncated: boolean; usage?: { input: number; output: number; cachedInput?: number; cacheWrite?: number; cacheWrite12h?: number } };

/** Egy szolgáltató egy modellje: a teljes beszélgetésből a következő asszisztens-válasz. */
export interface ModelClient {
  readonly model: string;
  complete(system: string, turns: Turn[], signal?: AbortSignal): Promise<ModelReply>;
}

/** Elérhetetlenség (a tartalékra váltás oka): hitelesítés, nem létező modell, túlterhelés, kvóta, szerverhiba, időtúllépés, hálózat. */
export function isUnavailable(error: unknown): boolean {
  const status = (error as { status?: unknown })?.status;
  if (typeof status === "number") return status === 401 || status === 403 || status === 404 || status === 408 || status === 429 || status >= 500;
  const text = `${(error as { name?: unknown })?.name ?? ""} ${(error as { code?: unknown })?.code ?? ""} ${error instanceof Error ? error.message : String(error)}`;
  return /overloaded|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|fetch failed|timed? ?out|APIConnection/i.test(text);
}

type AnthropicLike = { messages: { stream(params: Anthropic.MessageStreamParams, options?: { signal?: AbortSignal }): { finalMessage(): Promise<Anthropic.Message> } } };

/**
 * Spec 2026-10-21-ciklus4: a modellhívás határán minden szöveg érvényes UTF-16 — a `.slice()` kettévághat egy emojit, a magányos
 * fél-karaktert (pl. \ud83e) a szigorú JSON-olvasó elutasítja (mért: 400 „unexpected end of hex escape”, 2/2 kísérlet). U+FFFD lesz belőle.
 */
import { wellFormed } from "../../../shared/well-formed";
export { wellFormed };

/** Spec 2026-11-02-ellenorzes-effort-ab: az ellenőrzés-állomás efforja kapcsolható; megadás nélkül a modell szerepéé (`lessonEffortForModel`). */
export type SingleRunEffort = "low" | "medium";

/** Claude Opus 5.6 (elsődleges): natív, többfordulós üzenetek (szöveg + forrás tartalomblokk), streamelve, adaptív gondolkodással, low efforttal. */
export function anthropicClient(opts: { apiKey?: string; model?: string; client?: AnthropicLike; effort?: SingleRunEffort } = {}): ModelClient {
  const model = opts.model ?? LESSON_MODELS.primary;
  const client: AnthropicLike = opts.client ?? new Anthropic({ apiKey: opts.apiKey, timeout: SINGLE_RUN_TIMEOUT_MS, maxRetries: 0 });
  return {
    model,
    async complete(system, turns, signal) {
      // Spec 2026-10-19-eroforras-s3a: csak a kérés UTOLSÓ `MAX_BLOCK_CACHE_MARKERS` jelölt blokk-POZÍCIÓJA kap töréspontot (review #329:
      // pozíció, nem objektum-azonosság — ugyanaz a blokkobjektum több fordulóban is szerepelhet).
      const positions = turns.flatMap((t, ti) => t.blocks.map((b, bi) => (b.type === "text" && b.cache ? `${ti}:${bi}` : null))).filter((k): k is string => k !== null);
      const keep = new Set(positions.slice(-MAX_BLOCK_CACHE_MARKERS));
      const messages: Anthropic.MessageParam[] = turns.map((t, ti) => ({
        role: t.role,
        content: t.blocks.map((b, bi): Anthropic.ContentBlockParam => (b.type === "text"
          ? { type: "text", text: wellFormed(b.text), ...(keep.has(`${ti}:${bi}`) ? { cache_control: { type: "ephemeral", ttl: "1h" } } : {}) }
          : isBinarySource(b.file) ? claudeSourceBlock(b.file) : { type: "text", text: wellFormed(sourceAsText(b.file)) })),
      }));
      const stream = client.messages.stream({
        model, max_tokens: SINGLE_RUN_MAX_TOKENS,
        // A stabil előtag (a gyártás teljes módszertana) gyorsítótárból; a beszélgetés eddigi része a kérés-szintű töréspontból.
        // Spec 2026-10-19-eroforras-s1: 1 órás TTL — egy kör (generálással) gyakran 5 percnél hosszabb, az alapértelmezett 5 perces
        // bejegyzés a következő körre lejárt (mért: a bemenet 24%-a jött gyorsítótárból). Az 1 órás bejegyzés áll elöl.
        system: [{ type: "text", text: wellFormed(system), cache_control: { type: "ephemeral", ttl: "1h" } }],
        messages,
        thinking: { type: "adaptive" },
        output_config: { effort: opts.effort ?? lessonEffortForModel(model) },
        cache_control: { type: "ephemeral", ttl: "1h" },
      } as Anthropic.MessageStreamParams, { signal });
      const msg = await stream.finalMessage();
      const text = msg.content.filter((c): c is Anthropic.TextBlock => c.type === "text").map((c) => c.text).join("");
      const u = msg.usage;
      return { text, model, truncated: msg.stop_reason === "max_tokens",
        usage: { input: u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0), output: u.output_tokens, cachedInput: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0 } };
    },
  };
}

type OpenAILike = { responses: { create(params: Record<string, unknown>, options?: { signal?: AbortSignal }): Promise<{ output_text?: string; status?: string; incomplete_details?: { reason?: string } | null; usage?: { input_tokens: number; output_tokens: number; input_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number; cache_write_tokens_details?: { ttl_12h_tokens?: number } } } }> } };

/** GPT-6.3 Astra (tartalék): Responses API, medium effort, a teljes beszélgetés (szöveg + forrás) minden fordulóban. */
export function openAIClient(opts: { apiKey?: string; model?: string; client?: OpenAILike; effort?: SingleRunEffort } = {}): ModelClient {
  const model = opts.model ?? LESSON_MODELS.fallback;
  const client: OpenAILike = opts.client ?? (new OpenAI({ apiKey: opts.apiKey, timeout: SINGLE_RUN_TIMEOUT_MS, maxRetries: 0 }) as unknown as OpenAILike);
  return {
    model,
    async complete(system, turns, signal) {
      const input = turns.map((t) => t.role === "assistant"
        ? { role: "assistant", content: wellFormed(t.blocks.map((b) => (b.type === "text" ? b.text : "")).join("")) }
        : { role: "user", content: t.blocks.map((b) => {
          if (b.type === "text") return { type: "input_text", text: wellFormed(b.text) };
          if (!isBinarySource(b.file)) return { type: "input_text", text: wellFormed(sourceAsText(b.file)) };
          return b.file.kind === "image" ? { type: "input_image", image_url: b.file.content } : { type: "input_file", filename: wellFormed(b.file.name), file_data: b.file.content };
        }) });
      const response = await client.responses.create({ model, instructions: wellFormed(system), input, store: false, max_output_tokens: SINGLE_RUN_MAX_TOKENS, reasoning: { effort: opts.effort ?? lessonEffortForModel(model) } }, { signal });
      // Review #259: csak a `completed` (és a csonka `incomplete`) eredmény válasz — a `failed` / `cancelled` hiba, nem üres forduló.
      if (response.status && response.status !== "completed" && response.status !== "incomplete") {
        throw Object.assign(new Error(`A tartalék modell válasza ${response.status} állapotú.`), { status: 502 });
      }
      // Review #345: csak a kimeneti korlát miatti `incomplete` levágás (a tartalomszűrés nem — az a telemetriát torzítaná); ismeretlen ok: levágás.
      return { text: response.output_text ?? "", model, truncated: response.status === "incomplete" && (!response.incomplete_details?.reason || response.incomplete_details.reason === "max_output_tokens"),
        ...(response.usage ? { usage: { input: response.usage.input_tokens, output: response.usage.output_tokens, cachedInput: response.usage.input_tokens_details?.cached_tokens ?? 0,
          cacheWrite: response.usage.input_tokens_details?.cache_write_tokens ?? 0,
          cacheWrite12h: response.usage.input_tokens_details?.cache_write_tokens_details?.ttl_12h_tokens ?? 0 } } : {}) };
    },
  };
}

export type ConversationState = { model: string; switchedToFallback: boolean; turns: Turn[] };

/**
 * Egy gyártás beszélgetése. A `send` a felhasználói fordulót a beszélgetéshez fűzi, a válasz is oda kerül. Elérhetetlenségnél (2 próba után)
 * a beszélgetés VÉGLEG a tartalékra vált, és a teljes átiratot küldi — a tartalék egyedül viszi tovább.
 */
export class LessonConversation {
  private turns: Turn[];
  private current: ModelClient;
  private switched: boolean;

  constructor(
    private readonly system: string,
    private readonly primary: ModelClient | null,
    private readonly fallback: ModelClient | null,
    private readonly opts: { attempts?: number; onFallback?: (reason: string) => void; onUsage?: (reply: ModelReply) => void; state?: ConversationState } = {},
  ) {
    const start = opts.state?.switchedToFallback ? fallback : primary ?? fallback;
    if (!start) throw new Error("Nincs beállított modell az egyfutásos gyártáshoz (Opus 5.6 / GPT-6.3 Astra kulcs hiányzik).");
    this.current = start;
    this.switched = start === fallback && fallback !== primary;
    this.turns = opts.state ? structuredClone(opts.state.turns) : [];
  }

  get model(): string { return this.current.model; }

  state(): ConversationState { return { model: this.current.model, switchedToFallback: this.switched, turns: structuredClone(this.turns) }; }
  /** TGM S3a-2b (review #756): the restored history's text blocks rewritten in place (OFF switch-back drops ON-written source-visual refs). */
  rewriteTexts(rewrite: (text: string) => string): number {
    let changed = 0;
    for (const turn of this.turns) for (const block of turn.blocks) {
      if (block.type !== "text") continue;
      const next = rewrite(block.text);
      if (next !== block.text) { block.text = next; changed++; }
    }
    return changed;
  }

  async send(blocks: TurnBlock[], signal?: AbortSignal): Promise<ModelReply> {
    const before = this.turns.length;
    this.turns.push({ role: "user", blocks });
    let reply: ModelReply;
    try {
      reply = await this.completeWithFallback(signal);
    } catch (error) {
      this.turns.length = before; // a sikertelen forduló teljesen kikerül — újraküldhető
      throw error;
    }
    this.turns.push({ role: "assistant", blocks: [{ type: "text", text: reply.text }] });
    // Review #259: a használat-napló hibája nem ronthatja el a már sikeres fordulót (és az átiratot).
    try { this.opts.onUsage?.(reply); } catch { /* telemetria — a gyártás megy tovább */ }
    return reply;
  }

  private async completeWithFallback(signal?: AbortSignal): Promise<ModelReply> {
    const attempts = this.opts.attempts ?? 2;
    let last: unknown;
    for (let i = 0; i < attempts; i++) {
      try { return await this.current.complete(this.system, this.turns, signal); }
      catch (error) {
        last = error;
        if (!isUnavailable(error) || signal?.aborted) throw error;
      }
    }
    if (!this.switched && this.fallback && this.current !== this.fallback) {
      const reason = last instanceof Error ? last.message.slice(0, 200) : String(last);
      this.opts.onFallback?.(`${this.current.model} nem elérhető (${reason}) — ${this.fallback.model} viszi tovább a teljes beszélgetéssel.`);
      this.current = this.fallback;
      this.switched = true;
      return this.current.complete(this.system, this.turns, signal);
    }
    throw last;
  }
}

/** Az éles beszélgetés a környezet kulcsaival: Opus 5.6 elsődleges, GPT-6.3 Astra tartalék (kulcs nélküli modell kimarad). */
export function createLessonConversation(system: string, opts: ConstructorParameters<typeof LessonConversation>[3] & { effort?: SingleRunEffort } = {}, env: NodeJS.ProcessEnv = process.env): LessonConversation {
  // Review #259: az üres / csak szóközös kulcs hiányzó kulcs (mint a studio-provider.ts-ben).
  const key = (...values: Array<string | undefined>) => values.map((v) => v?.trim()).find((v) => !!v);
  const anthropicKey = key(env.AI_INTEGRATIONS_ANTHROPIC_API_KEY);
  const openaiKey = key(env.AI_INTEGRATIONS_OPENAI_API_KEY, env.OPENAI_API_KEY);
  const { effort, ...convOpts } = opts;
  // A régi mentések tartaléka más modell volt (Opus 5.5, korábban Sol). A jelző csak a mostani tartalékra marad érvényes.
  if (convOpts.state?.switchedToFallback && convOpts.state.model !== LESSON_MODELS.fallback) {
    convOpts.state = { ...convOpts.state, switchedToFallback: false };
  }
  return new LessonConversation(system, anthropicKey ? anthropicClient({ apiKey: anthropicKey, ...(effort ? { effort } : {}) }) : null, openaiKey ? openAIClient({ apiKey: openaiKey, ...(effort ? { effort } : {}) }) : null, convOpts);
}

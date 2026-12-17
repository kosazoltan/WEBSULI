import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  attachmentFilesForStudio, attachmentImageBlocks, searchInputOf, searchMessageOf, webResearchAttachmentsSchema, SEARCH_MESSAGE_MAX, type WebResearchAttachments,
} from "../shared/web-research-attachments";
import { webResearchChatSchema } from "../server/studio/web-research-agent";
import { generateWebStudioLesson, type StudioRunView, type WebStudioDeps } from "../server/studio/web-studio-handoff";
import type { ResearchObserver } from "../server/studio/web-research-runner";
import type { OneStepRequest } from "../server/studio/one-step";
import type { WebResearchEvent } from "../server/studio/web-research-agent";
import type { FetchedTeachingSource } from "../server/studio/web-teaching-review";

/* WEB-GYARTAS-MELLEKLET (docs/specs/2026-12-11-web-gyartas-melleklet.md, tulajdonos #382): photo / document / link attachments
   for the web-sourced manufacture — they steer the search and become primary sources of the lesson. */

const PNG = "data:image/png;base64,iVBORw0KGgo=";
const PDF = "data:application/pdf;base64,JVBERi0xLjQ=";
const att: WebResearchAttachments = {
  links: ["https://pelda.hu/tortek-tankonyv"],
  files: [
    { name: "jegyzet.txt", kind: "text", content: "Törtek: számláló, nevező, egyszerűsítés, bővítés. A tört értéke nem változik." },
    { name: "tankonyv-oldal.jpg", kind: "image", content: PNG },
    { name: "feladatlap.pdf", kind: "pdf", content: PDF },
  ],
};

test("A5: schema limits — 10 links, 6 files, http(s) only, unique names; the chat schema carries the attachments", () => {
  assert.equal(webResearchAttachmentsSchema.safeParse(att).success, true);
  assert.equal(webResearchAttachmentsSchema.safeParse({ links: Array.from({ length: 11 }, (_, i) => `https://a.hu/${i}`) }).success, false);
  assert.equal(webResearchAttachmentsSchema.safeParse({ files: Array.from({ length: 7 }, (_, i) => ({ name: `f${i}.txt`, kind: "text", content: "x" })) }).success, false);
  assert.equal(webResearchAttachmentsSchema.safeParse({ links: ["ftp://a.hu/x"] }).success, false);
  assert.equal(webResearchAttachmentsSchema.safeParse({ links: ["javascript:alert(1)"] }).success, false);
  assert.equal(webResearchAttachmentsSchema.safeParse({ files: [{ name: "a.txt", kind: "text", content: "1" }, { name: "a.txt", kind: "text", content: "2" }] }).success, false);
  assert.equal(webResearchAttachmentsSchema.safeParse({ files: [{ name: "a.pdf", kind: "pdf", content: "x".repeat(13_000_000) }, { name: "b.pdf", kind: "pdf", content: "x".repeat(13_000_000) }] }).success, false, "total payload bound");
  const chat = webResearchChatSchema.safeParse({ message: "Törtek 5. osztály", classroom: 5, attachments: att });
  assert.equal(chat.success, true);
  assert.deepEqual(chat.success && chat.data.attachments?.links, att.links);
});

test("A1 + A3: the search message — unchanged without attachments; with them links, file names and a text excerpt, ≤ 8000", () => {
  assert.equal(searchMessageOf("Törtek 5. osztály", undefined), "Törtek 5. osztály");
  assert.equal(searchMessageOf("Törtek 5. osztály", { links: [], files: [] }), "Törtek 5. osztály");
  const m = searchMessageOf("Törtek 5. osztály", att);
  assert.ok(m.startsWith("Törtek 5. osztály"), "the request leads, never cut");
  for (const part of ["https://pelda.hu/tortek-tankonyv", "jegyzet.txt", "tankonyv-oldal.jpg", "feladatlap.pdf", "számláló, nevező"]) assert.ok(m.includes(part), part);
  const long = searchMessageOf("K".repeat(7900), { files: [{ name: "hosszu.txt", kind: "text", content: "szöveg ".repeat(2000) }] });
  assert.ok(long.length <= SEARCH_MESSAGE_MAX, String(long.length));
  // Review #892: a very long request is shortened so the attachment block keeps ≥ 1500 chars of room.
  assert.ok(long.startsWith("K".repeat(6500)) && long.includes("CSATOLT ANYAGOK") && long.includes("hosszu.txt"), "the block keeps its room");
  const full = searchMessageOf("K".repeat(SEARCH_MESSAGE_MAX), { links: ["https://pelda.hu/x"] });
  assert.ok(full.length <= SEARCH_MESSAGE_MAX && full.includes("https://pelda.hu/x"), "even a maximal request keeps the links");
});

test("Review #892: signed-link secrets never reach the search prompt", () => {
  const m = searchMessageOf("Törtek", { links: ["https://u:pw@cdn.example.com/f.pdf?X-Amz-Signature=abc123&token=s3cret&page=2"] });
  assert.ok(!/abc123|s3cret|u:pw/.test(m), m);
  assert.ok(m.includes("page=2") && m.includes("cdn.example.com/f.pdf"));
});

test("Review #892: renamed attachments stay unique against downloaded and attached names", () => {
  const files = attachmentFilesForStudio({ files: [
    { name: "a-page", kind: "text", content: "1" }, { name: "csatolt-a-page", kind: "text", content: "2" },
  ] }, new Set(["a-page"]));
  assert.equal(new Set(files.map((f) => f.name)).size, 2);
  assert.ok(files.every((f) => f.name !== "a-page"));
});

test("Review #892: the primary-source instruction survives a very long request; Astra keeps the attachment block", async () => {
  const { webStudioInstructions } = await import("../server/studio/web-studio-handoff");
  const out = webStudioInstructions("Q".repeat(5000), true);
  assert.ok(out.length <= 4000 && out.includes("elsődleges forrásai"));
  const { gptGatherRequest } = await import("../server/studio/web-gather-gpt");
  const message = searchMessageOf("R".repeat(500), { links: ["https://pelda.hu/forras"] });
  assert.ok(gptGatherRequest({ message, classroom: 5, attachments: { links: ["https://pelda.hu/forras"] } }).request.includes("https://pelda.hu/forras"));
});

test("Review #892: a failed search still uses the teacher's links; without a usable link it stays fatal", async () => {
  const h = harness({
    gather: async () => { throw new Error("keresés bukott"); },
    fetchLinks: async () => ({ sources: [page("https://pelda.hu/tortek-tankonyv")], failed: ["https://rossz.hu/x"] }),
  });
  await generateWebStudioLesson({ message: "Törtek", classroom: 5, attachments: { links: ["https://pelda.hu/tortek-tankonyv", "https://rossz.hu/x"] } }, h.observer, h.deps);
  assert.equal(h.manufactured.length, 1);
  const h2 = harness({ gather: async () => { throw new Error("keresés bukott"); }, fetchLinks: async () => ({ sources: [], failed: ["https://rossz.hu/x"] }) });
  await assert.rejects(generateWebStudioLesson({ message: "Törtek", classroom: 5, attachments: { links: ["https://rossz.hu/x"] } }, h2.observer, h2.deps), /keresés bukott/);
});

test("Review #892: link downloads are bounded (3 at a time)", async () => {
  const { fetchAttachmentLinks, LINK_CONCURRENCY } = await import("../server/studio/web-attachment-links");
  let live = 0, peak = 0;
  const text = "Törtek egyszerűsítése: a számlálót és a nevezőt osztjuk. ".repeat(6);
  const download = async (url: string) => { live++; peak = Math.max(peak, live); await new Promise((r) => setTimeout(r, 5)); live--; return { url, title: url, text } as never; };
  await fetchAttachmentLinks(Array.from({ length: 9 }, (_, i) => `https://a.hu/${i}`), undefined, download);
  assert.ok(peak <= LINK_CONCURRENCY, String(peak));
});

test("Review #892: the total budget is enforced per batch (an over-budget page is dropped as soon as its batch settles)", async () => {
  const { fetchAttachmentLinks, LINK_CONCURRENCY, LINK_TOTAL_BUDGET } = await import("../server/studio/web-attachment-links");
  const big = "a".repeat(Math.floor(LINK_TOTAL_BUDGET / 2) + 1);
  const urls = Array.from({ length: LINK_CONCURRENCY * 2 }, (_, i) => `https://a.hu/${i}`);
  const out = await fetchAttachmentLinks(urls, undefined, async (url) => ({ url, title: url, text: big }) as never);
  assert.equal(out.sources.length, 1);
  assert.equal(out.failed.length, urls.length - 1);
});

test("Claude search: images and PDFs go as image / document blocks (≤ 4), text files do not", () => {
  const blocks = attachmentImageBlocks(att);
  assert.deepEqual(blocks.map((b) => b.type), ["image", "document"]);
  assert.deepEqual(blocks[0], { type: "image", source: { type: "base64", media_type: "image/png", data: "iVBORw0KGgo=" } });
  const many = attachmentImageBlocks({ files: Array.from({ length: 6 }, (_, i) => ({ name: `k${i}.png`, kind: "image" as const, content: PNG })) });
  assert.equal(many.length, 4);
  assert.deepEqual(attachmentImageBlocks(undefined), []);
});

test("R4: attached files go first to the Studio with unique names", () => {
  const files = attachmentFilesForStudio(att, new Set(["jegyzet.txt"]));
  assert.deepEqual(files.map((f) => f.name), ["csatolt-jegyzet.txt", "tankonyv-oldal.jpg", "feladatlap.pdf"]);
});

const page = (url: string, text = "Törtek egyszerűsítése: a számlálót és a nevezőt ugyanazzal a számmal osztjuk. ".repeat(5)): FetchedTeachingSource => ({ url, title: url, text });
function harness(over: Partial<WebStudioDeps> = {}) {
  const manufactured: OneStepRequest[] = [];
  const gathered: string[] = [];
  const events: WebResearchEvent[] = [];
  const done: StudioRunView = { phase: "done", detail: null, error: null, lessonId: "l1", htmlFileId: "h1" };
  const deps: WebStudioDeps = {
    gather: async (input) => { gathered.push(input.message); return { downloaded: [page("https://kereses.hu/1"), page("https://pelda.hu/tortek-tankonyv")] }; },
    manufacture: async (_runId, data) => { manufactured.push(data); },
    read: async () => done,
    sleep: () => Promise.resolve(),
    ...over,
  };
  const observer: ResearchObserver = { userId: "t", jobId: "job-1", onEvent: (e) => events.push(e), async onStudioRun() {} };
  return { deps, observer, manufactured, gathered, events };
}

test("A1: without attachments the search and the Studio data are the old ones", async () => {
  const h = harness();
  await generateWebStudioLesson({ message: "Törtek 5. osztály", classroom: 5 }, h.observer, h.deps);
  assert.deepEqual(h.gathered, ["Törtek 5. osztály"]);
  assert.ok(h.manufactured[0].files.every((f) => f.kind === "text" && f.content.startsWith("Forrás: https://")));
});

test("Review #892: failed links are masked before the status limit, including repeated handoff notices", async () => {
  const links = ["https://cdn.example.hu/a?token=" + "PLACEHOLDER".repeat(40), "https://cdn.example.hu/b?page=2&sig=EXAMPLE#PRIVATE"];
  const h = harness({ fetchLinks: async () => ({ sources: [], failed: links }) });
  await generateWebStudioLesson({ message: "Törtek", classroom: 5, attachments: { links } }, h.observer, h.deps);
  const notices = h.events.flatMap((e) => e.type === "status" && e.message.includes("cdn.example.hu") ? [e.message] : []);
  assert.ok(notices.length >= 2);
  for (const notice of notices) assert.ok(notice.includes("a?token=REDACTED, https://cdn.example.hu/b?page=2&sig=REDACTED"));
  assert.doesNotMatch(JSON.stringify(h.events), /PLACEHOLDER|EXAMPLE|PRIVATE/);
});

test("A2 + A4: attached files first, then the downloaded link, then the search pages (the link once); a bad link is named", async () => {
  const fetched: string[][] = [];
  const h = harness({
    fetchLinks: async (links) => { fetched.push(links); return { sources: [page("https://pelda.hu/tortek-tankonyv")], failed: ["https://rossz.hu/x"] }; },
  });
  await generateWebStudioLesson({ message: "Törtek 5. osztály", classroom: 5, attachments: { ...att, links: [...att.links!, "https://rossz.hu/x"] } }, h.observer, h.deps);
  assert.deepEqual(fetched, [["https://pelda.hu/tortek-tankonyv", "https://rossz.hu/x"]]);
  assert.ok(h.gathered[0].includes("CSATOLT ANYAGOK"), "the search got the attachment context");
  const files = h.manufactured[0].files;
  assert.deepEqual(files.slice(0, 3).map((f) => f.name), ["jegyzet.txt", "tankonyv-oldal.jpg", "feladatlap.pdf"]);
  const webFiles = files.slice(3).map((f) => f.content.split("\n")[0]);
  assert.deepEqual(webFiles, ["Forrás: https://pelda.hu/tortek-tankonyv", "Forrás: https://kereses.hu/1"], "link first, no duplicate");
  assert.match(h.manufactured[0].instructions ?? "", /csatolt/i);
  assert.ok(h.events.some((e) => e.type === "status" && /rossz\.hu/.test(e.message)), "the failed link is named");
});

test("R5: the panel sends attachments and keeps file contents out of browser storage", () => {
  const src = readFileSync(new URL("../client/src/components/studio/WebResearchAgentPanel.tsx", import.meta.url), "utf8");
  assert.match(src, /attachments/);
  assert.match(src, /data-testid="web-research-attach-files"/);
  assert.match(src, /data-testid="web-research-links"/);
  const pendingType = /type PendingResearch = \{[^}]*\}/.exec(src)?.[0] ?? "";
  assert.ok(pendingType && !pendingType.includes("attachments"), "the stored pending run never carries file contents");
  assert.match(src, /attachmentsRef\.current/);
});

test("R3: link download — error page / too short / thrown link is failed, a visual page stays, duplicates once", async () => {
  const { fetchAttachmentLinks } = await import("../server/studio/web-attachment-links");
  const long = "A törtek egyszerűsítésekor a számlálót és a nevezőt ugyanazzal a számmal osztjuk. ".repeat(4);
  const pages: Record<string, unknown> = {
    "https://jo.hu/a": { url: "https://jo.hu/a", title: "Törtek", text: long },
    "https://jo.hu/a#x": { url: "https://jo.hu/a", title: "Törtek", text: long },
    "https://rovid.hu": { url: "https://rovid.hu", title: "r", text: "rövid" },
    "https://kep.hu": { url: "https://kep.hu", title: "kép", text: "", images: [{ url: "https://kep.hu/1.png", alt: "tört" }] },
    "https://404.hu": { url: "https://404.hu", title: "404 Not Found", text: "404 Not Found — the page you requested could not be found. ".repeat(5) },
  };
  const download = async (url: string) => { if (url === "https://dob.hu") throw new Error("ECONNREFUSED"); return pages[url] as never; };
  const out = await fetchAttachmentLinks(["https://jo.hu/a", "https://jo.hu/a#x", "https://rovid.hu", "https://kep.hu", "https://404.hu", "https://dob.hu"], undefined, download);
  assert.deepEqual(out.sources.map((s) => s.url), ["https://jo.hu/a", "https://kep.hu"]);
  assert.deepEqual(out.failed, ["https://rovid.hu", "https://404.hu", "https://dob.hu"]);
});

test("R3: a signed link's token never reaches the downloaded source (url / fallback title)", async () => {
  const { fetchAttachmentLinks } = await import("../server/studio/web-attachment-links");
  const long = "A törtek egyszerűsítésekor a számlálót és a nevezőt ugyanazzal a számmal osztjuk. ".repeat(4);
  const signed = "https://cdn.example.hu/a.pdf?token=SECRETVALUE&page=2";
  const out = await fetchAttachmentLinks([signed], undefined, async (url) => ({ url, title: "", text: long }) as never);
  assert.equal(out.sources.length, 1);
  assert.doesNotMatch(JSON.stringify(out.sources), /SECRETVALUE/);
  const fallback = await fetchAttachmentLinks([signed], undefined, async (url) => ({ url, title: url, text: long }));
  assert.equal(fallback.sources[0].title, "https://cdn.example.hu/a.pdf?token=REDACTED&page=2");
});

test("R3: the panel blocks sending while a file pick is still being read", () => {
  const src = readFileSync(new URL("../client/src/components/studio/WebResearchAgentPanel.tsx", import.meta.url), "utf8");
  assert.match(src, /readingCount > 0\) return;/);
  assert.match(src, /isLoading=\{isLoading \|\| isSaving \|\| readingCount > 0\}/);
});

test("#892 + #907: Astra és Opus ugyanazt a képet és PDF-et látja, a kulcs a fájl tartalmát is megkülönbözteti", async () => {
  const { gptGatherCheckpointInput, gptSearchInput } = await import("../server/studio/web-gather-gpt");
  const input = searchInputOf({ message: "Törtek", classroom: 5, attachments: att });
  const blocks = attachmentImageBlocks(att);
  assert.deepEqual(blocks.map((b) => b.type), ["image", "document"]);
  assert.deepEqual(gptSearchInput(input.message, att), [{ role: "user", content: [
    { type: "input_image", image_url: PNG },
    { type: "input_file", filename: "feladatlap.pdf", file_data: PDF },
    { type: "input_text", text: input.message },
  ] }]);
  assert.equal(gptSearchInput("Törtek"), "Törtek");
  const key = gptGatherCheckpointInput(input, "gpt-6.3-astra");
  const changed = structuredClone(input);
  changed.attachments.files![1].content = PNG.replace("iVB", "jVB");
  assert.notDeepEqual(gptGatherCheckpointInput(changed, "gpt-6.3-astra"), key);
  assert.deepEqual(gptGatherCheckpointInput(structuredClone(input), "gpt-6.3-astra"), key);
  assert.ok(!JSON.stringify(key).includes(PNG));
  assert.ok(!("attachmentHash" in gptGatherCheckpointInput({ message: "Törtek", classroom: 5 }, "gpt-6.3-astra")));
});

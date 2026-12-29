import { expect, test, type Page } from "@playwright/test";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

// F24 (docs/specs/2026-12-29-f24-videofilm.md): a vegyes videófilm valódi böngészőben, a próbaoldalon. CLIP_SHOTS=<mappa>: képernyőképek.
test.use({ serviceWorkers: "block", launchOptions: { args: ["--autoplay-policy=no-user-gesture-required"] } });
const SHOTS = process.env.CLIP_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const SECONDS = 2, N = 7, id = (c: string) => c.repeat(32);
const video = readFileSync(path.resolve(import.meta.dirname, "fixtures/movie-minta.webm"));
const clip = { v: 5, kind: "movie", band: "studio", title: "Két pizza, egy igazság", steps: Array.from({ length: N }, (_, i) => ({ say: `Ez a kisfilm ${"abcdefg"[i]} jelű próbamondata.`, label: i % 2 ? null : `Felirat ${i + 1}`, alt: `Kép ${i + 1}`, audio: id("a"), ms: SECONDS * 1000, image: id("b"), ...(i === 1 ? {} : { video: id("c") }), key: i < 3 })) };

/** Néma, de valódi hang (WAV): a filmet a mesélő hangja viszi. */
function silence(seconds: number): Buffer {
  const rate = 8000, b = Buffer.alloc(44 + rate * seconds, 128);
  b.write("RIFF", 0); b.writeUInt32LE(36 + rate * seconds, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write("data", 36); b.writeUInt32LE(rate * seconds, 40);
  return b;
}
async function open(page: Page, brokenVideo = false) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/tmp/lesson-clips2.json", (route) => route.fulfill({ json: { clips: [{ sectionIndex: 0, clip }], pending: false } }));
  await page.route("**/api/lesson-clips/media/**", (route) => {
    const url = route.request().url();
    if (url.includes(id("a"))) return route.fulfill({ contentType: "audio/wav", headers: { "accept-ranges": "bytes" }, body: silence(SECONDS) });
    if (url.includes(id("c"))) return brokenVideo ? route.fulfill({ status: 404, body: "" }) : route.fulfill({ contentType: "video/webm", headers: { "accept-ranges": "bytes" }, body: video });
    return route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"><rect width="1280" height="720" fill="#386"/></svg>' });
  });
  await page.goto("/__lesson-runtime-probe?fusion=1&clips2=1");
  await page.getByTestId("clip-play-0").click({ timeout: 20_000 });
  await expect(page.getByTestId("clip-player")).toHaveAttribute("data-clip-kind", "movie");
  return errors;
}

test("a film a hanggal halad, a mozgókép megy és szünetel, a felirat a képen van, a végén újraindítható", async ({ page }) => {
  const heavy: string[] = [];
  page.on("request", (r) => { if (/CodeClipPlayer|three/.test(r.url())) heavy.push(r.url()); });
  const errors = await open(page), player = page.getByTestId("clip-player"), film = page.getByTestId("clip-film");
  await expect(page.getByTestId("clip-caption")).toHaveText(clip.steps[0].say);
  await expect(page.getByTestId("movie-label")).toHaveText("Felirat 1");
  await expect.poll(() => film.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 5000 }).toBeGreaterThan(0.2);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "videofilm-asztali.png") });
  await page.getByTestId("clip-toggle").click();
  await expect(player).toHaveAttribute("data-state", "paused");
  expect(await film.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
  await page.getByTestId("clip-toggle").click();
  // A második jelenetnek nincs mozgóképe: a kezdőkép megy lassú kameramozgással.
  await expect(player).toHaveAttribute("data-step", "1", { timeout: 15_000 });
  await expect(film).toHaveCount(0);
  await expect(player).toHaveAttribute("data-audio", "mp3");
  await expect(player).toHaveAttribute("data-step", "2", { timeout: 15_000 });
  for (let i = 0; i < N && (await player.getAttribute("data-step")) !== String(N - 1); i++) await page.getByTestId("clip-next").click();
  await expect(player).toHaveAttribute("data-state", "finished", { timeout: 10_000 });
  await page.getByTestId("clip-toggle").click();
  await expect(player).toHaveAttribute("data-step", "0");
  await page.getByTestId("clip-close").click();
  await expect(player).toHaveCount(0);
  expect(errors).toEqual([]);
  expect(heavy).toEqual([]);
});

test("telefonon a mondat a kép alatt áll, semmi nem lóg ki; hibás mozgóképnél a kép marad", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 720 });
  const errors = await open(page, true);
  await expect(page.getByTestId("clip-film")).toHaveCount(0, { timeout: 5000 });
  const stage = (await page.getByTestId("clip-stage").boundingBox())!, caption = (await page.getByTestId("clip-caption").boundingBox())!, label = (await page.getByTestId("movie-label").boundingBox())!;
  expect(caption.y).toBeGreaterThanOrEqual(stage.y + stage.height - 1);
  expect(label.x + label.width).toBeLessThanOrEqual(stage.x + stage.width);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "videofilm-telefon.png") });
  expect(errors).toEqual([]);
});

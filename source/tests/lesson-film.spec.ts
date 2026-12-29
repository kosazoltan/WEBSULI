import { expect, test, type Page } from "@playwright/test";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

// F21 (docs/specs/2026-12-29-f21-jelenet-film.md): a jelenet-film valódi böngészőben, a próbaoldalon. CLIP_SHOTS=<mappa>: képernyőképek.
test.use({ serviceWorkers: "block", launchOptions: { args: ["--autoplay-policy=no-user-gesture-required"] } });
const SHOTS = process.env.CLIP_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const film = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "fixtures/film-pite.json"), "utf8")) as { title: string; cast: unknown[]; lines: Array<{ say: string; acts: unknown[] }> };
const SECONDS = 2;
const clip = { v: 4, kind: "film", band: "studio", family: "studio", title: film.title, cast: film.cast, steps: film.lines.map((l) => ({ ...l, audio: "a".repeat(32), ms: SECONDS * 1000 })) };

/** Néma, de valódi hang (WAV): a film a hang saját órájához igazodik. */
function silence(seconds: number): Buffer {
  const rate = 8000, b = Buffer.alloc(44 + rate * seconds, 128);
  b.write("RIFF", 0); b.writeUInt32LE(36 + rate * seconds, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write("data", 36); b.writeUInt32LE(rate * seconds, 40);
  return b;
}
async function open(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/tmp/lesson-clips2.json", (route) => route.fulfill({ json: { clips: [{ sectionIndex: 0, clip }], pending: false } }));
  await page.route("**/api/lesson-clips/media/**", (route) => route.fulfill({ contentType: "audio/wav", headers: { "accept-ranges": "bytes" }, body: silence(SECONDS) }));
  await page.goto("/__lesson-runtime-probe?fusion=1&clips2=1");
  await page.getByTestId("clip-play-0").click({ timeout: 20_000 });
  await expect(page.getByTestId("clip-player")).toHaveAttribute("data-clip-kind", "film");
  return errors;
}
const transforms = (page: Page) => page.getByTestId("film-svg").evaluate((svg) => [...svg.querySelectorAll(":scope > g > g")].map((g) => `${g.getAttribute("transform")}|${g.getAttribute("opacity")}`).join("\n"));

test("a film a hanggal halad, a szereplők mozognak, a végén újraindítható; a `three` nem töltődik be", async ({ page }) => {
  const heavy: string[] = [];
  page.on("request", (r) => { if (/CodeClipPlayer|three/.test(r.url())) heavy.push(r.url()); });
  const errors = await open(page), player = page.getByTestId("clip-player");
  await expect(page.getByTestId("clip-caption")).toContainText(film.lines[0].say);
  const first = await transforms(page);
  await expect.poll(() => transforms(page), { timeout: 5000 }).not.toBe(first);
  await expect(player).toHaveAttribute("data-step", "2", { timeout: 15_000 });
  await expect(player).toHaveAttribute("data-audio", "mp3");
  // A táblára addigra felkerült a 3/4.
  await expect(page.getByTestId("film-svg").locator("text", { hasText: /^4$/ })).toBeVisible();
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "film-asztali.png") });
  await page.getByTestId("clip-toggle").click();
  await expect(player).toHaveAttribute("data-state", "paused");
  const held = await transforms(page);
  await page.waitForTimeout(400);
  expect(await transforms(page)).toBe(held);
  await page.getByTestId("clip-toggle").click();
  for (let i = 0; i < film.lines.length && (await player.getAttribute("data-step")) !== String(film.lines.length - 1); i++) await page.getByTestId("clip-next").click();
  await expect(player).toHaveAttribute("data-state", "finished", { timeout: 10_000 });
  await page.getByTestId("clip-toggle").click();
  await expect(player).toHaveAttribute("data-step", "0");
  await page.getByTestId("clip-close").click();
  await expect(player).toHaveCount(0);
  expect(errors).toEqual([]);
  expect(heavy).toEqual([]);
});

test("telefonon a szöveg a kép alatt áll, és semmi nem lóg ki", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 720 });
  const errors = await open(page);
  const stage = (await page.getByTestId("clip-stage").boundingBox())!, caption = (await page.getByTestId("clip-caption").boundingBox())!;
  expect(caption.y).toBeGreaterThanOrEqual(stage.y + stage.height - 1);
  expect(stage.width).toBeLessThanOrEqual(360);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "film-telefon.png") });
  expect(errors).toEqual([]);
});

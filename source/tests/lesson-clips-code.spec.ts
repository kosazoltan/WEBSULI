import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { FIXTURE_DRAFT_CINEMA, FIXTURE_DRAFT_PLAY, FIXTURE_DRAFT_STUDIO, fixtureCodeClip } from "../shared/fixtures/code-clip";

// KISFILM-KODBOL K2 (docs/specs/2026-11-30-kisfilm-kodbol.md): a kódos (Three.js) kisfilm valódi böngészőben, a próbaoldalon.
// CLIP_SHOTS=<mappa>: lépésenkénti képernyőképek a szemrevételezéshez.
test.use({ serviceWorkers: "block" });
const SHOTS = process.env.CLIP_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const play = fixtureCodeClip(FIXTURE_DRAFT_PLAY, { band: "explorer", family: "play", variant: "play-sziget" });
const studio = fixtureCodeClip(FIXTURE_DRAFT_STUDIO, { band: "studio", family: "studio", variant: "studio-millimeter" });
const cinema = fixtureCodeClip(FIXTURE_DRAFT_CINEMA, { band: "future", family: "cinema", variant: "cinema-terkep" });
const v2 = { v: 2, band: "laboratory", title: "Videós próba", shots: [{ image: "1".repeat(32), alt: "Rajzolt kép" }, { image: "2".repeat(32), alt: "Második kép" }],
  scenes: [0, 1, 2].map((i) => ({ say: `A videós kisfilm ${i + 1}. jelenete a rajzolt képen.`, shot: i % 2, camera: "in", overlay: i === 0 ? { kind: "title", text: "Videós próba" } : undefined })) };
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

/** A kisfilm-válasz és a média csonkja; a felolvasás-hang „lóg” (a lépés így nem lép magától tovább, a falióra viszi az ábrát). */
async function serve(page: Page, clips: unknown[]) {
  await page.route("**/tmp/lesson-clips2.json", (route) => route.fulfill({ json: { clips: clips.map((clip, sectionIndex) => ({ sectionIndex, clip })), pending: false } }));
  await page.route("**/api/lesson-clips/media/**", (route) => route.fulfill({ contentType: "image/png", body: PIXEL }));
  await page.route("**/api/tts/**", () => undefined);
}
const player = (page: Page) => page.getByTestId("clip-player");

for (const [name, clip] of [["play (1–4.)", play], ["studio (5–8.)", studio], ["cinema (9–12.)", cinema]] as const) {
  test(`kódos kisfilm — ${name}: WebGL-színpad, felirat, lépésváltás, nincs konzolhiba`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error" && !/tts|Failed to load resource/i.test(m.text())) errors.push(m.text()); });
    const lazyRequests: string[] = [];
    page.on("request", (r) => { if (/CodeClipPlayer|clips\/code\//.test(r.url())) lazyRequests.push(r.url()); });
    await serve(page, [clip]);
    await page.goto("/__lesson-runtime-probe?fusion=1&clips2=1");
    await expect(page.getByTestId("clip-play-0")).toBeVisible();
    // A lejátszó (és a `three`) csak a gombnyomásra töltődik.
    expect(lazyRequests).toEqual([]);
    await page.getByTestId("clip-play-0").click();
    await expect(player(page)).toHaveAttribute("data-clip-kind", "code");
    expect(lazyRequests.length).toBeGreaterThan(0);
    await expect(player(page)).toHaveAttribute("data-family", clip.family);
    await expect(player(page)).toHaveAttribute("data-render", "webgl", { timeout: 15000 });
    await expect(page.getByTestId("clip-caption")).toHaveText(clip.steps[0].say);
    await page.waitForTimeout(1800);
    const shot = await page.getByTestId("clip-stage").screenshot(SHOTS ? { path: path.join(SHOTS, `${clip.family}-0.png`) } : {});
    expect(shot.length, "a színpad nem üres (tartalmas kép)").toBeGreaterThan(20_000);
    for (let i = 1; i < clip.steps.length; i++) {
      await page.getByTestId("clip-next").click();
      await expect(player(page)).toHaveAttribute("data-step", String(i));
      await expect(player(page)).toHaveAttribute("data-role", clip.steps[i].role);
      await expect(page.getByTestId("clip-caption")).toHaveText(clip.steps[i].say);
      if (SHOTS) { await page.waitForTimeout(1600); await page.getByTestId("clip-stage").screenshot({ path: path.join(SHOTS, `${clip.family}-${i}.png`) }); }
    }
    await page.getByTestId("clip-cc").click();
    await expect(page.getByTestId("clip-caption")).toHaveCount(0);
    await page.getByTestId("clip-close").click();
    await expect(player(page)).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test("vegyes lista: a kódos kisfilm után a videós következik", async ({ page }) => {
  await serve(page, [cinema, v2]);
  await page.goto("/__lesson-runtime-probe?fusion=1&clips2=1");
  await page.getByTestId("clip-play-all").click();
  await expect(player(page)).toHaveAttribute("data-clip-kind", "code");
  for (let i = 1; i < cinema.steps.length; i++) await page.getByTestId("clip-next").click();
  await expect(player(page)).toHaveAttribute("data-step", String(cinema.steps.length - 1));
  await page.getByTestId("clip-next").click();
  await expect(player(page)).not.toHaveAttribute("data-clip-kind", "code");
  await expect(player(page)).toHaveAttribute("data-clip-band", "laboratory");
});

test("vegyes lista (review #724): a videós szakasz végén a Következő gomb a kódos kisfilmre lép; a végén az összefoglaló marad", async ({ page }) => {
  await serve(page, [v2, play]);
  await page.goto("/__lesson-runtime-probe?fusion=1&clips2=1");
  await page.getByTestId("clip-play-all").click();
  await expect(player(page)).toHaveAttribute("data-clip-band", "laboratory");
  for (let i = 1; i < v2.scenes.length; i++) await page.getByTestId("clip-next").click();
  await expect(page.getByTestId("clip-next")).toBeEnabled();
  await page.getByTestId("clip-next").click();
  await expect(player(page)).toHaveAttribute("data-clip-kind", "code");
  for (let i = 1; i < play.steps.length; i++) await page.getByTestId("clip-next").click();
  await expect(player(page)).toHaveAttribute("data-role", "recap");
  await expect(page.getByTestId("clip-next")).toBeDisabled();
});

test("telefonon (álló képernyő, gyenge minőség): a színpad és a felirat a képernyőn belül", async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 915 });
  await serve(page, [studio]);
  await page.goto("/__lesson-runtime-probe?fusion=1&clips2=1&look=low");
  await page.getByTestId("clip-play-0").click();
  await expect(player(page)).toHaveAttribute("data-render", "webgl", { timeout: 15000 });
  await expect(player(page)).toHaveAttribute("data-quality", /low/);
  const stage = await page.getByTestId("clip-stage").boundingBox();
  const cap = await page.getByTestId("clip-caption").boundingBox();
  expect(stage && stage.width <= 412 && stage.x >= 0).toBeTruthy();
  expect(cap && cap.y + cap.height <= 915).toBeTruthy();
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "mobil.png") });
});

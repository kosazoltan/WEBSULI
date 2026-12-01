import { expect, test, type Page } from "@playwright/test";

/**
 * Websuli Design (docs/specs/2026-10-16-websuli-design.md) — az öt évfolyamsávos arculat VALÓDI renderben, a négyfüles
 * fúziós leckén: téma, felső sáv, törzsszöveg-méret, gombkontraszt, magyar ékezetek, kilógásmentesség 390 / 768 / 1440 px-en.
 * Képernyőkép témánként és szélességenként a test-results/websuli-design/ alá (a képet meg is kell nézni).
 */

test.use({ serviceWorkers: "block" });
// Arculati bank S2: a lejátszó képei az /api/design-assets-ről jönnek. A teszt ne függjön a (helyben éles) adatbázistól: azonnali
// 404 → a lejátszó a katalógus statikus fájljára vált (ugyanaz a kép), így a mérés gyors és determinisztikus.
test.beforeEach(async ({ page }) => { await page.route("**/api/design-assets/**", route => route.fulfill({ status: 404, json: { message: "teszt" } })); });

const THEMES = [
  { classroom: 1, id: "explorer", name: "Felfedező világ", minPx: 22, motto: "Kíváncsiság • Játék • Alapok" },
  { classroom: 4, id: "adventure", name: "Tudás kalandjai", minPx: 19, motto: "Fedezz fel • Próbáld ki • Fejlődj" },
  { classroom: 7, id: "studio", name: "Kreatív stúdió", minPx: 17, motto: "Gondolkodj • Alkoss • Oldj meg" },
  { classroom: 9, id: "laboratory", name: "Digitális tudáslabor", minPx: 16, motto: "Elemezz • Kísérletezz • Valósítsd meg" },
  { classroom: 11, id: "future", name: "Jövőtervező", minPx: 16, motto: "Tudás • Célok • Lehetőségek" },
] as const;

async function contrastOf(page: Page, selector: string) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel) as HTMLElement;
    const rgb = (s: string) => (s.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    const lum = ([r, g, b]: number[]) => { const c = [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
    const st = getComputedStyle(el);
    const [a, b] = [lum(rgb(st.color)), lum(rgb(st.backgroundColor))];
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  }, selector);
}

for (const t of THEMES) {
  test(`${t.classroom}. évfolyam → ${t.id}: felső sáv, olvasható törzsszöveg, kontrasztos gomb, ő/ű, nincs kilógás`, async ({ page }) => {
    const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/__lesson-runtime-probe?fusion=1&classroom=${t.classroom}`);
      await page.evaluate(() => document.fonts.ready);
      const root = page.locator("[data-ws-theme]");
      await expect(root).toHaveAttribute("data-ws-theme", t.id);
      // Dokumentált spec-változás (docs/specs/2026-10-17-websuli-lecke-hos.md): a felső sáv helyett sávfejléc — téma neve és mottó.
      await expect(page.getByTestId("ws-bandhead")).toContainText(t.name);
      await expect(page.getByTestId("ws-bandhead")).toContainText(t.motto);
      // Tulajdonosi kérés 2026-10-18 (docs/specs/2026-10-18-pontos-evfolyam.md): a pontos évfolyam, nem a sáv tartománya.
      await expect(page.locator(".ws-grade")).toHaveText(`${t.classroom}. osztály`);
      await expect(page.getByTestId("ws-bandhead")).not.toContainText(/\d+\s*[–-]\s*\d+\./);
      // A törzsszöveg a téma minimuma (a tananyag-blokk számított mérete).
      const bodyPx = await page.locator(".lesson-block").first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      expect(bodyPx).toBeGreaterThanOrEqual(t.minPx);
      // Review #267: a tényleges tananyagszöveg (bekezdések, összefoglaló kártyák, kérdéscím) is legalább a téma minimuma.
      const smallest = await page.evaluate(() => Math.min(...[...document.querySelectorAll(".lesson-block p:not(.fusion-eyebrow), .lesson-block li, .lesson-recap-card, .fusion-view h3")]
        .filter((el) => (el as HTMLElement).offsetParent !== null).map((el) => parseFloat(getComputedStyle(el).fontSize))));
      expect(smallest).toBeGreaterThanOrEqual(t.minPx);
      // A kiválasztott fül és a felső sáv szövege a mért színekből ≥ 4,5:1.
      // Review #267: a sávot a saját tömör hátterével mérjük (a <strong> háttere átlátszó lenne).
      // A sávfejléc háttere színátmenet: a cím–háttér párokat (title/soft, title/panel) a lesson-design.test.ts méri.
      expect(await contrastOf(page, '.fusion-tabs button[aria-selected="true"]')).toBeGreaterThanOrEqual(4.5);
      // Magyar ő/ű a lecke saját fontjával (nincs tartalékfont-csere a címsorban).
      await expect(page.locator("h1")).toContainText(/[őű]/);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
      await page.screenshot({ path: `test-results/websuli-design/${t.id}-${width}.png`, fullPage: false });
    }
    // A fő gomb (Feladatok fül „Ellenőrzés” / következő) szövegkontrasztja is mérve, ha látható.
    await page.getByRole("tab", { name: "Feladatok", exact: true }).click();
    const primary = page.locator(".fusion-primary").first();
    if (await primary.count()) expect(await contrastOf(page, ".fusion-primary")).toBeGreaterThanOrEqual(4.5);
    expect(errors).toEqual([]);
  });
}

test("a régi élménytéma és díszítőeffekt nem jelenik meg (az arculatot az évfolyam adja)", async ({ page }) => {
  await page.goto("/__lesson-runtime-probe?fusion=1&classroom=4&theme=princess");
  await expect(page.locator("[data-ws-theme]")).toHaveAttribute("data-ws-theme", "adventure");
  await expect(page.locator("[data-experience]")).toHaveAttribute("data-experience", "websuli");
  await expect(page.locator(".lesson-sparkles")).toHaveCount(0);
  await expect(page.locator("[data-flair]")).toHaveCount(0);
});

// Review #267: élmény (borítóábra) nélküli leckén a fejléc nem hagy üres oszlopot, az embléma látszik.
test("borítóábra nélküli lecke: nincs üres második fejlécoszlop, az embléma látható", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/__lesson-runtime-probe?classroom=7");
  // Dokumentált spec-változás (docs/specs/2026-10-17-websuli-lecke-hos.md): az élmény nélküli lecke is kaphat képet a katalógusból.
  // A review #267 védelme marad: nincs üres fejlécoszlop — vagy a kép, vagy az embléma látszik, és a cím kitölti a kártyát.
  await page.locator(".lesson-hero h1").waitFor();
  const hasArt = await page.locator(".lesson-hero .ws-art").count();
  if (hasArt) await expect(page.locator(".lesson-hero .ws-art > img")).toBeVisible();
  // Review #273: kép híján a rajzos tartalék (LessonCoverArt) áll a kép helyén — üres oszlop sosem marad.
  else await expect(page.locator(".lesson-hero .lesson-cover-art")).toBeVisible();
  const cols = await page.locator(".lesson-hero").evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length);
  expect(cols).toBe(1);
  const h1w = await page.locator(".lesson-hero h1").evaluate((el) => el.getBoundingClientRect().width);
  const herow = await page.locator(".lesson-hero").evaluate((el) => el.getBoundingClientRect().width);
  expect(h1w).toBeGreaterThan(herow * 0.6);
});

// Review #267: a Csendes nézet a témás leckén is tompít (a sötét 11–12. o. téma is világos, halk felületre vált).
test("Csendes nézet: a témás lecke a halk palettára vált", async ({ page }) => {
  await page.goto("/__lesson-runtime-probe?fusion=1&classroom=11");
  const root = page.locator("[data-ws-theme]");
  const before = await root.evaluate((el) => getComputedStyle(el).backgroundColor);
  await page.locator(".learning-quiet").first().click();
  await expect(page.locator('.fusion-view[data-quiet="true"]')).toHaveCount(1);
  await expect(root).toHaveCSS("background-color", "rgb(247, 246, 242)");
  expect(before).not.toBe("rgb(247, 246, 242)");
});

// Websuli lecke-hős (docs/specs/2026-10-17-websuli-lecke-hos.md): a katalógusból választott kép betölt, alt szöveggel; kabala csak 1–5.
for (const t of THEMES) {
  test(`${t.classroom}. évfolyam → ${t.id}: a lecke-hős képe a katalógusból, a kabala csak 1–5. évfolyamon`, async ({ page }) => {
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/__lesson-runtime-probe?fusion=1&classroom=${t.classroom}`);
      const art = page.locator(".ws-art > img, .lesson-cover-art").first();
      await expect(art).toBeVisible();
      const loaded = await page.evaluate(() => [...document.querySelectorAll<HTMLImageElement>(".ws-art img")].every(i => i.complete && i.naturalWidth > 0 && i.closest(".ws-mascot") ? true : i.complete && i.naturalWidth > 0 && i.alt.length > 0));
      expect(loaded).toBe(true);
      const mascot = await page.locator(".ws-mascot").count();
      // A portré nem ismétli a rókát, ha a kép maga is a kabalát mutatja (data-kabala).
      const kabalaInPicture = await page.locator(".ws-art[data-kabala]").count();
      if (t.classroom <= 5 && await page.locator(".ws-art").count() && !kabalaInPicture) expect(mascot).toBe(1); else expect(mascot).toBe(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
      await page.screenshot({ path: `test-results/websuli-design/hero-${t.id}-${width}.png` });
    }
  });
}

// docs/specs/2026-10-17-fokuszgyuru-ketszinu.md: billentyűs fókuszban kétszínű gyűrű; a világos témán a sötét belső gyűrű,
// a sötét 11–12. o. témán a borostyán viszi a ≥ 3:1 kontrasztot. Képernyőkép: test-results/websuli-design/focus-<id>.png.
for (const t of [THEMES[0], THEMES[4]]) {
  test(`billentyűs fókusz (${t.id}): kétszínű gyűrű, legalább az egyik szín ≥ 3:1 a háttérhez`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/__lesson-runtime-probe?fusion=1&classroom=${t.classroom}`);
    const selected = '.fusion-tabs button[aria-selected="true"]';
    // FLAKE (2026-11-29, terhelt teljes UI-futás): a hiba pillanatában a lap még a „Betöltés…” állapotban volt (lusta chunk),
    // így a Tab-ciklus az üres oldalon futott. Előbb a fülsor legyen kész — a kontrasztmérés változatlan.
    await page.locator(selected).waitFor({ state: "visible", timeout: 30_000 });
    await page.evaluate(() => document.fonts.ready);
    for (let i = 0; i < 60 && !(await page.evaluate((sel) => document.activeElement?.matches(sel) ?? false, selected)); i++) await page.keyboard.press("Tab");
    const ring = await page.evaluate((sel) => {
      const el = document.activeElement as HTMLElement;
      const st = getComputedStyle(el);
      return { isSelected: el.matches(sel), focusVisible: el.matches(":focus-visible"), outlineColor: st.outlineColor, outlineWidth: st.outlineWidth,
        outlineOffset: st.outlineOffset, boxShadow: st.boxShadow,
        rootBg: getComputedStyle(document.querySelector("[data-ws-theme]")!).backgroundColor,
        tabsBg: getComputedStyle(el.closest(".fusion-tabs")!).backgroundColor };
    }, selected);
    expect(ring.isSelected).toBe(true);
    expect(ring.focusVisible).toBe(true);
    expect([ring.outlineColor, ring.outlineWidth, ring.outlineOffset]).toEqual(["rgb(244, 171, 55)", "3px", "3px"]);
    expect(ring.boxShadow).toContain("rgb(16, 35, 60) 0px 0px 0px 3px");
    expect(ring.boxShadow).toMatch(/inset/);
    const ratio = await page.evaluate(({ colors, backgrounds }) => {
      const rgb = (s: string) => (s.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
      const lum = ([r, g, b]: number[]) => { const c = [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
      const cr = (a: string, b: string) => { const [x, y] = [lum(rgb(a)), lum(rgb(b))]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
      return Math.min(...backgrounds.map((bg) => Math.max(...colors.map((c) => cr(c, bg)))));
    }, { colors: ["rgb(244, 171, 55)", "rgb(16, 35, 60)"], backgrounds: [ring.rootBg, ring.tabsBg] });
    expect(ratio).toBeGreaterThanOrEqual(3);
    const box = await page.locator(".fusion-tabs").boundingBox();
    expect(box).not.toBeNull();
    await page.screenshot({ path: `test-results/websuli-design/focus-${t.id}.png`,
      clip: { x: Math.max(0, box!.x - 24), y: Math.max(0, box!.y - 24), width: Math.min(1440, box!.width + 48), height: box!.height + 48 } });
  });
}

// Review #367: a párosító kijelölt bal eleme billentyűs fókuszban is megtartja a zöld kijelölési gyűrűt (a fókuszgyűrű mellett), és
// aria-pressed állapotot jelez.
test("párosító: a kijelölt elem fókuszban is látható (zöld + sötét gyűrű, aria-pressed)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/__lesson-runtime-probe?fusion=1&classroom=${THEMES[0].classroom}&match=1`);
  const first = page.locator('[data-try="match"] button').first();
  await expect(first).toBeVisible();
  for (let i = 0; i < 120 && !(await first.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(first).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(first).toHaveAttribute("aria-pressed", "true");
  const st = await first.evaluate((el) => ({ shadow: getComputedStyle(el).boxShadow, focus: el.matches(":focus-visible") }));
  expect(st.focus).toBe(true);
  expect(st.shadow).toContain("rgb(16, 185, 129)");
  expect(st.shadow).toContain("rgb(16, 35, 60)");
  await first.screenshot({ path: "test-results/websuli-design/match-selected-focus.png" });
});

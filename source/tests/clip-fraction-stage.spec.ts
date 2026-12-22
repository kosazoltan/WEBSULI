import { test, expect } from "@playwright/test";
import { expansionRecording } from "../client/src/lesson-runtime/clips/code/fraction-stage";
import { codeClipSchema } from "../shared/clip-scene";

test.use({ serviceWorkers: "block" });

// A közzétett fejezet nyolc képi lépése, médiatartalom nélkül.
const scenes = [
  {"role":"hook","ms":6975,"visual":{"kind":"title","text":"A tört bővítése","kicker":"Miért ugyanaz a 2/3 és a 4/6?"}},
  {"role":"terms","ms":7732,"visual":{"kind":"statement","text":"A tört bővítése: a számlálót és a nevezőt ugyanazzal a számmal szorozzuk.","highlight":"ugyanazzal a számmal szorozzuk"}},
  {"role":"rule","ms":7105,"visual":{"kind":"formula","parts":[{"t":"a/b","note":"eredeti tört"},{"t":"· c","note":"mindkét részt szorozzuk"},{"t":"a·c / b·c","note":"bővített tört"}]}},
  {"role":"why","ms":7105,"visual":{"kind":"compare","left":"3 szelet, ebből 2 kivéve: 2/3","right":"6 szelet, ebből 4 kivéve: 4/6","verdict":"Ugyanannyi torta, csak kisebb szeletekkel."}},
  {"role":"proof","ms":9169,"visual":{"kind":"steps","items":["2-vel bővítve: 2 × 2 = 4, 3 × 2 = 6, így 4/6","3-mal bővítve: 2 × 3 = 6, 3 × 3 = 9, így 6/9","2/3 = 4/6 = 6/9"]}},
  {"role":"example","ms":12382,"visual":{"kind":"equation","lines":["3/5 bővítése 4-gyel","számláló: 3 × 4 = 12","nevező: 5 × 4 = 20"],"result":"3/5 = 12/20"}},
  {"role":"mistake","ms":7184,"visual":{"kind":"mistake","wrong":"3/5 bővítése: csak a számláló szorozva 4-gyel","right":"3/5 = 12/20, mindkét részt szorozzuk","why":"Ha csak a számlálót szorozzuk, az érték megváltozik."}},
  {"role":"recap","ms":7732,"visual":{"kind":"recap","bullets":["A bővítés: a számlálót és a nevezőt ugyanazzal szorozzuk.","Az érték nem változik: 2/3 = 4/6 = 6/9.","Példa: 3/5 = 12/20."]}}
];

for (const viewport of [{ width:390, height:844 }, { width:844, height:390 }]) {
  test("B törtábra és felirat a közös hangórán " + viewport.width, async ({ page }) => {
    await page.setViewportSize(viewport);
    const clip = codeClipSchema.parse({v:3, kind:"code", band:"adventure", family:"studio", variant:"studio-ejszakai-atlasz", title:"A tört bővítése",
      steps: scenes.map((s, i) => ({ ...s, ...expansionRecording[i] })) });
    const clips = [{ sectionIndex:0, clip }];
    await page.route("**/tmp/lesson-clips2.json", route => route.fulfill({ json:{ clips, pending:false } }));
    await page.route("**/api/lesson-clips/media/**", route => route.fulfill({ status:200, body:"" }));
    await page.addInitScript(() => {
      Object.defineProperty(HTMLMediaElement.prototype,"currentTime",{
        get(){return Number(document.documentElement.dataset.clock ?? 0);},
        set(t){document.documentElement.dataset.clock=String(t);}
      });
      // Ne indítsunk valódi betöltést a tesztórával. Az üres MP3 késői error eseménye néma módra váltana.
      const get = HTMLMediaElement.prototype.getAttribute;
      HTMLMediaElement.prototype.getAttribute = function(name:string) {
        return get.call(this, name === "src" ? "data-mock-src" : name);
      };
      Object.defineProperty(HTMLMediaElement.prototype,"src",{set(url:string){
        this.setAttribute("data-mock-src",url);
        if(this.preload==="auto" && !this.hasAttribute("data-started"))return;
        document.documentElement.dataset.loads=String(Number(document.documentElement.dataset.loads??0)+1);
      }});
      HTMLMediaElement.prototype.play = function(){this.setAttribute("data-started","1");return Promise.resolve();};
    });
    await page.goto("/__lesson-runtime-probe?fusion=1&clips2=1");
    await expect(page.getByTestId("clip-play-0")).toBeVisible();
    await page.getByTestId("clip-play-0").click();
    const player=page.getByTestId("clip-player");
    await expect(player).toHaveAttribute("data-render","diagram");
    for(let i=0;i<3;i++)await player.getByTestId("clip-next").click();
    // Az óra átállítása után a következő rajzolást is várjuk meg. Egy felirat több képkockán át azonos lehet.
    const seek = (t:number) => page.evaluate(async (v) => {
      document.documentElement.dataset.clock=String(v);
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    },t);
    await seek(2.5);
    const cap=player.getByTestId("clip-caption");
    await expect(cap).toContainText("részek száma");
    const canvas=player.getByTestId("cc-canvas");
    const pixels=()=>canvas.evaluate((el:HTMLCanvasElement)=>el.toDataURL());
    const before=await pixels();
    await seek(6.1);
    await expect(cap).toContainText("egész marad");
    expect(await pixels()).not.toBe(before);
    const box=await canvas.boundingBox(), sub=await cap.boundingBox();
    expect(box!.y+box!.height).toBeLessThanOrEqual(sub!.y+1);
    await expect(player.getByTestId("clip-toggle")).toBeInViewport();
    await seek(2.5);
    await expect(cap).toContainText("részek száma");
    await expect(player).toHaveAttribute("data-audio","mp3");
    expect(await pixels()).toBe(before);
    await player.getByTestId("clip-toggle").click();
    await player.getByTestId("clip-cc").click();
    await expect(cap).toHaveCount(0);
    await seek(6.1);
    await player.getByTestId("clip-cc").click();
    await expect(cap).toContainText("részek száma");
    const loads=()=>page.evaluate(()=>document.documentElement.dataset.loads);
    const pausedLoads=await loads();
    await seek(2.5);
    await player.getByTestId("clip-toggle").click();
    await seek(6.1);
    await expect(cap).toContainText("egész marad");
    expect(await loads()).toBe(pausedLoads);
    await player.getByTestId("clip-toggle").click();
    await player.getByTestId("clip-next").click();
    await player.getByTestId("clip-prev").click();
    await expect(cap).not.toContainText("egész marad");
  });
}

test("A B ábra néma tartaléka a teljes magyarázatot megőrzi a jelenet végéig", async ({ page }) => {
    const clip = codeClipSchema.parse({v:3, kind:"code", band:"adventure", family:"studio", variant:"studio-ejszakai-atlasz", title:"A tört bővítése",
      steps: scenes.map((s, i) => ({ ...s, ...expansionRecording[i] })) });
    const clips = [{ sectionIndex:0, clip }];
    await page.route("**/tmp/lesson-clips2.json", route => route.fulfill({ json:{ clips, pending:false } }));
    await page.route("**/api/lesson-clips/media/**", route => route.abort());
    await page.addInitScript(() => {
      Object.defineProperty(window, "speechSynthesis", { value: undefined });
      HTMLMediaElement.prototype.play = () => Promise.reject(new Error("offline"));
    });
    await page.goto("/__lesson-runtime-probe?fusion=1&clips2=1");
    await page.getByTestId("clip-play-0").click();
    const player = page.getByTestId("clip-player");
    await expect(player).toHaveAttribute("data-audio", "silent");
    await expect(player.getByTestId("clip-caption")).toHaveText(expansionRecording[0].say);
    await expect(player).toHaveAttribute("data-step", "1", { timeout: 12_000 });
    await expect(player.getByTestId("clip-caption")).toHaveText(expansionRecording[1].say);
});

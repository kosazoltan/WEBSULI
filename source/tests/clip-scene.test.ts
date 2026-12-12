import assert from "node:assert/strict";
import test from "node:test";
import { codeClipDraftSchema, codeClipMaxMs, codeClipProblems, codeClipSchema, revealSchedule, visualItems, type CodeClipDraft } from "../shared/clip-scene";
import {
  FIXTURE_DRAFT_CINEMA, FIXTURE_DRAFT_PLAY, FIXTURE_DRAFT_STUDIO, FIXTURE_SOURCE_CINEMA, FIXTURE_SOURCE_PLAY, FIXTURE_SOURCE_STUDIO, fixtureCodeClip,
} from "../shared/fixtures/code-clip";

// KISFILM-KODBOL K1 (docs/specs/2026-11-30-kisfilm-kodbol.md): a kódos kisfilm jelenet-DSL-je szigorú, a tanító ív kötelező.
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

test("a három fixture-forgatókönyv érvényes, és minden kapun átmegy", () => {
  for (const [draft, family, source] of [[FIXTURE_DRAFT_PLAY, "play", FIXTURE_SOURCE_PLAY], [FIXTURE_DRAFT_STUDIO, "studio", FIXTURE_SOURCE_STUDIO], [FIXTURE_DRAFT_CINEMA, "cinema", FIXTURE_SOURCE_CINEMA]] as const) {
    assert.equal(codeClipDraftSchema.safeParse(draft).success, true, draft.title);
    assert.deepEqual(codeClipProblems(draft, family, source, draft.title), [], draft.title);
  }
});

test("a teljes v3 kisfilm érvényes; ismeretlen vagy más korosztályú változat bukik", () => {
  const clip = fixtureCodeClip(FIXTURE_DRAFT_PLAY, { band: "explorer", family: "play", variant: "play-sziget" });
  assert.equal(codeClipSchema.safeParse(clip).success, true);
  assert.equal(codeClipSchema.safeParse({ ...clip, variant: "nincs-ilyen" }).success, false);
  assert.equal(codeClipSchema.safeParse({ ...clip, variant: "cinema-neonvaros" }).success, false);
});

test("a séma minden futtatható / ismeretlen tartalmat elutasít", () => {
  const clip = fixtureCodeClip(FIXTURE_DRAFT_STUDIO, { band: "studio", family: "studio", variant: "studio-pala" });
  const withField = clone(clip) as unknown as { steps: Array<Record<string, unknown>> };
  withField.steps[1].script = "alert(1)";
  assert.equal(codeClipSchema.safeParse(withField).success, false, "ismeretlen mező a lépésben");
  const visualField = clone(clip) as unknown as { steps: Array<{ visual: Record<string, unknown> }> };
  visualField.steps[1].visual.onload = "fetch('/x')";
  assert.equal(codeClipSchema.safeParse(visualField).success, false, "ismeretlen mező az ábrában");
  const kind = clone(clip) as unknown as { steps: Array<{ visual: Record<string, unknown> }> };
  kind.steps[1].visual = { kind: "html", html: "<script>alert(1)</script>" };
  assert.equal(codeClipSchema.safeParse(kind).success, false, "ismeretlen ábrafajta");
  const inf = clone(clip) as unknown as { steps: Array<{ visual: Record<string, unknown> }> };
  inf.steps[1].visual = { kind: "bars", items: [{ label: "a", value: 1e308 * 10 }, { label: "b", value: 2 }] };
  assert.equal(codeClipSchema.safeParse(inf).success, false, "nem véges szám");
  const control = clone(clip);
  control.steps[1].say = "Szöveg\u0007vezérlőkarakterrel, ami nem kerülhet a feliratba.";
  assert.equal(codeClipSchema.safeParse(control).success, false, "vezérlőkarakter");
  assert.equal(codeClipSchema.safeParse({ ...clip, v: 2 }).success, false);
});

test("a tartalmi kapuk: HTML, webcím, új szám, bemutatkozás, jel a kimondott szövegben", () => {
  const html = clone(FIXTURE_DRAFT_PLAY);
  html.steps[1].visual = { kind: "statement", text: "<b>Helyi érték</b> szerint" };
  assert.ok(codeClipProblems(html, "play", FIXTURE_SOURCE_PLAY, "").some((p) => p.includes("HTML")));
  const url = clone(FIXTURE_DRAFT_PLAY);
  url.steps[1].say = "Nézd meg a https://pelda.hu oldalon, hogyan írjuk egymás alá a számokat.";
  assert.ok(codeClipProblems(url, "play", FIXTURE_SOURCE_PLAY, "").some((p) => p.includes("webcím")));
  const number = clone(FIXTURE_DRAFT_PLAY);
  number.steps[4].visual = { kind: "equation", lines: ["7 + 7 = 14"] };
  assert.ok(codeClipProblems(number, "play", FIXTURE_SOURCE_PLAY, "").some((p) => p.includes("14")));
  const intro = clone(FIXTURE_DRAFT_PLAY);
  intro.steps[0].say = "Szia, én Bodza vagyok, és ma az összeadást tanuljuk meg együtt.";
  assert.ok(codeClipProblems(intro, "play", FIXTURE_SOURCE_PLAY, "").some((p) => p.includes("mutatkozzon be")));
  const sign = clone(FIXTURE_DRAFT_PLAY);
  sign.steps[4].say = "Az egyeseknél kezdünk: 5 + 0 = 5, ezt írjuk le az egyesek alá.";
  assert.ok(codeClipProblems(sign, "play", FIXTURE_SOURCE_PLAY, "").some((p) => p.includes("szavakkal")));
});

test("a tanító ív kötelező: kérdés → fogalmak → szabály → miért → példa → hiba → összefoglaló, ebben a sorrendben", () => {
  const noRule: CodeClipDraft = clone(FIXTURE_DRAFT_PLAY);
  noRule.steps[2].role = "terms";
  assert.ok(codeClipProblems(noRule, "play", FIXTURE_SOURCE_PLAY, "").some((p) => p.includes("Hiányzó") && p.includes("\"rule\"")));
  const noWhy = clone(FIXTURE_DRAFT_PLAY);
  noWhy.steps[3].role = "rule";
  assert.ok(codeClipProblems(noWhy, "play", FIXTURE_SOURCE_PLAY, "").some((p) => p.includes("\"why\"")));
  const swapped = clone(FIXTURE_DRAFT_PLAY);
  [swapped.steps[2], swapped.steps[3]] = [swapped.steps[3], swapped.steps[2]];
  assert.ok(codeClipProblems(swapped, "play", FIXTURE_SOURCE_PLAY, "").some((p) => p.includes("sorrend")));
  const order = clone(FIXTURE_DRAFT_PLAY);
  order.steps.reverse();
  const problems = codeClipProblems(order, "play", FIXTURE_SOURCE_PLAY, "");
  assert.ok(problems.some((p) => p.includes("nyitány")) && problems.some((p) => p.includes("összefoglaló")));
  const misplaced = clone(FIXTURE_DRAFT_PLAY);
  misplaced.steps[4].visual = { kind: "mistake", wrong: "5 + 0 = 0", right: "5 + 0 = 5" };
  assert.ok(codeClipProblems(misplaced, "play", FIXTURE_SOURCE_PLAY, "").some((p) => p.includes("\"mistake\" szerepű")));
  const long = clone(FIXTURE_DRAFT_PLAY);
  long.steps[1].say = "Helyi érték szerint írjuk egymás alá a számokat. ".repeat(4);
  assert.ok(codeClipProblems(long, "play", FIXTURE_SOURCE_PLAY, "").some((p) => p.includes("legfeljebb 100")));
  assert.equal(codeClipDraftSchema.safeParse({ ...FIXTURE_DRAFT_PLAY, steps: FIXTURE_DRAFT_PLAY.steps.slice(0, 6) }).success, false, "6 lépés kevés");
});

test("a kisfilm legfeljebb 75 mp", () => {
  const clip = fixtureCodeClip(FIXTURE_DRAFT_STUDIO, { band: "studio", family: "studio", variant: "studio-millimeter" });
  assert.equal(codeClipSchema.safeParse(clip).success, true);
  const long = { ...clip, steps: clip.steps.map((s) => ({ ...s, ms: 9000 })) };
  const parsed = codeClipSchema.safeParse(long);
  assert.equal(parsed.success, false);
  assert.ok(!parsed.success && parsed.error.issues.some((i) => i.message.includes("75 mp")));
});

test("nyelvi kisfilm (natív szegmens) legfeljebb 90 mp — tulajdonosi döntés 2026-12-12", () => {
  const clip = fixtureCodeClip(FIXTURE_DRAFT_STUDIO, { band: "studio", family: "studio", variant: "studio-millimeter" });
  const n = clip.steps.length;
  const word = clip.steps[0].say.split(" ")[0];
  const lang = (ms: number) => ({ ...clip, steps: clip.steps.map((s, i) => ({ ...s, ms, ...(i === 0 ? { langSpans: [{ from: 0, to: word.length, lang: "en" }] } : {}) })) });
  assert.equal(codeClipMaxMs(lang(1000)), 90_000);
  assert.equal(codeClipMaxMs(clip), 75_000);
  assert.equal(codeClipSchema.safeParse(lang(Math.floor(85_000 / n))).success, true, "85 s nyelvi kisfilm érvényes");
  const over = codeClipSchema.safeParse(lang(Math.ceil(92_000 / n)));
  assert.ok(!over.success && over.error.issues.some((i) => i.message.includes("90 mp")));
});

test("revealSchedule: az elem a kimondott szavához igazodik, nem csökken, a lépésen belül marad", () => {
  const step = { say: "Bizonyítékai: összeillő partok, folytatódó kőzetek és azonos ősmaradványok a tenger két oldalán.", visual: { kind: "steps" as const, items: ["Összeillő partok", "Folytatódó kőzetek", "Azonos ősmaradványok"] } };
  const t = revealSchedule(step, 6000);
  assert.equal(t.length, 3);
  assert.ok(t[0] <= 250, `az első elem azonnal: ${t[0]}`);
  assert.ok(t[1] > t[0] && t[2] > t[1], `szavanként később: ${t}`);
  const at = (word: string) => (step.say.toLocaleLowerCase("hu").indexOf(word) / step.say.length) * 6000;
  assert.ok(Math.abs(t[2] - at("azonos")) <= 300, `a harmadik az „azonos” szónál: ${t[2]} vs ${at("azonos")}`);
  const fallback = revealSchedule({ say: "Ez egy mondat, amelyben az ábra szavai nem hangzanak el.", visual: { kind: "cycle", items: ["Párolgás", "Lecsapódás", "Csapadék"] } }, 3000);
  assert.deepEqual([...fallback].sort((a, b) => a - b), fallback);
  assert.ok(fallback.every((x) => x >= 0 && x <= 2700) && new Set(fallback).size === 3, `egyenletes: ${fallback}`);
});

test("revealSchedule: mért szóidő esetén az dönt (nem a karakterarány)", () => {
  const step = { say: "Bizonyítékai: összeillő partok, folytatódó kőzetek és azonos ősmaradványok.", visual: { kind: "steps" as const, items: ["Összeillő partok", "Folytatódó kőzetek", "Azonos ősmaradványok"] },
    words: [{ w: "Bizonyítékai", t: 0 }, { w: "összeillő", t: 900 }, { w: "partok", t: 1300 }, { w: "folytatódó", t: 2600 }, { w: "kőzetek", t: 3100 }, { w: "és", t: 3500 }, { w: "azonos", t: 4700 }, { w: "ősmaradványok.", t: 5100 }] };
  assert.deepEqual(revealSchedule(step, 6000), [250, 2480, 4580]);
});

test("visualItems: minden ábrafajtának van felfedhető eleme", () => {
  for (const draft of [FIXTURE_DRAFT_PLAY, FIXTURE_DRAFT_STUDIO, FIXTURE_DRAFT_CINEMA]) for (const s of draft.steps) assert.ok(visualItems(s.visual).length >= 1, s.visual.kind);
});

test("revealSchedule (review #723): a szám csak teljes tokenként egyezik, ismétlődésnél a későbbi kimondás számít", () => {
  const step = { say: "Előbb 35 jön, majd a 3 következik.", visual: { kind: "equation" as const, lines: ["35", "3"] }, words: [{ w: "Előbb", t: 0 }, { w: "35", t: 1000 }, { w: "jön,", t: 1500 }, { w: "majd", t: 2500 }, { w: "a", t: 3500 }, { w: "3", t: 4000 }, { w: "következik.", t: 4300 }] };
  assert.deepEqual(revealSchedule(step, 6000), [250, 3880]);
  const noWords = revealSchedule({ say: step.say, visual: step.visual }, 6000);
  const at3 = (step.say.indexOf(" 3 ") + 1) / step.say.length * 6000 - 250;
  assert.ok(Math.abs(noWords[1] - at3) < 2, `${noWords} vs ${at3}`);
});

test("K5: a szerepsorrend-hibát a program rendezi (fizetős javító kör nélkül); az összkarakter-plafon 700 / 900 / 900", async () => {
  const { checkCodeDraftAnswer } = await import("../server/lesson-clips-code");
  const { CODE_CLIP_LIMITS } = await import("../shared/clip-scene");
  assert.deepEqual(CODE_CLIP_LIMITS.total, { play: 700, studio: 900, cinema: 900 });
  const draft = structuredClone(FIXTURE_DRAFT_STUDIO);
  const why = draft.steps.findIndex((s) => s.role === "why");
  const [moved] = draft.steps.splice(why, 1);
  const ex = draft.steps.map((s) => s.role).lastIndexOf("example");
  draft.steps.splice(ex + 1, 0, moved);
  const r = checkCodeDraftAnswer(JSON.stringify(draft), "studio", { source: FIXTURE_SOURCE_STUDIO, heading: draft.title });
  assert.ok("draft" in r, JSON.stringify("problems" in r ? r.problems : ""));
  const roles = r.draft.steps.map((s) => s.role);
  assert.deepEqual(roles, FIXTURE_DRAFT_STUDIO.steps.map((s) => s.role));
});

test("K5 review #727: 801–900 karakteres studio-forgatókönyv átmegy a kapun, 900 fölött nem", async () => {
  const { checkCodeDraftAnswer } = await import("../server/lesson-clips-code");
  const pad = (target: number) => {
    const draft = structuredClone(FIXTURE_DRAFT_STUDIO);
    const total = () => draft.steps.reduce((n, s) => n + s.say.length, 0);
    for (let k = 0; total() < target && k < 400; k++) { const s = draft.steps[k % draft.steps.length]; if (s.say.length + 6 <= 130) s.say += " Igen."; }
    return { draft, total: total() };
  };
  const ok = pad(850);
  assert.ok(ok.total > 800 && ok.total <= 900, String(ok.total));
  const r = checkCodeDraftAnswer(JSON.stringify(ok.draft), "studio", { source: FIXTURE_SOURCE_STUDIO, heading: ok.draft.title });
  assert.ok("draft" in r, JSON.stringify("problems" in r ? r.problems : ""));
  const long = pad(905);
  if (long.total > 900) assert.ok("problems" in checkCodeDraftAnswer(JSON.stringify(long.draft), "studio", { source: FIXTURE_SOURCE_STUDIO, heading: long.draft.title }));
});

test("K5 review #727: rossz sorrendű ÉS hibás válasznál a hibák az eredeti lépésszámokra mutatnak", async () => {
  const { checkCodeDraftAnswer } = await import("../server/lesson-clips-code");
  const draft = structuredClone(FIXTURE_DRAFT_STUDIO);
  const why = draft.steps.findIndex((s) => s.role === "why");
  const [moved] = draft.steps.splice(why, 1);
  draft.steps.splice(draft.steps.length - 1, 0, moved);
  const at = draft.steps.length - 2;
  draft.steps[at].say = "x".repeat(131);
  const r = checkCodeDraftAnswer(JSON.stringify(draft), "studio", { source: FIXTURE_SOURCE_STUDIO, heading: draft.title });
  assert.ok("problems" in r);
  assert.ok(r.problems.some((p) => p.includes(`${at + 1}. lépés szövege`)), JSON.stringify(r.problems));
});

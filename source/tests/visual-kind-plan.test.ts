import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { GENERIC_FALLBACK_KINDS, MAX_KIND_SHARE, SUBJECT_KIND_HINTS, describedKinds, kindPlanLine, kindRebalanceTargets, kindShareProblems, planVisualKinds, subjectKindHintLine, visualKindCounts, withKindShareNotes } from "../shared/visual-kind-plan";
import { VARIETY_VISUAL_PARAMS_CONTRACT, VISUAL_PARAMS_CONTRACT } from "../shared/lesson-visual-params";
import { PROMPT_ANIM_KINDS } from "../shared/lesson-schema";
import { CATALOG_SUBJECTS } from "../shared/catalog-taxonomy";

// Spec docs/specs/2026-11-20-tgm-valtozatossag-abrak.md (14. szakasz, S6c-1; V23 ajánlótábla, V24).

const lesson = (kinds: Array<string | { animKind: string; sourceVisualId: string }>) => ({
  sections: [{ blocks: [{ kind: "explain" }, ...kinds.map((k) => (typeof k === "string" ? { kind: "animate", animKind: k } : { kind: "animate", ...k }))] }],
});

test("V23: az ajánlótábla minden katalógus-tantárgyra legalább két, a sémában létező fajtát ad", () => {
  for (const subject of CATALOG_SUBJECTS) {
    const kinds = SUBJECT_KIND_HINTS[subject];
    assert.ok(kinds && kinds.length >= 2, subject);
    for (const k of kinds) assert.ok((PROMPT_ANIM_KINDS as readonly string[]).includes(k), `${subject}: ${k} nincs a hirdetett fajták között`);
  }
});

test("V23: az ajánlósor CSAK a szerződésben leírt fajtát nevezi meg; kettőnél kevesebb ajánlható fajtánál nincs sor", () => {
  assert.deepEqual(describedKinds(VISUAL_PARAMS_CONTRACT, ["cycle", "timeline", "process", "fraction", "map", "wordBuilder", "sentenceParts"]), ["cycle", "timeline", "process"],
    "a négy leíratlan fajta ma nincs a szerződésben");
  // 1. vak kör L2: a „params:” alakú leírás (decisionStory) is leírt fajta; a részszó nem.
  assert.deepEqual(describedKinds("decisionStory params: {title}", ["decisionStory"]), ["decisionStory"]);
  assert.deepEqual(describedKinds("előprocess — x; micro_map — y", ["process", "map"]), []);
  const math = subjectKindHintLine("Matematika", VISUAL_PARAMS_CONTRACT);
  assert.match(math, /TANTÁRGYI ÁBRA-AJÁNLÁS \(matematika\)/u);
  assert.match(math, /numberLine, labeledShape, barChart, venn/u);
  assert.doesNotMatch(math, /fraction/u, "leíratlan fajta nem kerül a promptba");
  // 1. vak kör L1: egyetlen ajánlható fajta is ajánlás (magyar nyelvtan → venn; angol / német / francia → timeline).
  assert.match(subjectKindHintLine("magyar nyelvtan", VISUAL_PARAMS_CONTRACT), /— venn\./u);
  for (const subject of ["angol", "német", "francia"]) assert.match(subjectKindHintLine(subject, VISUAL_PARAMS_CONTRACT), /— timeline\./u, subject);
  // Minden katalógus-tantárgy kap ajánlást a mai szerződéssel is.
  for (const subject of CATALOG_SUBJECTS) assert.notEqual(subjectKindHintLine(subject, VISUAL_PARAMS_CONTRACT), "", subject);
  // 1. vak kör L3: a modellnek mondott cél a szerver mérési szabályát követi (legalább öt saját ábránál), nem kötelező 40% minden leckére.
  assert.match(math, /legalább öt saját \(nem forrásból átvett\) ábra/u);
  assert.doesNotMatch(math, /legfeljebb az ábrák 40%-a/u);
  assert.equal(subjectKindHintLine("ismeretlen tárgy", VISUAL_PARAMS_CONTRACT), "");
  // Ha a szerződés később leírja a fajtát (S6c-2), az ajánlás magától bővül.
  const extended = `${VISUAL_PARAMS_CONTRACT}\nfraction — tört\nwordBuilder — szóépítés\nsentenceParts — mondatrészek`;
  assert.match(subjectKindHintLine("Matematika", extended), /fraction, numberLine/u);
  assert.match(subjectKindHintLine("magyar nyelvtan", extended), /sentenceParts, wordBuilder, venn/u);
  // A fajta neve csak önállóan számít leírtnak.
  assert.deepEqual(describedKinds("subprocess — x", ["process"]), []);
});

test("V23: az ábrakészítő kérése a FUTÁS állapotát követi — KI bájtra a régi (BE környezetben is), BE az ajánlósorral (KI környezetben is)", async () => {
  const { buildAnimatorPrompt } = await import("../server/studio/step-io");
  const { runWithLessonVariety } = await import("../server/studio/lesson-variety-flag");
  const { standardFusionFixture } = await import("../shared/fixtures/lesson-fusion");
  const fixture = standardFusionFixture();
  const map = { title: "T", subject: "matematika", classroom: 5, concepts: [{ localId: "area", examWeight: "core" as const, term: "terület" }] };
  const saved = process.env.STUDIO_LESSON_VARIETY;
  try {
    delete process.env.STUDIO_LESSON_VARIETY;
    const off = buildAnimatorPrompt(fixture, map);
    assert.doesNotMatch(off, /TANTÁRGYI ÁBRA-AJÁNLÁS/u);
    process.env.STUDIO_LESSON_VARIETY = "on";
    const on = buildAnimatorPrompt(fixture, map);
    assert.match(on, /TANTÁRGYI ÁBRA-AJÁNLÁS \(matematika\)/u);
    // S6c-2b: BE állapotban a négy változatossági fajta alakja is a szerződésben, és az ajánlósor a fraction-t is ajánlja.
    const hint = subjectKindHintLine("matematika", `${VISUAL_PARAMS_CONTRACT}\n${VARIETY_VISUAL_PARAMS_CONTRACT}`);
    assert.match(hint, /— fraction, numberLine/u);
    assert.equal(on.replace(`\n${VARIETY_VISUAL_PARAMS_CONTRACT}`, "").replace(`\n${hint}`, ""), off, "BE: a változatossági szerződés és az ajánlósor, a többi változatlan");
    assert.equal(await runWithLessonVariety(false, async () => buildAnimatorPrompt(fixture, map)), off, "KI futás BE környezetben");
    delete process.env.STUDIO_LESSON_VARIETY;
    assert.equal(await runWithLessonVariety(true, async () => buildAnimatorPrompt(fixture, map)), on, "BE futás KI környezetben");
    // 1. vak kör L1 + L2: a magyar nyelvtan BE állapotban is kap ajánlást; a magyar irodalom ajánlásában ott a decisionStory (külön leírás).
    assert.match(await runWithLessonVariety(true, async () => buildAnimatorPrompt(fixture, { ...map, subject: "magyar nyelvtan" })), /TANTÁRGYI ÁBRA-AJÁNLÁS \(magyar-nyelvtan\)/u);
    assert.match(await runWithLessonVariety(true, async () => buildAnimatorPrompt(fixture, { ...map, subject: "magyar irodalom" })), /— timeline, decisionStory, illustration\./u);
  } finally {
    if (saved === undefined) delete process.env.STUDIO_LESSON_VARIETY; else process.env.STUDIO_LESSON_VARIETY = saved;
  }
});

test("V24: fajta-arány — a forráshoz kötött ábra nem számít; 5 ábra alatt nincs jelzés; pontosan 40% megfelel, fölötte jelez", () => {
  assert.deepEqual(visualKindCounts(lesson(["process", "process", "cycle", { animKind: "table", sourceVisualId: "v1" }]), new Set(["v1"])), { process: 2, cycle: 1 });
  // Review #540: a leltárban NEM létező forrás-azonosító saját ábrának számít (különben elnyomná a jelzést).
  assert.deepEqual(visualKindCounts(lesson(["process", { animKind: "process", sourceVisualId: "v999" }]), new Set(["v1"])), { process: 2 });
  const fake = lesson(["process", "process", { animKind: "process", sourceVisualId: "v999" }, "cycle", "venn"]);
  assert.equal(kindShareProblems(fake, new Set(["v1"])).length, 1, "a kitalált hivatkozás nem nyomja el a 60%-os jelzést");
  assert.deepEqual(kindShareProblems(lesson(["process", "process", "process", "process"])), [], "4 ábra: nincs jelzés");
  assert.deepEqual(kindShareProblems(lesson(["process", "process", "cycle", "venn", "barChart"])), [], "2/5 = 40%: megfelel");
  const over = kindShareProblems(lesson(["process", "process", "process", "cycle", "venn"]));
  assert.equal(over.length, 1);
  assert.match(over[0], /5 ábrájából 3 „process” fajtájú \(60%\)/u);
  assert.deepEqual(kindShareProblems(lesson(["process", "process", "process", "cycle", "venn", { animKind: "process", sourceVisualId: "v1" }]), new Set(["v1"])).length, 1, "a forráshoz kötött ábra a nevezőbe sem számít");
});

test("vak L6: a jelzés a VÉGLEGES leckére szól — a korábbi jelzés lecserélődik vagy törlődik, a többi megmarad; a motor a publikált leckén mér", () => {
  const other = { reason: "length_over_budget", note: "hosszú", round: 0 };
  const stale = { reason: "visual_kind_share", note: "régi", round: 0 };
  assert.deepEqual(withKindShareNotes([other, stale], lesson(["process", "process", "cycle", "venn", "barChart"])), [other], "a lektori csere után megfelel → a régi jelzés törlődik");
  const still = withKindShareNotes([other, stale], lesson(["process", "process", "process", "cycle", "venn"]));
  assert.equal(still.length, 2);
  assert.equal(still[0], other);
  assert.notEqual((still[1] as { note: string }).note, "régi");
  assert.deepEqual(withKindShareNotes([], lesson(["process"])), []);
  const engine = readFileSync(new URL("../server/studio/single-run/engine.ts", import.meta.url), "utf8");
  assert.ok(engine.includes("telemetry.gates.visualKinds = visualKindCounts(publishable, sourceIds);") && engine.includes("const sourceIds = new Set(visuals.map((v) => v.id));"), "a telemetria a publikált leckéből, a futás leltárával");
  assert.ok(engine.includes("withKindShareNotes(withTryShareNote("), "a jelzés a publikált leckéből, a többi jelzés megtartásával");
  const start = engine.indexOf("telemetry.gates.visualKinds = visualKindCounts(publishable, sourceIds);");
  assert.ok(engine.lastIndexOf("if (varietyOn) {", start) > 0 && start - engine.lastIndexOf("if (varietyOn) {", start) < 800, "csak a futásra rögzített BE állapotnál");
  assert.equal(engine.includes("lessonVarietyEnabled()) {"), false, "a motor futás közben nem olvas környezetet");
});

// P-030-FAJTA-EGYHANGU (docs/specs/2026-11-30-p030-fajta-egyhangu.md): az S10 tárolt vázlata (A szavak szerkezete, 12 fejezet) —
// a kész leckében 12/12 wordBuilder lett. A terv és a javító célok a 40%-os felső korlátot determinisztikusan betartják.
const s10 = JSON.parse(readFileSync(new URL("./fixtures/s10-szavak-vazlat.json", import.meta.url), "utf8")) as {
  subject: string; outline: Array<{ heading: string; plannedBlocks: string[]; animationSuggestions: string[] }>; lesson: Parameters<typeof visualKindCounts>[0];
};
const fullContract = [VISUAL_PARAMS_CONTRACT, VARIETY_VISUAL_PARAMS_CONTRACT].join("\n");
const maxShare = (counts: Record<string, number>) => { const total = Object.values(counts).reduce((a, b) => a + b, 0); return Math.max(...Object.values(counts)) / total; };
const planCounts = (plan: NonNullable<ReturnType<typeof planVisualKinds>>) => plan.entries.reduce<Record<string, number>>((acc, e) => ({ ...acc, [e.kind]: (acc[e.kind] ?? 0) + 1 }), {});

test("P-030 RED: a tárolt S10 lecke 12/12 wordBuilder — a meglévő jelzés mutatja, a terv nélkül nincs javítás", () => {
  assert.deepEqual(visualKindCounts(s10.lesson), { wordBuilder: 12 });
  assert.equal(kindShareProblems(s10.lesson).length, 1);
});

test("P-030: az S10 vázlat terve — minden fejezetnek fajta, egy fajta legfeljebb 40% (4/12), legalább 3 fajta, a legjobban illő megmarad", () => {
  const plan = planVisualKinds(s10.outline, s10.subject, fullContract);
  assert.ok(plan);
  assert.equal(plan.entries.length, 12);
  assert.equal(plan.cap, 4);
  const counts = planCounts(plan);
  assert.ok(maxShare(counts) <= MAX_KIND_SHARE, JSON.stringify(counts));
  assert.ok(Object.keys(counts).length >= 3, JSON.stringify(counts));
  assert.equal(counts.wordBuilder, 4, "a tartalomhoz legjobban illő fajta a keretig megmarad");
  for (const e of plan.entries) {
    assert.ok(plan.allowed.includes(e.kind), e.kind);
    assert.ok(e.fallbacks.length > 0 && e.fallbacks.every((k) => plan.allowed.includes(k) && k !== e.kind));
  }
  // Csak a szerződésben leírt fajta: a tantárgyi ajánlás (magyar nyelvtan) ∪ az általános tartalékok.
  assert.deepEqual([...plan.allowed].sort(), [...new Set([...SUBJECT_KIND_HINTS["magyar-nyelvtan"], ...GENERIC_FALLBACK_KINDS])].sort());
  assert.deepEqual(planVisualKinds(s10.outline, s10.subject, fullContract), plan, "determinisztikus");
});

test("P-030: 5-nél kevesebb fejezetnél nincs terv; a leíratlan fajta (KI-szerződés) nem kerül a tervbe; a promptsor fejezetenként", () => {
  assert.equal(planVisualKinds(s10.outline.slice(0, 4), s10.subject, fullContract), null);
  assert.equal(kindPlanLine(null), "");
  const off = planVisualKinds(s10.outline, s10.subject, VISUAL_PARAMS_CONTRACT);
  assert.ok(off && off.entries.every((e) => e.kind !== "wordBuilder" && e.kind !== "sentenceParts"));
  const line = kindPlanLine(planVisualKinds(s10.outline, s10.subject, fullContract));
  assert.match(line, /^ÁBRAFAJTA-TERV/);
  for (let i = 1; i <= 12; i++) assert.ok(line.includes(`${i}. `), `${i}. fejezet`);
  assert.match(line, /legfeljebb 4 saját/);
});

test("P-030: a tárolt S10 leckére a javító célok után a legnagyobb fajta-arány ≤ 40%; a tervben wordBuilderre szánt fejezetek ábrája marad", () => {
  const plan = planVisualKinds(s10.outline, s10.subject, fullContract);
  const targets = kindRebalanceTargets(s10.lesson, plan);
  assert.equal(targets.length, 8);
  const after: Record<string, number> = { wordBuilder: 12 };
  for (const t of targets) {
    assert.equal(t.from, "wordBuilder");
    assert.notEqual(t.to, "wordBuilder");
    assert.equal(s10.lesson.sections[t.section].blocks[t.block].animKind, "wordBuilder");
    assert.notEqual(plan!.entries[t.section].kind, "wordBuilder", `${t.section + 1}. fejezet a tervben wordBuilder — meg kell maradnia`);
    after.wordBuilder--; after[t.to] = (after[t.to] ?? 0) + 1;
  }
  assert.ok(maxShare(after) <= MAX_KIND_SHARE, JSON.stringify(after));
  assert.deepEqual(kindRebalanceTargets(s10.lesson, null), [], "terv nélkül nincs cél");
});

test("P-030: az ábrakészítő kérése a tervvel BE változatosságnál bővül; terv nélkül / KI állapotban bájtra a régi; KI-ben nincs terv", async () => {
  const { animatorKindPlan, buildAnimatorPrompt } = await import("../server/studio/step-io");
  const { runWithLessonVariety } = await import("../server/studio/lesson-variety-flag");
  const { standardFusionFixture } = await import("../shared/fixtures/lesson-fusion");
  const fixture = standardFusionFixture();
  const map = { title: "T", subject: s10.subject, classroom: 6, concepts: [{ localId: "area", examWeight: "core" as const, term: "terület" }] };
  runWithLessonVariety(false, () => {
    assert.equal(animatorKindPlan(s10.outline, s10.subject), null);
    const plan = planVisualKinds(s10.outline, s10.subject, fullContract);
    assert.equal(buildAnimatorPrompt(fixture, map, plan), buildAnimatorPrompt(fixture, map));
  });
  runWithLessonVariety(true, () => {
    const plan = animatorKindPlan(s10.outline, s10.subject);
    assert.ok(plan);
    assert.equal(plan.entries.filter((e) => e.kind === "wordBuilder").length, 4);
    const withPlan = buildAnimatorPrompt(fixture, map, plan);
    assert.ok(withPlan.includes(kindPlanLine(plan)));
    assert.equal(withPlan.replace(`${kindPlanLine(plan)}\n`, ""), buildAnimatorPrompt(fixture, map), "csak a tervsor az eltérés");
    assert.equal(animatorKindPlan(s10.outline.slice(0, 4), s10.subject), null);
  });
});

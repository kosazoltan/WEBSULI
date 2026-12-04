import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { arithmeticSourceCorrections, correctionApplied, correctionAuditText, correctionPromptLines, mergeCorrections, normalizeSignedParens, sourceArithmeticClaim, studentErrorPromptLines, studentErrors, type SourceCorrection } from "../server/studio/source-corrections";
import { buildAuthorPrompt, buildLektorPrompt, buildPedagoguePrompt } from "../server/studio/step-io";
import { standardFusionFixture } from "../shared/fixtures/lesson-fusion";

/* Spec 2026-10-03-forras-aritmetika-helyesbites — mért eset: map 6701ee87 (lefotózott munkalap, 7 hamis egyenlőség). */
const LIVE_MAP = [
  ["c1", "9-(+6)", "9-(+6)=+3 ✓"], ["c2", "9-(-6)", "9-(-6)=+3"], ["c3", "-8-6", "-8-6=-14 ✓"], ["c4", "-8-(+6)", "-8-(+6)=-2"],
  ["c5", "-8-(-6)", "-8-(-6)=-14"], ["c6", "-2-8", "-2-8=-+6"], ["c7", "-2-(-8)", "-2-(-8)=+10"], ["c8", "-2-(+8)", "-2-(+8)=+6"],
  ["c9", "5+(+8)", "5+(+8)=+13"], ["c10", "-5+(-8)", "-5+(-8)=-13 ✓"], ["c11", "-5-(+8)", "-5-(+8)=+3 ✓"], ["c12", "-5-(-8)", "-5-(-8)=+3"],
  ["c13", "Számegyenes jelölései", "-5   -2   0   1   3"],
] as const;
const concepts = LIVE_MAP.map(([localId, term, quote]) => ({ localId, term, quote, definition: `A forrás szerint ${term} eredménye a sor szerint.`, examWeight: "core" as const }));

test("EARS 1: az élő térkép 13 idézetéből pontosan a 7 hamis sor kap helyesbítést, a kiszámolt értékkel", () => {
  const fixes = arithmeticSourceCorrections(concepts);
  assert.deepEqual(fixes.map((f) => f.localId), ["c2", "c4", "c5", "c6", "c7", "c8", "c11"]);
  const expected: Record<string, string> = { c2: "15", c4: "-14", c5: "-2", c6: "-10", c7: "6", c8: "-10", c11: "-13" };
  for (const f of fixes) {
    assert.equal(f.basis, "arithmetic");
    assert.match(f.definition!, new RegExp(`^A helyes eredmény: .+ = ${expected[f.localId]}\\. A forrás sora „`), f.localId);
    assert.ok(f.definition!.includes("TANULÓ HIBÁS MEGOLDÁSA (negatív példa)"), "a definíció negatív példaként nevezi meg a tanuló megoldását");
    assert.deepEqual(f.studentError, { expression: LIVE_MAP.find(([id]) => id === f.localId)![1], written: LIVE_MAP.find(([id]) => id === f.localId)![2].replace(/ ✓$/, "").split("=")[1], expected: expected[f.localId] }, "a tanuló hibája strukturáltan tárolt");
    assert.equal(f.term, undefined, "a term (a kifejezés) és a quote változatlan");
    assert.equal(f.from.definition, `A forrás szerint ${LIVE_MAP.find(([id]) => id === f.localId)![1]} eredménye a sor szerint.`);
  }
});

test("edge: előjeles zárójel, vezető plusz az eredményen, pipa, olvashatatlan eredmény, lánc, nem előjeles zárójel", () => {
  assert.equal(normalizeSignedParens("9-(-6)"), "9+ 6");
  assert.equal(normalizeSignedParens("(−5)-(+8)"), "-5- 8");
  assert.equal(sourceArithmeticClaim("-5-(+8)=+3 ✓")?.expected, -13, "a pipa nem bizonyíték");
  assert.equal(sourceArithmeticClaim("-5-(-8)=+3"), null, "helyes sor: nincs állítás");
  assert.deepEqual(sourceArithmeticClaim("-2-8=-+6"), { expression: "-2-8", written: "-+6", expected: -10 }, "olvashatatlan eredmény → kiszámolt érték");
  assert.equal(sourceArithmeticClaim("40 – 18 + 4 = 22 + 4 = 26"), null, "helyes lánc");
  assert.equal(sourceArithmeticClaim("40 – 18 + 4 = 22 + 4 = 27")?.expected, 26, "a lánc utolsó tagja hamis");
  assert.equal(sourceArithmeticClaim("(500 + 480) : 2 = 490"), null, "nem előjeles zárójel: nem állítunk semmit");
  assert.equal(sourceArithmeticClaim("1.000 + 500 = 1.500"), null, "review #181: ponttal tagolt ezres — bizonytalan, nem írjuk át");
  assert.equal(sourceArithmeticClaim("12 000 : 4 = 3000"), null, "szóközös ezres: helyes");
  assert.equal(sourceArithmeticClaim("A kódex = kézzel írt könyv"), null, "szöveges sor nem egyenlőség");
  assert.equal(sourceArithmeticClaim("-5   -2   0   1   3"), null);
  assert.equal(sourceArithmeticClaim(null), null);
});

test("idempotens és a determinisztikus nyer a modell-javaslattal szemben", () => {
  const first = arithmeticSourceCorrections(concepts);
  const applied = concepts.map((c) => { const f = first.find((x) => x.localId === c.localId); return f ? { ...c, definition: f.definition! } : c; });
  const again = arithmeticSourceCorrections(applied);
  assert.deepEqual(again.map((c) => c.localId), first.map((c) => c.localId), "review #181: újraindításkor a helyesbítés (a bank-ellenőr mércéje) megmarad");
  assert.ok(again.every((c) => c.from.definition === undefined && c.studentError), "de új audit nincs");
  assert.ok(again.every((c) => correctionApplied(c, applied.find((a) => a.localId === c.localId)!)), "és nincs mit írni");
  assert.equal(correctionApplied(first[0], concepts.find((a) => a.localId === first[0].localId)!), false);
  // mért (run 69cacab5): az újraindítás auditja nem ír „undefined”-ot
  assert.ok(again.every((c) => !correctionAuditText(c).includes("undefined") && correctionAuditText(c).includes("(már helyesbítve)")));
  assert.ok(correctionAuditText(first[0]).startsWith("helyesbítés (számolás): definíció: „A forrás szerint"), "az első helyesbítés auditja a régi definíciót idézi");
  const model: SourceCorrection[] = [{ localId: "c2", basis: "transcription", reason: "x", definition: "más", from: { definition: "" } }, { localId: "c13", basis: "owner", reason: "y", term: "Számegyenes", from: { term: "Számegyenes jelölései" } }];
  const merged = mergeCorrections(first, model);
  assert.equal(merged.filter((c) => c.localId === "c2").length, 1);
  assert.equal(merged.find((c) => c.localId === "c2")!.basis, "arithmetic");
  assert.ok(merged.some((c) => c.localId === "c13" && c.basis === "owner"));
});

test("EARS 2: a tervező/szerző/lektor prompt-sorok és a bank-ellenőr prompt tartalmazza a helyesbítést", () => {
  const fixes = arithmeticSourceCorrections(concepts);
  const lines = correctionPromptLines(fixes).join("\n");
  assert.match(lines, /c2 \[hamis egyenlőség a forrásban\]: helyesbítés \(számolás\)/);
  // tulajdonosi döntés 2026-10-03: negatív példa + kiemelt figyelem + hasonló gyakorló tételek + lektori hiányjelzés
  assert.match(lines, /TANULÓI HIBÁK A FORRÁSBAN \(negatív példák — KIEMELT FIGYELEM/);
  assert.match(lines, /- c2: a tanuló ezt írta: „9-\(-6\) = \+3” — HIBÁS; helyesen 9-\(-6\) = 15\./);
  assert.match(lines, /legalább KÉT hasonló/);
  assert.match(lines, /TILOS helyes eredményként tanítani/);
  assert.match(lines, /coverage_gap/);
  assert.equal(studentErrors(fixes).length, 7);
  assert.deepEqual(studentErrorPromptLines([{ localId: "x", basis: "owner", reason: "", term: "y", from: {} }]), [], "tanári helyesbítésnél nincs negatív-példa blokk");
  const map = { title: "Negatív számok kivonása", subject: "Matematika", classroom: 5, concepts: concepts.map((c) => ({ ...c, definition: fixes.find((f) => f.localId === c.localId)?.definition ?? c.definition })) };
  const owner = { corrections: fixes };
  for (const prompt of [buildPedagoguePrompt(map, undefined, owner), buildLektorPrompt(standardFusionFixture(), map, [], owner)]) {
    assert.ok(prompt.includes("hamis egyenlőség a forrásban") && prompt.includes("negatív példák — KIEMELT FIGYELEM"), "a szerep megkapja a helyesbítést és a negatív-példa szabályt");
    assert.ok(prompt.includes("9-(-6) = 15"));
  }
  assert.ok(buildAuthorPrompt(map.concepts.map((c) => ({ heading: c.term, conceptIds: [c.localId], plannedBlocks: ["explain"] })) as never, map as never, [], undefined, owner).includes("9-(-6) = 15"));
  // S4b (docs/specs/2026-10-16-egy-futas.md): bank-verifier.ts (buildBankVerifierPrompt, verifierContext) removed with the old bank-check step; its prompt and cleared-key assertions went with it.
});

test("forrás-ellenőrzés: a lecke-indítás kérés és fotó nélkül is lefuttatja az aritmetikai helyesbítést; a javítási út is", () => {
  // S4b (docs/specs/2026-10-16-egy-futas.md): a gyártás az egyfutásos motoron fut — a helyesbítés az 1. állomás eredményén, kérés és
  // fotó nélkül, feltétel nélkül (a viselkedést a single-run-engine teszt méri); a javítási út és a séma változatlan.
  const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const engine = strip(readFileSync(new URL("../server/studio/single-run/engine.ts", import.meta.url), "utf8"));
  const station = engine.slice(engine.indexOf("export async function readSourceStation("), engine.indexOf("export type SingleRunInput"));
  assert.ok(station.includes("const corrections = arithmeticSourceCorrections(checked.map("), "a helyesbítés az 1. állomáson fut");
  assert.ok(!/if \(!instruction[^)]*\)\s*return/.test(station), "nincs kéréstől / fotótól függő korai visszatérés");
  // Review #262: a helyesbítés a BETÖLTÖTT térkép fogalmain is lefut (meglévő térképről indított gyártásnál is), és a promptokba jut.
  const run = engine.slice(engine.indexOf("export async function runSingleLesson("));
  assert.ok(run.includes("const corrections: SourceCorrection[] = arithmeticSourceCorrections(map.concepts.map("), "a betöltött térképen is fut");
  // GYARTAS-KEZDO-KERES: the run's request comes from `runInstructionOf` (the caller's value or the saved one on resume).
  assert.ok(run.includes("const owner = ownerContextOf(instruction, corrections);"), "a helyesbítés a promptokba is eljut");
  const improve = readFileSync(new URL("../server/studio/structured-improvement.ts", import.meta.url), "utf8");
  assert.ok(improve.includes("mergeCorrections(arithmeticSourceCorrections(source.concepts), proposal.corrections)"));
  const schema = readFileSync(new URL("../shared/lesson-repair.ts", import.meta.url), "utf8");
  assert.ok(schema.includes('z.enum(["owner", "transcription", "arithmetic"])') && schema.includes("studentError:"), "review #181: a javítási séma ismeri az arithmetic alapot");
});

import test from "node:test";
import assert from "node:assert/strict";
import * as engine from "../server/studio/single-run/engine";
import { LessonConversation } from "../server/studio/single-run/conversation";
import * as ownerInstruction from "../shared/owner-instruction";

// Namespace access (not named imports) so that the RED run fails per test, not at module link time.
const { ownerInstructionPromptBlock } = ownerInstruction;
const ownerBriefOf = (text: string) => (ownerInstruction as unknown as { ownerBriefOf(t: string): { goals: string[]; emphasis: string[]; avoid: string[]; style: string[]; grade?: number } }).ownerBriefOf(text);
const OWNER_REQUEST_HEADING = String((ownerInstruction as unknown as { OWNER_REQUEST_HEADING?: string }).OWNER_REQUEST_HEADING ?? "A MEGRENDELŐ KÉRÉSE — KÖTELEZŐEN FIGYELEMBE VEENDŐ");
import { productionPromptRun } from "./helpers/production-prompt-fingerprint";

/* docs/specs/2026-12-02-gyartas-kezdo-keres.md: the owner's free-text request typed at the start of a production must reach
   EVERY production station (source, plan, lesson, figures, practice bank, reviewer), and the reviewer must report whether it
   was fulfilled. Measured before the fix: stations 4 (figures) and 5 (practice bank) never received it. */

const runInstructionOf = (input: Record<string, unknown>) => (engine as unknown as { runInstructionOf(i: unknown): string | undefined }).runInstructionOf(input);
const INSTRUCTION = "Rövid, áttekinthető tananyag legyen.";

test("ownerBriefOf: deterministic split into goals, emphasis, avoid, style and requested grade", () => {
  const brief = ownerBriefOf("Készíts hatodik osztályos tananyagot a mellékelt anyagból. Kevésbé legyen metodikus, inkább gyakorlati szemléletű. Emeld ki a mértékegységeket! Ne használj idegen szavakat.");
  assert.equal(brief.grade, 6);
  assert.ok(brief.emphasis.some((s) => s.includes("Emeld ki a mértékegységeket")), JSON.stringify(brief));
  assert.ok(brief.avoid.some((s) => s.includes("Ne használj idegen szavakat")), JSON.stringify(brief));
  assert.ok(brief.style.includes("gyakorlati"), JSON.stringify(brief));
  assert.ok(brief.goals.some((s) => s.includes("hatodik osztályos")), JSON.stringify(brief));
  assert.equal(ownerBriefOf("A 4. osztályos szinten, röviden.").grade, 4);
  assert.ok(ownerBriefOf("A 4. osztályos szinten, röviden.").style.includes("rövid"));
});

test("the prompt block: mandatory heading, raw text as data, priority rule and injection guard; empty request adds nothing", () => {
  const block = ownerInstructionPromptBlock("Emeld ki a törteket. Ne legyen benne szöveges feladat.").join("\n");
  assert.ok(block.includes(OWNER_REQUEST_HEADING));
  assert.match(OWNER_REQUEST_HEADING, /A MEGRENDELŐ KÉRÉSE — KÖTELEZŐEN FIGYELEMBE VEENDŐ/);
  assert.ok(block.includes("<<<\nEmeld ki a törteket. Ne legyen benne szöveges feladat.\n>>>"));
  assert.match(block, /PRIORITÁS/);
  assert.match(block, /Hangsúly: Emeld ki a törteket/);
  assert.match(block, /Kerülendő: Ne legyen benne szöveges feladat/);
  assert.match(block, /eszközhívást|rendszerszabályt/);
  assert.deepEqual(ownerInstructionPromptBlock(undefined), []);
  assert.deepEqual(ownerInstructionPromptBlock(""), []);
});

test("every production station (1–6) receives the owner request block with the request text", async () => {
  const seen = new Map<string, string[]>();
  await productionPromptRun(engine as never, LessonConversation as never, "source", {}, {
    reply(station, _fallback, request) { seen.set(station, [...(seen.get(station) ?? []), request]); return undefined; },
  });
  for (const station of ["1", "2", "3", "4", "5", "6"]) {
    const requests = seen.get(station) ?? [];
    assert.ok(requests.length > 0, `station ${station} ran`);
    for (const r of requests) {
      assert.ok(r.includes(OWNER_REQUEST_HEADING), `station ${station}: mandatory owner-request heading`);
      assert.ok(r.includes(INSTRUCTION), `station ${station}: the request text itself`);
    }
  }
});

test("the reviewer must report request fulfilment (ownerRequest); the verdict is logged and an unmet point is visible", async () => {
  let lektorCalls = 0;
  const run = await productionPromptRun(engine as never, LessonConversation as never, "source", {}, {
    reply(station, _fallback, request) {
      // The format fix turn is a "program check" message (station "lektorálás") in the same reviewer conversation.
      if (station !== "6" && !(station === "lektorálás" && request.includes("ownerRequest mező"))) return undefined;
      lektorCalls++;
      // First answer omits the verdict: a format fix turn must follow; the second reports one unmet point.
      return lektorCalls === 1 ? { solutions: [], notes: [], reviewedAll: true } : { solutions: [], notes: [], reviewedAll: true, ownerRequest: { met: false, unmet: ["nem elég rövid"] } };
    },
  });
  assert.ok(lektorCalls >= 2, "missing ownerRequest is a format problem with a fix turn");
  assert.ok(run.logs.some((l) => l.includes("Kérés-ellenőrzés") && l.includes("nem elég rövid")), run.logs.filter((l) => l.includes("Kérés")).join("\n"));
});

test("resume keeps the request: the saved output's ownerInstruction is used when the caller does not pass it", () => {
  assert.equal(runInstructionOf({ resume: { jobId: "j", output: { ownerInstruction: "Emeld ki a törteket." } } }), "Emeld ki a törteket.");
  assert.equal(runInstructionOf({ instruction: "Új kérés", resume: { jobId: "j", output: { ownerInstruction: "Régi" } } }), "Új kérés");
  assert.equal(runInstructionOf({ resume: { jobId: "j", output: { ownerInstruction: "  " } } }), undefined);
  assert.equal(runInstructionOf({}), undefined);
});

test("step-card view: the received request's brief and the reviewer verdict; no request → nothing", () => {
  const view = ownerInstruction.ownerRequestViewOf({ instruction: "Emeld ki a törteket.", checked: { met: false, unmet: ["a törtek nincsenek kiemelve", 3] } });
  assert.deepEqual(view?.brief.emphasis, ["Emeld ki a törteket."]);
  assert.deepEqual(view?.check, { met: false, unmet: ["a törtek nincsenek kiemelve"] });
  assert.equal(ownerInstruction.ownerRequestViewOf({ instruction: "Emeld ki a törteket.", checked: null })?.check, undefined);
  assert.equal(ownerInstruction.ownerRequestViewOf({ instruction: "  " }), undefined);
  assert.equal(ownerInstruction.ownerRequestViewOf(undefined), undefined);
});

// Review #787 (Copilot/Codex/Vercel) — RED for the follow-ups.
test("review #787: a negated style sentence yields no positive style label", () => {
  const brief = ownerBriefOf("Ne legyen rövid, inkább részletes tananyag legyen.");
  assert.ok(!brief.style.includes("rövid"), JSON.stringify(brief));
  assert.ok(brief.avoid.some((s) => s.includes("Ne legyen rövid")), JSON.stringify(brief));
});

test("review #787: the bank packet identity carries the owner request (empty request → no key, old hash)", async () => {
  const builder = await import("../server/studio/experience-builder") as unknown as { ownerRequestIdentity?(text?: string): Record<string, unknown> };
  assert.equal(typeof builder.ownerRequestIdentity, "function", "exported packet-identity helper");
  assert.deepEqual(builder.ownerRequestIdentity!(undefined), {});
  assert.deepEqual(builder.ownerRequestIdentity!(""), {});
  const a = JSON.stringify(builder.ownerRequestIdentity!("Emeld ki a törteket."));
  assert.notEqual(a, JSON.stringify(builder.ownerRequestIdentity!("Emeld ki a tizedes törteket.")));
  assert.equal(a, JSON.stringify(builder.ownerRequestIdentity!("Emeld ki a törteket.")));
});

test("review #787: the reviewer verdict is recorded even when a blocking review stops the production", async () => {
  const logs: string[] = [];
  await assert.rejects(productionPromptRun(engine as never, LessonConversation as never, "source", { log: (m: string) => logs.push(m) }, {
    reply(station) {
      if (station !== "6") return undefined;
      return { solutions: [], notes: [{ kind: "source_conflict", message: "A tanítás ellentmond a forrásnak.", blockPath: "sections[0].blocks[0]" }], ownerRequest: { met: false, unmet: ["nem elég rövid"] } };
    },
  }));
  assert.ok(logs.some((l) => l.includes("Kérés-ellenőrzés") && l.includes("nem elég rövid")), "verdict logged before the stop");
});

test("review #787: every successful run-view branch carries the owner-request view (early returns included)", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../server/studio/lesson-pipeline-routes.ts", import.meta.url), "utf8");
  const start = src.indexOf("const run = await getRun(runId);");
  const body = src.slice(start, src.indexOf("\n}\n", start) > 0 ? src.indexOf("\n}\n", start) : src.indexOf("\r\n}\r\n", start));
  const returns = body.match(/return \{ phase:[\s\S]*?\};/g) ?? [];
  assert.ok(returns.length >= 3, `three success branches (got ${returns.length})`);
  for (const r of returns) assert.ok(r.includes("...ownerView"), `branch carries the view: ${r.slice(0, 120)}`);
});

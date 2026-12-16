import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { findingsFromError } from "../server/workflows/learning";
import { describeWorkflowError } from "../shared/workflow-error";

/**
 * SEC-04b-4 review #797: zod 4 changed its default issue texts and fields. The workflow-learning detectors and the
 * Hungarian workflow-error description must recognise the zod-4 shapes too (the zod-3 patterns stay for stored errors).
 */
const codes = (text: string) => findingsFromError(new Error(text), "experience").map((f) => f.code);

test("review #797: zod-4 array minimum is a bank-cardinality finding (was: Array must contain)", () => {
  assert.ok(codes("tasks: Too small: expected array to have >=59 items; quiz: Too small: expected array to have >=98 items").includes("bank_cardinality"));
});

test("review #797: zod-4 invalid option / invalid input are schema findings (was: Invalid enum / Invalid type / Required)", () => {
  assert.ok(codes('sections.0.blocks.3.animKind: Invalid option: expected one of "numberLine"|"fraction"').includes("schema"));
  assert.ok(codes("title: Invalid input: expected string, received undefined").includes("schema"));
});

test("review #797: a real zod-4 too_small on a string is described in characters (zod 4 uses `origin`, not `type`)", () => {
  const r = z.object({ glossary: z.array(z.string()).max(1), tasks: z.string().min(5) }).safeParse({ glossary: [], tasks: "ab" });
  assert.equal(r.success, false);
  const d = describeWorkflowError(r.error!.message);
  assert.match(d.summary, /legalább 5 karakter/);
});

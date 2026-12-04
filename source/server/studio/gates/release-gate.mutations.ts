/** P-033 SK5a: mutation table of the release gate (SK4) — schema, forbidden patterns, the scoring-rule fingerprint. */
import { fusionFixture } from "../../../shared/fixtures/lesson-fusion";
import { OPEN_ANSWER_RULES_VERSION } from "../../../shared/lesson-experience-score";
import { releaseGate, rulesFingerprint, type ReleaseInput } from "./release-gate";
import type { GateMutationTable } from "./mutations";

type Mutable = ReleaseInput & { lesson: { title?: unknown } };
const withTitle = (i: Mutable, title: unknown): Mutable => ({ ...i, lesson: { ...(i.lesson as object), title } as Mutable["lesson"] });

export const releaseMutations: GateMutationTable<Mutable> = {
  gate: "release",
  pass: () => ({ lesson: fusionFixture() as unknown as Mutable["lesson"], visuals: [], rulesVersion: OPEN_ANSWER_RULES_VERSION, rulesFingerprint: rulesFingerprint() }),
  run: (i) => releaseGate(i),
  mutations: [
    { name: "a placeholder left in a visible text", mutate: (i) => withTitle(i, "Terület TODO"), expectProblem: /tiltott minta \(placeholder\)/ },
    { name: "a raw URL in a visible text", mutate: (i) => withTitle(i, "Terület https://pelda.hu/forras"), expectProblem: /tiltott minta \(raw-url\)/ },
    { name: "an unclosed bold marker", mutate: (i) => withTitle(i, "**Terület"), expectProblem: /tiltott minta \(markdown-unclosed\)/ },
    { name: "a reference to the uploaded source", mutate: (i) => withTitle(i, "Terület a forrás szerint"), expectProblem: /tiltott minta \(source-file\)/ },
    { name: "schema broken (title not a string)", mutate: (i) => withTitle(i, 123), expectProblem: /^séma: / },
    { name: "the bank was built with another scoring rule version", mutate: (i) => ({ ...i, rulesVersion: "regi-0" }), expectProblem: /más szabállyal készült.*verzió/ },
    { name: "the scoring rule text changed (fingerprint)", mutate: (i) => ({ ...i, rulesFingerprint: "0000000000000000" }), expectProblem: /lenyomata eltér/ },
  ],
};

import { test } from "node:test";
import assert from "node:assert/strict";
import { scoreJob } from "../src/lib/engine/scoring.ts";
import { evaluateCases } from "../src/lib/engine/matching-cases.ts";

test("English and Swedish requirement benchmark", () => {
  const result = evaluateCases(scoreJob);
  console.log("Matching benchmark", result);
  assert.deepEqual(result.failures, []);
});

import { analyzeMatch } from "../src/lib/engine/analysis.ts";
import { applicationProfileSchema } from "../src/lib/schemas.ts";
test("comparison highlights separate requirements even when an alternative is satisfied", async () => {
  const profile = applicationProfileSchema.parse({skills:"Kotlin, React"});
  const result = await analyzeMatch("Required: Java or Kotlin and Docker. React is not required.",profile);
  assert.deepEqual(result.rows.map(r => [r.requirement,r.status]),[["Java or Kotlin","supported"],["Docker","missing"]]);
});

import { evaluateEvidence } from "../src/lib/engine/evaluate-evidence.ts";
test("simulated model output checks shown in the public demo", async () => {
  assert.deepEqual((await evaluateEvidence()).filter(item=>!item.passed),[]);
});

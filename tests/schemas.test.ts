import { test } from "node:test";
import assert from "node:assert/strict";
import { applicationProfileSchema, automationSettingsSchema, reusableAnswerSchema, DEFAULT_AUTOMATION_SETTINGS } from "../src/lib/schemas.ts";

test("empty profile parses to defaults", () => {
  const p = applicationProfileSchema.parse({});
  assert.equal(p.fullName, "");
  assert.equal(p.workAuthorization, "");
});

test("profile rejects invalid email, url and years", () => {
  assert.equal(applicationProfileSchema.safeParse({ email: "nope" }).success, false);
  assert.equal(applicationProfileSchema.safeParse({ github: "not a url" }).success, false);
  assert.equal(applicationProfileSchema.safeParse({ yearsExperience: "lots" }).success, false);
  assert.equal(applicationProfileSchema.safeParse({ email: "a@b.se", yearsExperience: "8" }).success, true);
});

test("default limits match the spec", () => {
  const d = DEFAULT_AUTOMATION_SETTINGS;
  assert.deepEqual([d.maxPerDay, d.maxPerWeek, d.minMatchScore, d.maxPerCompanyPerWeek, d.maxPerRoleCompany], [10, 50, 80, 3, 1]);
  assert.equal(d.mode, "autonomous");
  assert.equal(automationSettingsSchema.safeParse(d).success, true);
});

test("automation settings reject bad values", () => {
  assert.equal(automationSettingsSchema.safeParse({ ...DEFAULT_AUTOMATION_SETTINGS, minMatchScore: 101 }).success, false);
  assert.equal(automationSettingsSchema.safeParse({ ...DEFAULT_AUTOMATION_SETTINGS, mode: "yolo" }).success, false);
  assert.equal(automationSettingsSchema.safeParse({ ...DEFAULT_AUTOMATION_SETTINGS, scheduleTime: "9am" }).success, false);
});

test("reusable answers need content matching their kind", () => {
  assert.equal(reusableAnswerSchema.safeParse({ question: "Why us?", kind: "static", answer: "" }).success, false);
  assert.equal(reusableAnswerSchema.safeParse({ question: "Years?", kind: "profile_field", profileField: "yearsExperience" }).success, true);
  assert.equal(reusableAnswerSchema.safeParse({ question: "Years?", kind: "profile_field", profileField: "bogus" }).success, false);
});

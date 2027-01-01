import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeMatch } from "../src/lib/engine/analysis.ts";
import { applicationProfileSchema } from "../src/lib/schemas.ts";
import { emptyCv } from "../src/lib/cv/schema.ts";
import type { AIProvider } from "../src/lib/ai/provider.ts";

const profile = applicationProfileSchema.parse({ fullName: "Private Name", skills: "Postgres, TypeScript, Terraform", yearsExperience: "5", phone: "+46123456789" });
const cv = emptyCv();
cv.projects.push({name: "Delivery", link: "", description: "Built continuous delivery with GitHub Actions"});
const mock = (value: unknown): AIProvider => ({ name: "test", generate: async req => {
  assert.doesNotMatch(req.user, /Private Name|46123456789/);
  return { ...req, provider: "test", model: "test", text: JSON.stringify(value) };
}});
test("local analysis distinguishes direct, transferable and missing evidence across sections", async () => {
  const { rows } = await analyzeMatch("Krav:\nPostgreSQL\nJenkins\nFlytande svenska\nMeriterande:\nKubernetes", profile, cv);
  assert.deepEqual(rows.map(r => [r.priority,r.status]), [["required","supported"],["required","related"],["required","missing"],["preferred","missing"]]);
  assert.equal(rows[1].evidence?.text, cv.projects[0].description);
});
test("semantic findings require source quotes and valid evidence and cannot erase a mandatory gap", async () => {
  const quote = "Own the release process";
  const item = { quote, fact: 1, status: "related", priority: "required", note: "Delivery experience is relevant" };
  const ai = mock({findings: [item, {...item,quote:"invented"}, {...item,quote:"Java",fact:999}]});
  const result = await analyzeMatch(quote + ". Java required.", profile, cv, ai);
  assert.equal(result.mode, "ai");
  assert.equal(result.rows.length, 2);
  assert.equal(result.rows[0].evidence?.text, cv.projects[0].description);
  assert.equal(result.rows[1].status, "missing");
});
test("unusable model results fall back to local checks", async () => {
  const result = await analyzeMatch("Krav: 8 års erfarenhet av Java", profile, cv, mock({ bad: true }));
  assert.equal(result.mode,"fallback");
  assert.equal(result.rows[0].status,"check");
});

import { suggestEdits } from "../src/lib/cv/rewrite.ts";
test("rewrite keeps source references and rejects invented metrics, tools or indexes", async () => {
  const data = emptyCv();
  const original = "I built 3 React applications";
  data.experience.push({role: "Engineer", company: "", location: "", start: "", end: "", bullets: [original]});
  const posting = "React required";
  const valid = {bullet: 0, requirement: 0, suggestion: "Built 3 React applications"};
  const edits = [valid, {...valid, bullet: 10}, {...valid, requirement: 10},
    {...valid, suggestion: "Led 3 React applications"}, {...valid, suggestion: "Built 3 React applications with Splunk"}, {...valid, suggestion: "Built 30 React applications"}, {...valid, suggestion: "Built 3 React and Java applications"}];
  for (const item of edits.slice(1)) assert.equal((await suggestEdits(data, posting, mock({edits:[item]}))).mode, "fallback");
  for (const ai of [null, mock({edits})]) {
    const result = await suggestEdits(data, posting, ai);
    assert.deepEqual(result.edits, [{role: 0,index: 0,original,requirement: posting,suggestion: valid.suggestion}]);
    assert.equal(result.mode, ai ? "ai" : "local");
  }
  assert.equal(data.experience[0].bullets[0],original);
});

import { boardSource } from "../src/lib/sources/boards.ts";
test("employer adapters use fixed hosts, filter roles and retain posting evidence", async () => {
  const base = { company: "Example", slug: "example" };
  assert.throws(() => boardSource({...base,platform:"lever",slug:"../other"}));
  for (const platform of ["greenhouse","lever","lever-eu"] as const) {
    const source = boardSource({...base,platform},async url => {
      const host = platform === "greenhouse" ? "boards-api.greenhouse.io" : platform === "lever-eu" ? "api.eu.lever.co" : "api.lever.co";
      assert.equal(new URL(String(url)).host,host);
      const items = ["Developer", "Accountant"].map(title => platform === "greenhouse"
        ? {id: 1,title,absolute_url:"https://example.org",content:"&lt;p&gt;React&lt;/p&gt;"}
        : {id:"1",text:title,hostedUrl:"https://example.org",lists:[{text:"Requirements",content:"<li>React</li>"}]});
      return Response.json(platform === "greenhouse" ? {jobs:items} : items);
    });
    const jobs = await source.fetch({queries:["Developer"]});
    assert.equal(jobs.length,1);
    assert.match(jobs[0].description!,/React$/);
  }
});

import { prepareInterview } from "../src/lib/prep/interview.ts";
test("practice uses the saved bullet and ignores invented indexes", async () => {
  const snapshot = "Built 3 React applications";
  const posting = "React required";
  const item = {question:"What was challenging?",followUp:"How did you test?",requirement:0,evidence:0};
  const result = await prepareInterview(posting,snapshot,mock({questions:[item,{...item,evidence:42}]}));
  assert.equal(result?.cards.length,1);
  assert.equal(result?.cards[0].evidence,snapshot);
  assert.equal(result?.cards[0].requirement,posting);
  assert.equal((await prepareInterview(posting,"Skills: React, Node.js\n- " + snapshot))?.cards[0].evidence,snapshot);
  assert.equal(await prepareInterview(posting,""),null);
});

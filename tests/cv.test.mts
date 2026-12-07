import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkAts, cvToText, jobKeywords } from "../src/lib/cv/ats.ts";
import { cvDataSchema, emptyCv, parseCvData, type CvData } from "../src/lib/cv/schema.ts";
import { renderCvHtml, TEMPLATE_IDS } from "../src/lib/cv/templates.ts";

function good(): CvData {
  const d = emptyCv();
  d.basics = {
    fullName: "Jaber Ahmed",
    headline: "Full-Stack Developer",
    email: "jaber@example.com",
    phone: "+46 70 123 45 67",
    location: "Stockholm, Sweden",
    links: [{ label: "LinkedIn", url: "https://linkedin.com/in/jaber" }],
  };
  d.summary =
    "Full-stack developer with six years of experience building web platforms in TypeScript, React and Node.js. Focused on performance, reliable delivery and clear communication across product and design teams.";
  d.experience = [
    {
      role: "Senior Developer",
      company: "Acme AB",
      location: "Stockholm",
      start: "Jan 2021",
      end: "Present",
      bullets: ["Built a payments service handling 2M requests per day", "Reduced page load time by 40% using caching", "Led a team of 4 engineers through a migration to Next.js"],
    },
  ];
  d.skills = [{ group: "Languages", items: "TypeScript, JavaScript, Python, SQL, React, Node.js, PostgreSQL, Docker" }];
  d.education = [{ degree: "BSc Computer Science", school: "KTH", location: "Stockholm", start: "2014", end: "2018", details: "" }];
  return d;
}

describe("cv schema", () => {
  it("empty CV is valid", () => assert.ok(cvDataSchema.safeParse(emptyCv()).success));
  it("corrupt stored data falls back to an empty CV", () => {
    assert.deepEqual(parseCvData("{not json"), emptyCv());
    assert.deepEqual(parseCvData('{"basics":1}'), emptyCv());
  });
});

describe("cv templates", () => {
  it("every template renders text-only, single-column HTML", () => {
    for (const id of TEMPLATE_IDS) {
      const html = renderCvHtml(good(), id);
      assert.match(html, /Jaber Ahmed/);
      assert.match(html, /<h2>Work Experience<\/h2>/);
      assert.doesNotMatch(html, /<table|<img|<svg|<script/i);
    }
  });
  it("escapes user input and drops non-http links", () => {
    const d = good();
    d.basics.fullName = "<script>alert(1)</script>";
    d.basics.links = [{ label: "x", url: "javascript:alert(1)" }];
    const html = renderCvHtml(d, "modern");
    assert.doesNotMatch(html, /<script>alert/);
    assert.doesNotMatch(html, /href="javascript/);
  });
  it("omits empty sections", () => {
    const html = renderCvHtml(emptyCv(), "classic");
    assert.doesNotMatch(html, /<h2>/);
  });
});

describe("ats check", () => {
  it("scores a well-formed CV high", () => assert.ok(checkAts(good()).score >= 80, String(checkAts(good()).score)));
  it("scores an empty CV low and flags contact + experience", () => {
    const r = checkAts(emptyCv());
    assert.ok(r.score < 40);
    assert.equal(r.checks.find((c) => c.id === "contact")?.status, "fail");
    assert.equal(r.checks.find((c) => c.id === "experience")?.status, "fail");
  });
  it("flags weak phrases and odd dates", () => {
    const d = good();
    d.experience[0].bullets = ["Responsible for the backend", "I worked on many things etc."];
    d.experience[0].start = "last spring";
    const r = checkAts(d);
    assert.equal(r.checks.find((c) => c.id === "weak")?.status, "warn");
    assert.equal(r.checks.find((c) => c.id === "dates")?.status, "warn");
    assert.equal(r.checks.find((c) => c.id === "verbs")?.status, "fail");
  });
  it("keyword match lists missing job terms", () => {
    const job = "We need Kubernetes and Terraform experience. Kubernetes, Terraform and TypeScript are essential. TypeScript daily. Docker helps.";
    const r = checkAts(good(), job);
    assert.ok(r.keywords);
    assert.ok(r.keywords.matched.includes("typescript"));
    assert.ok(r.keywords.missing.includes("kubernetes"));
  });
  it("extracts repeated and tech-looking job keywords, ignoring filler", () => {
    const k = jobKeywords("You will work with Node.js and C++. Node.js experience is required. Our team is great. Great team.");
    assert.ok(k.includes("node.js"));
    assert.ok(!k.includes("team"));
  });
  it("plain text export keeps the key sections", () => {
    const t = cvToText(good());
    assert.match(t, /Skills/);
    assert.match(t, /Senior Developer \| Acme AB/);
  });
});

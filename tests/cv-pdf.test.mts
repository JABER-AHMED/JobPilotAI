import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, it } from "node:test";
import { emptyCv } from "../src/lib/cv/schema.ts";
import { renderCvPdf } from "../src/server/cv-pdf.ts";

describe("cv pdf", { skip: !process.env.PLAYWRIGHT_CHROMIUM_PATH && !fs.existsSync(`${process.env.HOME}/Library/Caches/ms-playwright`) && !fs.existsSync(`${process.env.HOME}/.cache/ms-playwright`) }, () => {
  it("renders a real PDF through headless Chromium", async () => {
    const data = emptyCv();
    data.basics.fullName = "Test Person";
    data.summary = "Hello world.";
    const pdf = await renderCvPdf({ data, template: "modern" });
    assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
    assert.ok(pdf.length > 1000);
  });
});

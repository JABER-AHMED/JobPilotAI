import "server-only";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import { cvToText } from "@/lib/cv/ats";
import { renderCvHtml } from "@/lib/cv/templates";
import { nextCvVersion, type CvDoc } from "./cv-docs-repo";
import { databasePath } from "./db";
import { saveCv } from "./prep-repo";

/** Text-based A4 PDF (selectable text, not an image), rendered by headless Chromium. */
export async function renderCvPdf(doc: Pick<CvDoc, "data" | "template">): Promise<Buffer> {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
  try {
    const page = await browser.newPage();
    await page.setContent(renderCvHtml(doc.data, doc.template), { waitUntil: "load" });
    return Buffer.from(await page.pdf({ format: "A4", printBackground: true, preferCSSPageSize: true }));
  } finally {
    await browser.close();
  }
}

export const pdfFileName = (name: string) => `${name.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "cv"}.pdf`;

/** Writes the PDF next to the database and registers it as a CV the agent can attach to applications. */
export async function publishCv(doc: CvDoc, makeDefault: boolean): Promise<{ version: number; filePath: string }> {
  const pdf = await renderCvPdf(doc);
  const version = nextCvVersion(doc.name);
  const dir = path.join(path.dirname(databasePath()), "cvs");
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, pdfFileName(`${doc.name}-v${version}`));
  fs.writeFileSync(filePath, pdf);
  saveCv({ name: doc.name, version, filePath, text: cvToText(doc.data), isDefault: makeDefault });
  return { version, filePath };
}

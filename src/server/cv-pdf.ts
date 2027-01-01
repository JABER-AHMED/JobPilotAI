import "server-only";
import { saveCvPdf } from "./cv-storage";
import { cvToText } from "@/lib/cv/ats";
import { renderCvHtml } from "@/lib/cv/templates";
import { nextCvVersion, type CvDoc } from "./cv-docs-repo";


// Concurrent invocations on a warm instance share the extraction, never the browser.
let executable: Promise<string> | undefined;
async function launchBrowser() {
  const { chromium } = await import("playwright-core");
  if (process.env.VERCEL === "1" || process.env.JOBPILOT_SERVERLESS_CHROMIUM === "1") {
    const { default: serverless } = await import("@sparticuz/chromium");
    executable ??= serverless.executablePath().catch(error => { executable = undefined; throw error; });
    const args = serverless.args.filter(flag => !["--disable-web-security", "--allow-running-insecure-content"].includes(flag));
    return chromium.launch({ headless: true, args, executablePath: await executable });
  }
  return chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
}

/** Text-based A4 PDF (selectable text, not an image), rendered by headless Chromium. */
export async function renderCvPdf(doc: Pick<CvDoc, "data" | "template">): Promise<Buffer> {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ javaScriptEnabled: false, offline: true });
    await page.setContent(renderCvHtml(doc.data, doc.template), { waitUntil: "load" });
    return Buffer.from(await page.pdf({ format: "A4", printBackground: true, preferCSSPageSize: true }));
  } finally {
    await browser.close();
  }
}

export const pdfFileName = (name: string) => `${name.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "cv"}.pdf`;

/** Writes the PDF in the account’s private directory and registers it as a CV the agent can attach to applications. */
export async function publishCv(doc: CvDoc, makeDefault: boolean): Promise<{ version: number; filePath: string }> {
  const pdf = await renderCvPdf(doc);
  const version = await nextCvVersion(doc.name);
  const filePath = await saveCvPdf(pdf, { name: doc.name, version, text: cvToText(doc.data), isDefault: makeDefault });
  return { version, filePath };
}

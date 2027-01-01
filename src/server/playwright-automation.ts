import "server-only";
import type { Browser, Page } from "playwright-core";
import { applicationUrl } from "@/lib/automation/boards";
import { checkUrl } from "@/lib/automation/url-guard";
import {
  AutomationError,
  type ApplicationSession,
  type Blocker,
  type BrowserAutomation,
  type FieldAction,
  type FormField,
  type Inspection,
} from "@/lib/automation/types";

type Scan = { title: string; blockers: Blocker[]; fields: FormField[]; hasSubmit: boolean; hasNext: boolean };

/** Runs inside the page. Must be self-contained (serialized by Playwright). Stamps fields with data-jp-* ids. */
const scanPage = (): Scan => {
  const text = (document.body?.innerText ?? "").toLowerCase();
  const visible = (el: Element) => {
    const s = getComputedStyle(el);
    return el.getClientRects().length > 0 && s.visibility !== "hidden" && s.display !== "none";
  };
  const clean = (t: string | null | undefined) => (t ?? "").replace(/\s+/g, " ").replace(/\*/g, "").trim();
  const labelOf = (el: HTMLElement) => {
    let t = "";
    if (el.id) {
      const l = document.querySelector('label[for="' + el.id.replace(/"/g, "") + '"]');
      if (l) t = l.textContent ?? "";
    }
    if (!t && el.tagName !== "SELECT" && el.tagName !== "TEXTAREA") t = el.closest("label")?.textContent ?? "";
    if (!t) t = el.closest(".application-question")?.querySelector(".application-label")?.textContent ?? "";
    if (!t) t = el.getAttribute("aria-label") ?? "";
    if (!t) {
      const by = el.getAttribute("aria-labelledby");
      if (by) t = document.getElementById(by)?.textContent ?? "";
    }
    if (!t) t = el.getAttribute("placeholder") ?? el.getAttribute("name") ?? "";
    return clean(t);
  };

  const blockers: { type: "captcha" | "login" | "blocked" | "payment" | "unusual"; detail: string }[] = [];
  if (
    document.querySelector('iframe[src*="recaptcha"],iframe[src*="hcaptcha"],iframe[src*="turnstile"],.g-recaptcha,.h-captcha,.cf-turnstile,[data-sitekey]') ||
    /verify (that )?you are (a )?human|complete the captcha|are you a robot/.test(text)
  )
    blockers.push({ type: "captcha", detail: "CAPTCHA or anti-bot challenge" });
  if (document.querySelector("input[type=password]")) blockers.push({ type: "login", detail: "Login or account creation form" });
  if (document.querySelector('input[autocomplete="cc-number"],input[name*="card" i]')) blockers.push({ type: "payment", detail: "Payment fields present" });
  if (text.length < 2000 && /access denied|unusual traffic|request blocked|too many requests/.test(text)) blockers.push({ type: "blocked", detail: "Access denied or rate limited" });

  let n = 0;
  const fields: { id: string; label: string; kind: "text" | "textarea" | "select" | "checkbox" | "radio" | "file"; required: boolean; options?: string[] }[] = [];
  const radioGroups = new Map<string, number>();
  document.querySelectorAll("input,select,textarea").forEach((node) => {
    const el = node as HTMLInputElement;
    const type = (el.type || "").toLowerCase();
    if (["hidden", "submit", "button", "reset", "image"].includes(type)) return;
    if (type !== "file" && !visible(el)) return;
    const required = el.required || el.getAttribute("aria-required") === "true" ||
      !!el.closest(".application-question")?.querySelector(".required") || !!el.labels?.[0]?.textContent?.includes("*");
    if (type === "radio") {
      let idx = radioGroups.get(el.name);
      if (idx === undefined) {
        const id = "jp" + n++;
        const legend = clean(el.closest("fieldset")?.querySelector("legend")?.textContent);
        fields.push({ id, label: legend || clean(el.name), kind: "radio", required, options: [] });
        idx = fields.length - 1;
        radioGroups.set(el.name, idx);
      }
      const f = fields[idx];
      const opt = labelOf(el);
      el.setAttribute("data-jp-group", f.id);
      el.setAttribute("data-jp-opt", opt);
      f.options!.push(opt);
      f.required = f.required || required;
      return;
    }
    const id = "jp" + n++;
    el.setAttribute("data-jp-id", id);
    if (el.tagName === "SELECT") {
      const options = Array.from((el as unknown as HTMLSelectElement).options)
        .filter((o) => o.value !== "")
        .map((o) => clean(o.textContent));
      fields.push({ id, label: labelOf(el), kind: "select", required, options });
    } else if (el.tagName === "TEXTAREA") fields.push({ id, label: labelOf(el), kind: "textarea", required });
    else if (type === "checkbox") fields.push({ id, label: labelOf(el), kind: "checkbox", required });
    else if (type === "file") fields.push({ id, label: labelOf(el), kind: "file", required });
    else fields.push({ id, label: labelOf(el), kind: "text", required });
  });

  const buttons = Array.from(document.querySelectorAll("button,input[type=submit]")).filter(visible);
  const btnText = (b: Element) => clean((b as HTMLElement).innerText || (b as HTMLInputElement).value);
  const hasSubmit = buttons.some((b) => (b as HTMLButtonElement).type === "submit" || /submit|apply|send/i.test(btnText(b)));
  const hasNext = buttons.some((b) => /^(next|continue)\b/i.test(btnText(b)));
  return { title: document.title, blockers, fields, hasSubmit, hasNext };
};

const wrap = async <T>(fn: () => Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof AutomationError) throw e;
    const msg = e instanceof Error ? e.message : String(e);
    // Timeouts and browser crashes are temporary; everything else is permanent.
    throw new AutomationError(msg.split("\n")[0], /timeout|crash|closed|net::|ECONN/i.test(msg));
  }
};

export class PlaywrightSession implements ApplicationSession {
  constructor(private browser: Browser, private page: Page, private status: number, private destination?:string) {}

  private reviewedFields?: string;

  private async checkForm() {
    if (!this.destination) return;
    if (this.status >= 400 || applicationUrl(this.page.url()) !== this.destination) {
      throw new AutomationError("The employer redirected or closed the posting.",false);
    }
    const valid = await this.page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll<HTMLButtonElement | HTMLInputElement>(
        'button[type=submit],input[type=submit],button:not([type])'
      )).filter(el=>el.getClientRects().length && /^(submit( application)?|apply( now)?|send application)$/i.test((el.innerText || el.value || "").trim()));
      const button = buttons[0];
      const form = button?.form;
      if (buttons.length !== 1 || !form || new URL(button.getAttribute("formaction") || form.action,location.href).origin !== location.origin) return false;
      const fields = document.querySelectorAll<HTMLInputElement>("[data-jp-id],[data-jp-group]");
      if (!fields.length || Array.from(fields).some(el=>el.form!==form)) return false;
      if (form.querySelector('input[type="checkbox"]:checked, input[type="password"]') || form.target && form.target !== "_self") return false;
      button.dataset.jpSubmit = "verified";
      return true;
    });
    if (!valid) throw new AutomationError("Expected a single application form and submit button.",false);
  }

  async inspect(): Promise<Inspection> {
    return wrap(async () => {
      // Some transpilers (esbuild/tsx keepNames) inject __name() helpers into serialized functions.
      await this.page.evaluate("globalThis.__name = globalThis.__name || ((f) => f)");
      const scan = await this.page.evaluate(scanPage);
      const blockers = [...scan.blockers];
      if (this.status === 403 || this.status === 429) blockers.push({ type: "blocked", detail: `HTTP ${this.status}` });
      if (scan.fields.length === 0) blockers.push({ type: "unusual", detail: "No application form found" });
      else if (!scan.hasSubmit) blockers.push({ type: "unusual", detail: scan.hasNext ? "Multi-step application is not supported" : "No submit button found" });
      if (!blockers.length && this.destination) {
        await this.checkForm();
        const fields = JSON.stringify(scan.fields);
        if (this.reviewedFields && fields !== this.reviewedFields) throw new AutomationError("Form fields changed.",false);
        this.reviewedFields = fields;
      }
      return { title: scan.title, blockers, fields: scan.fields, hasSubmit: scan.hasSubmit };
    });
  }

  async apply(actions: FieldAction[]): Promise<void> {
    return wrap(async () => {
      for (const a of actions) {
        if (a.kind === "select") {
          const single = this.page.locator(`[data-jp-id="${a.fieldId}"]`);
          if (await single.count()) {
            await single.selectOption({ label: a.value }, { timeout: 5000 });
            continue;
          }
          const radios = this.page.locator(`[data-jp-group="${a.fieldId}"]`);
          let done = false;
          for (let i = 0; i < (await radios.count()); i++) {
            if ((await radios.nth(i).getAttribute("data-jp-opt")) === a.value) {
              await radios.nth(i).check({ timeout: 5000 });
              done = true;
              break;
            }
          }
          if (!done) throw new AutomationError(`Option "${a.value}" not found`, false);
        } else if (a.kind === "upload") {
          await this.page.locator(`[data-jp-id="${a.fieldId}"]`).setInputFiles(a.value, { timeout: 10000 });
        } else {
          await this.page.locator(`[data-jp-id="${a.fieldId}"]`).fill(a.value, { timeout: 5000 });
        }
      }
    });
  }

  async submit(): Promise<void> {
    return wrap(async () => {
      if (this.destination) {
        const scan = await this.inspect();
        if (scan.blockers.length) throw new AutomationError("Form needs review before submission.",false);
        await this.page.locator('[data-jp-submit="verified"]').click({timeout:10000});
        await this.page.waitForLoadState("networkidle", { timeout: 10000 }).catch(() => undefined);
        return;
      }
      let btn = this.page.locator("button[type=submit], input[type=submit]").first();
      if ((await btn.count()) === 0) btn = this.page.locator("button").filter({ hasText: /submit|apply|send/i }).first();
      await btn.click({ timeout: 10000 });
      await this.page.waitForLoadState("networkidle", { timeout: 10000 }).catch(() => undefined);
    });
  }

  async readPage() {
    return wrap(async () => ({ url: this.page.url(), text: (await this.page.locator("body").innerText({ timeout: 5000 })).slice(0, 20000) }));
  }

  async close() {
    await this.browser.close();
  }
}

/** Playwright-backed provider. Honest by design: default user agent, no stealth, no CAPTCHA/login handling. */
export class PlaywrightAutomation implements BrowserAutomation {
  constructor(private readonly assisted = false) {}
  async open(url: string): Promise<ApplicationSession> {
    const destination = this.assisted ? applicationUrl(url) : undefined;
    if (this.assisted && !destination) throw new AutomationError("Unsupported employer URL",false);
    const allowPrivate = !this.assisted && process.env.JOBPILOT_ALLOW_PRIVATE_URLS === "1";
    const bad = checkUrl(url, allowPrivate);
    if (bad) throw new AutomationError(`Unsafe URL: ${bad}`, false);
    return wrap(async () => {
      const { chromium } = await import("playwright-core");
      const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
      try {
        const context = await browser.newContext({ acceptDownloads: false, serviceWorkers: "block" });
        // SSRF defence for redirects and sub-requests (literal hosts only).
        await context.route("**/*", (route) => {
          const u = route.request().url();
          if (destination && !/^(data|blob|about):/.test(u)) {
            const target = new URL(u);
            const origin = new URL(destination);
            // Do not let a posting turn the local worker into an arbitrary URL client.
            const domain = origin.hostname.endsWith(".lever.co") ? ".lever.co" : ".greenhouse.io";
            if (target.protocol !== "https:" || target.port || !target.hostname.endsWith(domain) ||
                (route.request().isNavigationRequest() && target.origin !== origin.origin)) return route.abort("blockedbyclient");
          }
          return /^(data|blob|about):/.test(u) || !checkUrl(u, allowPrivate) ? route.continue() : route.abort("blockedbyclient");
        });
        const page = await context.newPage();
        page.setDefaultTimeout(15000);
        const resp = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
        if (destination) {
          await page.locator("form input").first().waitFor({state:"attached",timeout:8000}).catch(()=>undefined);
        }
        return new PlaywrightSession(browser, page, resp?.status() ?? 0, destination ?? undefined);
      } catch (e) {
        await browser.close().catch(() => undefined);
        throw e;
      }
    });
  }
}

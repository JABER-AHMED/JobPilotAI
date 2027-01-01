import "server-only";
import type { BrowserAutomation } from "@/lib/automation/types";
import { PlaywrightAutomation } from "./playwright-automation";

/** Feature flag: real browser submission stays off until explicitly enabled. */
export function getAutomation(): BrowserAutomation | null {
  return process.env.VERCEL !== "1" && process.env.ENABLE_BROWSER_SUBMISSION === "true" ? new PlaywrightAutomation() : null;
}

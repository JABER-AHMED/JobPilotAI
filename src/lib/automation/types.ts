export type FieldKind = "text" | "textarea" | "select" | "checkbox" | "radio" | "file";

export type FormField = { id: string; label: string; kind: FieldKind; required: boolean; options?: string[] };

export type BlockerType = "captcha" | "login" | "blocked" | "payment" | "unusual";
export type Blocker = { type: BlockerType; detail: string };

export type Inspection = { title: string; blockers: Blocker[]; fields: FormField[]; hasSubmit: boolean };

export type FieldAction = { fieldId: string; kind: "fill" | "select" | "upload"; value: string };

/** Thrown by providers. `retryable` = temporary (timeout, crash); otherwise permanent. */
export class AutomationError extends Error {
  constructor(message: string, readonly retryable: boolean) {
    super(message);
  }
}

/** One browser session for one application. Business code never touches Playwright directly. */
export interface ApplicationSession {
  inspect(): Promise<Inspection>;
  apply(actions: FieldAction[]): Promise<void>;
  submit(): Promise<void>;
  readPage(): Promise<{ url: string; text: string }>;
  close(): Promise<void>;
}

export interface BrowserAutomation {
  open(url: string): Promise<ApplicationSession>;
}

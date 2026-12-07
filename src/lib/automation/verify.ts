export type Outcome = { status: "confirmed" | "uncertain"; confirmationText: string | null; confirmationNumber: string | null };

const CONFIRM =
  /(thank you for (applying|your (application|interest))|application (has been |was )?(successfully )?(received|submitted|sent)|successfully (submitted|applied)|we(?:'ve| have) received your application|your application is (complete|in))/i;
const NEGATIVE = /(not (been )?(submitted|received)|failed|something went wrong|please (correct|fix|fill)|is required|try again)/i;
const NUMBER = /(?:confirmation|reference|application)\s*(?:number|no\.?|id|#|code)\s*[:#-]?\s*([A-Z0-9][A-Z0-9-]{3,})/i;

/** Reads the page after submitting. Anything short of clear confirmation is "uncertain" (and never resubmitted). */
export function verifyOutcome(pageText: string): Outcome {
  const text = pageText.slice(0, 20000);
  const m = CONFIRM.exec(text);
  const n = NUMBER.exec(text);
  if (m && !NEGATIVE.test(text)) {
    const start = Math.max(0, m.index - 20);
    return { status: "confirmed", confirmationText: text.slice(start, m.index + m[0].length + 80).replace(/\s+/g, " ").trim(), confirmationNumber: n?.[1] ?? null };
  }
  return { status: "uncertain", confirmationText: null, confirmationNumber: n?.[1] ?? null };
}

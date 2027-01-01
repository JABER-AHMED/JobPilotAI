/** Only direct ATS postings have a predictable hosted application destination. */
export function applicationUrl(raw: string): string | null {
  let url: URL;
  try { url = new URL(raw); } catch { return null; }
  if (url.protocol !== "https:" || url.port || url.username || url.password) return null;
  const path = url.pathname.replace(/\/$/, "");
  if (["jobs.lever.co", "jobs.eu.lever.co"].includes(url.hostname) &&
      /^\/[\w-]+\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}(?:\/apply)?$/i.test(path)) {
    return url.origin + path.replace(/\/apply$/, "") + "/apply";
  }
  if (["boards.greenhouse.io", "job-boards.greenhouse.io", "job-boards.eu.greenhouse.io"].includes(url.hostname) &&
      /^\/[\w-]+\/jobs\/\d+$/.test(path)) return url.origin + path;
  return null;
}

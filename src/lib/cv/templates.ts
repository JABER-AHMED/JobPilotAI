import { splitItems, type CvData } from "./schema";

export const TEMPLATE_IDS = ["classic", "modern", "compact", "minimal"] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];

type Theme = {
  font: string;
  base: string; // pt
  accent: string;
  center: boolean;
  nameSize: string;
  heading: string; // css for h2
  gap: string;
};

const THEMES: Record<TemplateId, Theme> = {
  classic: {
    font: 'Georgia, "Times New Roman", Times, serif',
    base: "10.5pt",
    accent: "#111111",
    center: true,
    nameSize: "22pt",
    heading: "text-transform:uppercase;letter-spacing:.08em;font-size:10.5pt;border-bottom:1px solid #111;padding-bottom:2px;",
    gap: "11px",
  },
  modern: {
    font: 'Helvetica, Arial, "Liberation Sans", sans-serif',
    base: "10pt",
    accent: "#4338ca",
    center: false,
    nameSize: "24pt",
    heading: "font-size:11pt;font-weight:700;color:#4338ca;border-bottom:2px solid #4338ca;padding-bottom:2px;",
    gap: "12px",
  },
  compact: {
    font: 'Arial, Helvetica, "Liberation Sans", sans-serif',
    base: "9.5pt",
    accent: "#1f2937",
    center: false,
    nameSize: "19pt",
    heading: "text-transform:uppercase;font-size:9.5pt;font-weight:700;border-bottom:1px solid #9ca3af;padding-bottom:1px;",
    gap: "7px",
  },
  minimal: {
    font: 'Helvetica, Arial, "Liberation Sans", sans-serif',
    base: "10.5pt",
    accent: "#374151",
    center: false,
    nameSize: "22pt",
    heading: "font-size:11pt;font-weight:700;letter-spacing:.02em;",
    gap: "14px",
  },
};

export const TEMPLATES: { id: TemplateId; name: string; description: string; bestFor: string }[] = [
  { id: "classic", name: "Classic", description: "Serif type, centred header, ruled sections.", bestFor: "Finance, consulting, public sector" },
  { id: "modern", name: "Modern", description: "Clean sans-serif with an indigo accent.", bestFor: "Tech, startups, product roles" },
  { id: "compact", name: "Compact", description: "Small type and tight spacing to fit more.", bestFor: "Long careers, keeping to one page" },
  { id: "minimal", name: "Minimal", description: "No rules, lots of white space.", bestFor: "Design, creative, early career" },
];

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const safeHref = (u: string) => (/^https?:\/\//i.test(u) ? esc(u) : null);
const link = (label: string, url: string) => {
  const href = safeHref(url);
  const text = esc(label ? `${label}: ${url}` : url);
  return href ? `<a href="${href}">${text}</a>` : text;
};
const dates = (a: string, b: string) => [a, b].filter(Boolean).join(" – ");

/**
 * Single-column, text-only HTML: standard fonts, real headings and lists, no tables, images, icons or text boxes,
 * which is what applicant tracking systems parse best. Used for both the live preview and the PDF.
 */
export function renderCvHtml(d: CvData, id: TemplateId, opts: { preview?: boolean } = {}): string {
  const t = THEMES[id];
  const b = d.basics;
  const sections: string[] = [];
  const section = (title: string, body: string) => sections.push(`<section><h2>${title}</h2>${body}</section>`);

  const contact = [b.email, b.phone, b.location].filter(Boolean).map(esc);
  const links = b.links.filter((l) => l.url).map((l) => link(l.label, l.url));

  if (d.summary) section("Professional Summary", `<p>${esc(d.summary)}</p>`);

  const skills = d.skills.filter((s) => splitItems(s.items).length);
  if (skills.length)
    section(
      "Skills",
      `<ul class="plain">${skills.map((s) => `<li>${s.group ? `<strong>${esc(s.group)}:</strong> ` : ""}${esc(splitItems(s.items).join(", "))}</li>`).join("")}</ul>`,
    );

  const jobs = d.experience.filter((e) => e.role || e.company);
  if (jobs.length)
    section(
      "Work Experience",
      jobs
        .map(
          (e) => `<article>
<div class="row"><strong>${esc(e.role)}</strong><span>${esc(dates(e.start, e.end))}</span></div>
<div class="sub">${esc([e.company, e.location].filter(Boolean).join(", "))}</div>
${e.bullets.filter(Boolean).length ? `<ul>${e.bullets.filter(Boolean).map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
</article>`,
        )
        .join(""),
    );

  const projects = d.projects.filter((p) => p.name);
  if (projects.length)
    section(
      "Projects",
      projects
        .map((p) => `<article><div class="row"><strong>${esc(p.name)}</strong>${p.link ? `<span>${link("", p.link)}</span>` : ""}</div>${p.description ? `<p>${esc(p.description)}</p>` : ""}</article>`)
        .join(""),
    );

  const edu = d.education.filter((e) => e.degree || e.school);
  if (edu.length)
    section(
      "Education",
      edu
        .map(
          (e) => `<article>
<div class="row"><strong>${esc(e.degree)}</strong><span>${esc(dates(e.start, e.end))}</span></div>
<div class="sub">${esc([e.school, e.location].filter(Boolean).join(", "))}</div>
${e.details ? `<p>${esc(e.details)}</p>` : ""}
</article>`,
        )
        .join(""),
    );

  const certs = d.certifications.filter((c) => c.name);
  if (certs.length)
    section("Certifications", `<ul class="plain">${certs.map((c) => `<li>${esc([c.name, c.issuer, c.year].filter(Boolean).join(", "))}</li>`).join("")}</ul>`);

  if (d.languages) section("Languages", `<p>${esc(splitItems(d.languages).join(", "))}</p>`);

  const css = `
@page{size:A4;margin:14mm 16mm}
*{box-sizing:border-box}
html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;font-family:${t.font};font-size:${t.base};line-height:1.4;color:#111;${opts.preview ? "background:#fff;padding:14mm 16mm;width:210mm;" : ""}}
header{text-align:${t.center ? "center" : "left"};margin-bottom:${t.gap}}
h1{margin:0;font-size:${t.nameSize};line-height:1.15;color:${t.accent};letter-spacing:-.01em}
.headline{margin:2px 0 0;font-size:calc(${t.base} + 1.5pt);color:#374151}
.contact{margin-top:4px;color:#374151;font-size:calc(${t.base} - .5pt)}
.contact a,a{color:inherit;text-decoration:none}
section{margin-top:${t.gap}}
h2{margin:0 0 5px;${t.heading}}
article{margin-bottom:7px;break-inside:avoid}
.row{display:flex;justify-content:space-between;gap:12px}
.row span{white-space:nowrap;color:#374151}
.sub{color:#374151;font-style:italic}
p{margin:2px 0}
ul{margin:3px 0 0;padding-left:18px}
li{margin:1.5px 0}
ul.plain{list-style:none;padding:0}
`;

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(b.fullName || "CV")}</title><style>${css}</style></head><body>
<header><h1>${esc(b.fullName || "Your Name")}</h1>${b.headline ? `<p class="headline">${esc(b.headline)}</p>` : ""}
${contact.length ? `<div class="contact">${contact.join(" | ")}</div>` : ""}${links.length ? `<div class="contact">${links.join(" | ")}</div>` : ""}</header>
${sections.join("\n")}
</body></html>`;
}

import { z } from "zod";

const str = (max: number) => z.string().trim().max(max);

export const cvDataSchema = z.object({
  basics: z.object({
    fullName: str(120),
    headline: str(160),
    email: str(160),
    phone: str(60),
    location: str(120),
    links: z.array(z.object({ label: str(40), url: str(300) })).max(6),
  }),
  summary: str(1500),
  experience: z
    .array(
      z.object({
        role: str(120),
        company: str(120),
        location: str(120),
        start: str(30),
        end: str(30),
        bullets: z.array(str(400)).max(12),
      }),
    )
    .max(15),
  education: z
    .array(z.object({ degree: str(160), school: str(160), location: str(120), start: str(30), end: str(30), details: str(400) }))
    .max(8),
  /** `items` is a comma-separated list. */
  skills: z.array(z.object({ group: str(60), items: str(600) })).max(10),
  projects: z.array(z.object({ name: str(120), link: str(300), description: str(600) })).max(8),
  certifications: z.array(z.object({ name: str(160), issuer: str(120), year: str(10) })).max(10),
  languages: str(300),
});

export type CvData = z.infer<typeof cvDataSchema>;

export const emptyCv = (): CvData => ({
  basics: { fullName: "", headline: "", email: "", phone: "", location: "", links: [] },
  summary: "",
  experience: [],
  education: [],
  skills: [],
  projects: [],
  certifications: [],
  languages: "",
});

/** Parses stored JSON; a corrupt row falls back to an empty CV rather than crashing the page. */
export function parseCvData(json: string): CvData {
  try {
    const r = cvDataSchema.safeParse(JSON.parse(json));
    return r.success ? r.data : emptyCv();
  } catch {
    return emptyCv();
  }
}

export const splitItems = (s: string) =>
  s
    .split(/[,;\n]/)
    .map((x) => x.trim())
    .filter(Boolean);

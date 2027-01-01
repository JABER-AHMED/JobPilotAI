import { z } from "zod";

// ---------- Application profile ----------

export type ProfileField = {
  name: keyof ApplicationProfile;
  label: string;
  type?: "text" | "textarea" | "select" | "email" | "url" | "number";
  options?: { value: string; label: string }[];
  help?: string;
  group: string;
};

const yesNoUnset = [
  { value: "", label: "Not configured" },
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
];

export const PROFILE_FIELDS: ProfileField[] = [
  { group: "Personal information", name: "fullName", label: "Full name" },
  { group: "Personal information", name: "email", label: "Email", type: "email" },
  { group: "Personal information", name: "phone", label: "Phone" },
  { group: "Personal information", name: "location", label: "Location", help: "City, country" },
  { group: "Links", name: "linkedin", label: "LinkedIn", type: "url" },
  { group: "Links", name: "github", label: "GitHub", type: "url" },
  { group: "Links", name: "portfolio", label: "Portfolio", type: "url" },
  { group: "Professional information", name: "currentRole", label: "Current role" },
  { group: "Professional information", name: "yearsExperience", label: "Years of experience", type: "number" },
  { group: "Professional information", name: "skills", label: "Skills", type: "textarea", help: "Comma separated, e.g. TypeScript, React, Node.js, PostgreSQL. Used for match scoring; list only skills you really have." },
  { group: "Professional information", name: "languages", label: "Languages", type: "textarea", help: "e.g. English (fluent), Swedish (basic)" },
  { group: "Professional information", name: "education", label: "Education", type: "textarea" },
  { group: "Professional information", name: "certifications", label: "Certifications", type: "textarea", help: "Only list certifications you actually hold. Leave empty if none." },
  { group: "Employment preferences", name: "employmentType", label: "Employment type", help: "e.g. Full-time, Contract" },
  {
    group: "Employment preferences",
    name: "remotePreference",
    label: "Remote preference",
    type: "select",
    options: [
      { value: "", label: "Not configured" },
      { value: "remote", label: "Remote" },
      { value: "hybrid", label: "Hybrid" },
      { value: "onsite", label: "On-site" },
      { value: "any", label: "No preference" },
    ],
  },
  { group: "Employment preferences", name: "willingToRelocate", label: "Willing to relocate", type: "select", options: yesNoUnset },
  { group: "Employment preferences", name: "noticePeriod", label: "Notice period", help: "e.g. 1 month" },
  { group: "Employment preferences", name: "preferredSalary", label: "Preferred salary", help: "Include currency and period, e.g. 70000 SEK / month" },
  {
    group: "Work authorization",
    name: "workAuthorization",
    label: "Work authorization",
    type: "textarea",
    help: "Describe truthfully, e.g. 'Authorized to work in Sweden without sponsorship'. If empty, the agent will send such questions to manual review.",
  },
  { group: "Work authorization", name: "references", label: "References", type: "textarea", help: "Leave empty if you do not want to provide references; such applications will be skipped." },
];

export const applicationProfileSchema = z.object({
  fullName: z.string().trim().max(200).default(""),
  email: z.union([z.literal(""), z.string().trim().email("Invalid email")]).default(""),
  phone: z.string().trim().max(50).default(""),
  location: z.string().trim().max(200).default(""),
  linkedin: z.union([z.literal(""), z.string().trim().url("Invalid URL")]).default(""),
  github: z.union([z.literal(""), z.string().trim().url("Invalid URL")]).default(""),
  portfolio: z.union([z.literal(""), z.string().trim().url("Invalid URL")]).default(""),
  yearsExperience: z
    .string()
    .trim()
    .regex(/^(\d{1,2}(\.\d)?)?$/, "Enter a number, e.g. 8")
    .default(""),
  currentRole: z.string().trim().max(200).default(""),
  skills: z.string().trim().max(2000).default(""),
  noticePeriod: z.string().trim().max(200).default(""),
  preferredSalary: z.string().trim().max(200).default(""),
  employmentType: z.string().trim().max(200).default(""),
  remotePreference: z.enum(["", "remote", "hybrid", "onsite", "any"]).default(""),
  workAuthorization: z.string().trim().max(1000).default(""),
  willingToRelocate: z.enum(["", "yes", "no"]).default(""),
  languages: z.string().trim().max(1000).default(""),
  education: z.string().trim().max(2000).default(""),
  certifications: z.string().trim().max(2000).default(""),
  references: z.string().trim().max(2000).default(""),
});
export type ApplicationProfile = z.infer<typeof applicationProfileSchema>;

/** Fields that must be filled for the agent to submit anything. */
export const REQUIRED_PROFILE_FIELDS: (keyof ApplicationProfile)[] = ["fullName", "email", "phone", "location"];

// ---------- Automation settings ----------

export const automationSettingsSchema = z.object({
  mode: z.enum(["manual", "approval", "autonomous"]),
  maxPerDay: z.coerce.number().int().min(0).max(1000),
  maxPerWeek: z.coerce.number().int().min(0).max(5000),
  minMatchScore: z.coerce.number().int().min(0).max(100),
  maxPerCompanyPerWeek: z.coerce.number().int().min(0).max(100),
  maxPerRoleCompany: z.coerce.number().int().min(0).max(10),
  targetRoles: z.string().trim().max(2000).default(""),
  allowedLocations: z.string().trim().max(2000).default(""),
  allowedEmploymentTypes: z.string().trim().max(500).default(""),
  disabledSources: z.array(z.enum(["jobtech", "arbeitnow", "remotive"])).default([]),
  scheduleEnabled: z.boolean(),
  scheduleTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM"),
  weekdaysOnly: z.boolean(),
});
export type AutomationSettings = z.infer<typeof automationSettingsSchema>;

export const DEFAULT_AUTOMATION_SETTINGS: AutomationSettings = {
  mode: "approval",
  disabledSources: [],
  maxPerDay: 10,
  maxPerWeek: 50,
  minMatchScore: 70,
  maxPerCompanyPerWeek: 3,
  maxPerRoleCompany: 1,
  targetRoles: "",
  allowedLocations: "",
  allowedEmploymentTypes: "",
  scheduleEnabled: true,
  scheduleTime: "09:00",
  weekdaysOnly: true,
};

// ---------- Reusable answers ----------

export const ANSWER_KINDS = [
  { value: "static", label: "Fixed answer" },
  { value: "profile_field", label: "From application profile" },
  { value: "ai_template", label: "AI-customized from job description" },
] as const;

export const reusableAnswerSchema = z
  .object({
    question: z.string().trim().min(3, "Question is required").max(500),
    kind: z.enum(["static", "profile_field", "ai_template"]),
    answer: z.string().trim().max(4000).default(""),
    profileField: z.string().trim().default(""),
  })
  .superRefine((v, ctx) => {
    if (v.kind === "static" && !v.answer)
      ctx.addIssue({ code: "custom", path: ["answer"], message: "Answer is required for a fixed answer" });
    if (v.kind === "ai_template" && !v.answer)
      ctx.addIssue({ code: "custom", path: ["answer"], message: "Provide guidance/instructions for the AI" });
    if (v.kind === "profile_field" && !PROFILE_FIELDS.some((f) => f.name === v.profileField))
      ctx.addIssue({ code: "custom", path: ["profileField"], message: "Choose a profile field" });
  });
export type ReusableAnswerInput = z.infer<typeof reusableAnswerSchema>;

export type RawJob = {
  source: string;
  publishedAt?: string | null;
  externalId?: string | null;
  url: string;
  company: string;
  title: string;
  location?: string | null;
  employmentType?: string | null;
  description?: string | null;
};

export type JobStatus = "new" | "qualified" | "skipped" | "review" | "applied";

export const JOB_STATUS_LABEL: Record<JobStatus, string> = {
  new: "New",
  qualified: "Qualified",
  skipped: "Skipped",
  review: "Skipped — Requires Manual Review",
  applied: "Applied",
};

export type ScoreComponent = {
  key: "role" | "skills" | "location" | "experience" | "employment";
  label: string;
  points: number;
  max: number;
  note: string;
};

export type ScoreSignals = {
  roleOk: boolean;
  locationOk: boolean;
  employmentOk: boolean;
  skillsOk: boolean;
  skillsMatched: string[];
  requirementGaps: string[];
  requiredYears: number | null;
  experience: "ok" | "too_high" | "unknown";
};

export type ScoreResult = {
  score: number;
  components: ScoreComponent[];
  signals: ScoreSignals;
};

export type Preferences = {
  targetRoles: string[];
  allowedLocations: string[];
  allowedEmploymentTypes: string[];
};

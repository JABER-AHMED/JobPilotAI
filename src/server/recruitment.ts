import "server-only";
import { z } from "zod";
import { sql } from "./pg";
import { appendAudit } from "./repo";

export const stages = ["Applied", "Recruiter reply", "Screening", "Technical interview", "Final interview", "Offer", "Accepted", "Rejected", "Withdrawn", "No response"] as const;
export const interviewStages = ["Screening", "Technical interview", "Final interview"];
export const stageEvent = "Recruitment stage updated";
type Milestone = { application_id: number; detail: typeof stages[number]; ts: string };

/** Submission status stays terminal. Recruitment progress is a stream of account-owned audit events. */
export async function recordStage(id: number, input: unknown) {
  const stage = z.enum(stages).parse(input);
  return sql.begin(async tx => {
    const [app] = await tx`SELECT id FROM applications WHERE user_id = current_user_id()
      AND id = ${id} AND status = 'applied' FOR UPDATE`;
    if (!app) return false;
    const [last] = await tx`SELECT detail FROM audit_log WHERE user_id = current_user_id()
      AND application_id = ${id} AND action = ${stageEvent} ORDER BY id DESC LIMIT 1`;
    if (last?.detail !== stage) await appendAudit({ action: stageEvent, detail: stage, applicationId: id });
    return true;
  });
}

export async function listMilestones() {
  const rows = await sql<Milestone[]>`SELECT application_id, detail, ts FROM audit_log
    WHERE user_id = current_user_id() AND action = ${stageEvent} ORDER BY id DESC`;
  const result = new Map<number, Milestone[]>();
  for (const row of rows) {
    const history = result.get(row.application_id) ?? [];
    history.push(row);
    result.set(row.application_id, history);
  }
  return result;
}

export async function recruitmentSummary() {
  const [stats] = await sql<{ confirmed: number; interviewed: number; offers: number }[]>`
    SELECT count(DISTINCT a.id)::int confirmed,
      count(DISTINCT a.id) FILTER (WHERE e.detail = ANY(${interviewStages}))::int interviewed,
      count(DISTINCT a.id) FILTER (WHERE e.detail IN ('Offer', 'Accepted'))::int offers
    FROM applications a LEFT JOIN audit_log e ON e.application_id = a.id AND e.user_id = a.user_id AND e.action = ${stageEvent}
    WHERE a.user_id = current_user_id() AND a.status = 'applied'`;
  return { ...stats, rate: stats.confirmed ? Math.round(stats.interviewed * 100 / stats.confirmed) : null };
}

/** A candidate confirms an external application or verifies a previously uncertain submission. */
export async function confirmApplied(id: number) {
  return sql.begin(async tx => {
    const [app] = await tx`UPDATE applications SET status = 'applied', status_reason = NULL,
      submitted_at = COALESCE(submitted_at, now()) WHERE user_id = current_user_id() AND id = ${id}
      AND status IN ('prepared', 'awaiting_approval', 'submitted_uncertain', 'skipped_manual_review', 'failed')
      RETURNING job_id`;
    if (!app) return false;
    await tx`UPDATE jobs SET status = 'applied' WHERE user_id = current_user_id() AND id = ${app.job_id}`;
    await tx`UPDATE review_queue SET status = 'resolved', resolved_at = now()
      WHERE user_id = current_user_id() AND application_id = ${id} AND status = 'open'`;
    await appendAudit({ action: "Submission confirmed by candidate", applicationId: id });
    return true;
  });
}

export async function selectApplicationCv(applicationId: number, cvId: number) {
  return sql.begin(async tx => {
    const [cv] = await tx`SELECT name, version, file_path, text FROM cvs WHERE user_id = current_user_id() AND id = ${cvId}`;
    if (!cv) return false;
    const label = `${cv.name} v${cv.version}`;
    const result = await tx`UPDATE applications SET cv_version = ${label},
      documents_json = ${JSON.stringify([{ type: "cv", path: cv.file_path, text: cv.text }])}
      WHERE user_id = current_user_id() AND id = ${applicationId} AND status IN ('prepared', 'awaiting_approval')`;
    if (!result.count) return false;
    await appendAudit({ action: "Selected application CV", detail: label, applicationId });
    return true;
  });
}

export type ConversionRow = {
  dimension: "total" | "source" | "month" | "score" | "cv" | "role";
  label: string;
  confirmed: number;
  interviewed: number;
  offers: number;
  rate: number | null;
};

export const periods = [0, 30, 90, 180, 365] as const;
export type Period = typeof periods[number];

/** Group by submission date, counting an application once across its entire stage history. */
export async function conversionReport(days: Period, source: string, now = new Date(), role = "") {
  const sources = await sql<{source:string}[]>`SELECT DISTINCT source FROM applications
    WHERE user_id = current_user_id() AND status = 'applied' ORDER BY source`;
  const available = sources.map(row => row.source);
  const selected = available.includes(source) ? source : "";
  const titles = await sql<{title:string}[]>`SELECT min(trim(title)) AS title FROM applications
    WHERE user_id = current_user_id() AND status='applied' GROUP BY lower(trim(title)) ORDER BY title`;
  const roles = titles.map(row => row.title);
  const selectedRole = roles.includes(role) ? role : "";
  const rows = await sql<Omit<ConversionRow,"rate">[]>`
    WITH cohort AS (
      SELECT a.id, a.source, trim(a.title) AS title, coalesce(a.cv_version, 'Unrecorded') AS cv,
        coalesce(to_char(a.submitted_at AT TIME ZONE 'Europe/Stockholm', 'YYYY-MM'), 'Undated') AS month,
        CASE WHEN a.match_score IS NULL THEN 'Unscored' WHEN a.match_score >= 90 THEN '90–100'
          WHEN a.match_score >= 80 THEN '80–89' WHEN a.match_score >= 70 THEN '70–79' ELSE 'Below 70' END AS band,
        bool_or(e.detail = ANY(${interviewStages})) AS interviewed,
        bool_or(e.detail IN ('Offer', 'Accepted')) AS offered
      FROM applications a
      LEFT JOIN audit_log e ON e.application_id = a.id AND e.user_id = a.user_id AND e.action = ${stageEvent}
      WHERE a.user_id = current_user_id() AND a.status = 'applied'
        AND (${selected} = '' OR a.source = ${selected})
        AND (${selectedRole} = '' OR lower(trim(a.title)) = lower(${selectedRole}))
        AND (${days}::int = 0 OR (a.submitted_at <= ${now.toISOString()}::timestamptz AND
          (a.submitted_at AT TIME ZONE 'Europe/Stockholm')::date >=
          (${now.toISOString()}::timestamptz AT TIME ZONE 'Europe/Stockholm')::date - (${days}::int - 1)))
      GROUP BY a.id
    )
    SELECT d.dimension, min(d.label) AS label, count(*)::int AS confirmed,
      count(*) FILTER (WHERE interviewed)::int AS interviewed, count(*) FILTER (WHERE offered)::int AS offers
    FROM cohort CROSS JOIN LATERAL (VALUES
      ('total','All'), ('source',source), ('month',month), ('score',band), ('cv',cv), ('role',title)
    ) AS d(dimension,label)
    GROUP BY d.dimension, CASE WHEN d.dimension='role' THEN lower(d.label) ELSE d.label END ORDER BY confirmed DESC, label`;
  const groups = rows.map(r => ({ ...r, rate: Math.round(100 * r.interviewed / r.confirmed) }));
  const total: ConversionRow = groups.find(r => r.dimension === "total") ??
    {dimension:"total", label:"All", confirmed:0, interviewed:0, offers:0, rate:null};
  const by = (dimension: ConversionRow["dimension"]) => groups.filter(row => row.dimension === dimension);
  const bands = ["90–100","80–89","70–79","Below 70","Unscored"];
  return {
    total, selected, available, roles, selectedRole, titles:by("role"), sources: by("source"), cvs: by("cv"),
    months: by("month").sort((a,b) => b.label.localeCompare(a.label)),
    scores: by("score").sort((a,b) => bands.indexOf(a.label) - bands.indexOf(b.label)),
  };
}

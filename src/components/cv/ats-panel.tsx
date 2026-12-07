"use client";

import { Badge, cx } from "@/components/ui";
import { inputClass } from "@/components/forms/fields";
import type { AtsReport, AtsStatus } from "@/lib/cv/ats";

const TONE: Record<AtsStatus, "success" | "warning" | "danger"> = { pass: "success", warn: "warning", fail: "danger" };
const LABEL: Record<AtsStatus, string> = { pass: "Good", warn: "Improve", fail: "Fix" };
const ORDER: AtsStatus[] = ["fail", "warn", "pass"];

export function AtsPanel({ report, jobText, onJobText }: { report: AtsReport; jobText: string; onJobText: (v: string) => void }) {
  const R = 46;
  const C = 2 * Math.PI * R;
  const s = report.score;
  const color = s >= 80 ? "#10b981" : s >= 60 ? "#f59e0b" : "#ef4444";
  const verdict = s >= 80 ? "Strong, ATS-friendly" : s >= 60 ? "Good, a few fixes left" : "Needs work";
  const checks = [...report.checks].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-5">
        <div className="relative size-28 shrink-0">
          <svg viewBox="0 0 110 110" className="size-full -rotate-90" role="img" aria-label={`ATS score ${s} out of 100`}>
            <circle cx="55" cy="55" r={R} fill="none" strokeWidth="10" className="stroke-surface-2" />
            <circle cx="55" cy="55" r={R} fill="none" strokeWidth="10" strokeLinecap="round" stroke={color} strokeDasharray={C} strokeDashoffset={C * (1 - s / 100)} />
          </svg>
          <div className="absolute inset-0 grid place-items-center">
            <div className="text-center">
              <p className="text-3xl font-bold leading-none tabular-nums">{s}</p>
              <p className="mt-0.5 text-[10px] uppercase tracking-wide text-muted">ATS score</p>
            </div>
          </div>
        </div>
        <div className="min-w-0">
          <p className="font-semibold">{verdict}</p>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            Checks structure, wording and keywords. It is a guide, not a real ATS, so no tool can promise a pass.
          </p>
        </div>
      </div>

      <label className="block">
        <span className="mb-1.5 block text-sm font-medium">Target job (optional)</span>
        <textarea
          rows={4}
          value={jobText}
          onChange={(e) => onJobText(e.target.value)}
          placeholder="Paste a job description to see which of its key terms your CV is missing."
          className={inputClass}
        />
      </label>

      {report.keywords && (
        <div className="rounded-xl bg-surface-2/70 p-4">
          <p className="text-sm font-medium">
            Keyword match: {report.keywords.matched.length}/{report.keywords.total}
          </p>
          {report.keywords.missing.length > 0 && (
            <>
              <p className="mt-3 text-xs text-muted">Missing (add only what is true for you):</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {report.keywords.missing.map((k) => (
                  <Badge key={k} tone="warning">
                    {k}
                  </Badge>
                ))}
              </div>
            </>
          )}
          {report.keywords.matched.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {report.keywords.matched.map((k) => (
                <Badge key={k} tone="success">
                  {k}
                </Badge>
              ))}
            </div>
          )}
        </div>
      )}

      <ul className="divide-y divide-border">
        {checks.map((c) => (
          <li key={c.id} className="flex items-start gap-3 py-3 first:pt-0">
            <span className={cx("mt-0.5")}>
              <Badge tone={TONE[c.status]}>{LABEL[c.status]}</Badge>
            </span>
            <div className="min-w-0">
              <p className="text-sm font-medium">{c.label}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted">{c.tip}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

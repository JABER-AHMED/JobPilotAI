"use client";

import { RewritePanel } from "./rewrite-panel";
import { useDeferredValue, useMemo, useState, useTransition, type ReactNode } from "react";
import { publishCvDocAction, saveCvDocAction } from "@/app/actions";
import { AtsPanel } from "@/components/cv/ats-panel";
import { CvPreview } from "@/components/cv/preview";
import { inputClass } from "@/components/forms/fields";
import { Button, Card, cx } from "@/components/ui";
import { checkAts } from "@/lib/cv/ats";
import type { CvData } from "@/lib/cv/schema";
import { TEMPLATES, renderCvHtml, type TemplateId } from "@/lib/cv/templates";

function F({ label, hint, className, children }: { label: string; hint?: string; className?: string; children: ReactNode }) {
  return (
    <label className={cx("block", className)}>
      <span className="mb-1.5 block text-sm font-medium">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

function Text({ label, value, onChange, placeholder, className, hint }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; className?: string; hint?: string }) {
  return (
    <F label={label} className={className} hint={hint}>
      <input className={inputClass} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </F>
  );
}

function ItemShell({ title, onUp, onDown, onRemove, children }: { title: string; onUp?: () => void; onDown?: () => void; onRemove: () => void; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-surface-2/40 p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="truncate text-sm font-semibold">{title}</p>
        <div className="flex shrink-0 gap-1">
          {onUp && (
            <button type="button" onClick={onUp} aria-label="Move up" className="rounded-lg px-2 py-1 text-sm text-muted hover:bg-surface hover:text-foreground">
              ↑
            </button>
          )}
          {onDown && (
            <button type="button" onClick={onDown} aria-label="Move down" className="rounded-lg px-2 py-1 text-sm text-muted hover:bg-surface hover:text-foreground">
              ↓
            </button>
          )}
          <button type="button" onClick={onRemove} aria-label="Remove" className="rounded-lg px-2 py-1 text-sm text-danger hover:bg-danger/10">
            Remove
          </button>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">{children}</div>
    </div>
  );
}

const AddButton = ({ onClick, children }: { onClick: () => void; children: string }) => (
  <Button type="button" onClick={onClick} className="w-full border-dashed">
    + {children}
  </Button>
);

function move<T>(arr: T[], i: number, dir: -1 | 1) {
  const j = i + dir;
  if (j < 0 || j >= arr.length) return;
  [arr[i], arr[j]] = [arr[j], arr[i]];
}

export function CvEditor({ id, initial, jobId, ai, initialJobText = "" }: { jobId?: number; ai?: boolean; initialJobText?: string; id: number; initial: { name: string; template: TemplateId; data: CvData } }) {
  const [name, setName] = useState(initial.name);
  const [template, setTemplate] = useState<TemplateId>(initial.template);
  const [data, setData] = useState<CvData>(initial.data);
  const [jobText, setJobText] = useState(initialJobText);
  const [tab, setTab] = useState<"preview" | "ats">("preview");
  const [makeDefault, setMakeDefault] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const edit = (fn: (d: CvData) => void) => {
    setData((p) => {
      const n = structuredClone(p);
      fn(n);
      return n;
    });
    setDirty(true);
    setStatus(null);
  };

  const deferredData = useDeferredValue(data);
  const deferredJob = useDeferredValue(jobText);
  const html = useMemo(() => renderCvHtml(data, template, { preview: true }), [data, template]);
  const report = useMemo(() => checkAts(deferredData, deferredJob), [deferredData, deferredJob]);

  const save = async () => {
    const r = await saveCvDocAction(id, { name, template, data });
    setStatus({ ok: r.ok, text: r.message });
    if (r.ok) setDirty(false);
    return r.ok;
  };
  const onSave = () => start(async () => void (await save()));
  const onDownload = () =>
    start(async () => {
      if (!(await save())) return;
      const a = document.createElement("a");
      a.href = `/api/cv/${id}/pdf`;
      a.click();
    });
  const onPublish = () =>
    start(async () => {
      if (!(await save())) return;
      const r = await publishCvDocAction(id, makeDefault);
      setStatus({ ok: r.ok, text: r.message });
    });

  const b = data.basics;
  const scoreColor = report.score >= 80 ? "text-success" : report.score >= 60 ? "text-warning" : "text-danger";

  return (
    <div className="space-y-6">
      {jobId && <RewritePanel {...{ jobId, id, data, edit, ai, dirty }} />}
      <div className="card-shadow flex flex-wrap items-end gap-3 rounded-2xl border border-border bg-surface p-4">
        <F label="CV name" className="min-w-52 flex-1">
          <input
            className={inputClass}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setDirty(true);
            }}
          />
        </F>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" onClick={onSave} disabled={pending || !dirty}>
            {pending ? "Working…" : dirty ? "Save changes" : "Saved"}
          </Button>
          <Button type="button" onClick={onDownload} disabled={pending}>
            Download PDF
          </Button>
          <Button type="button" variant="primary" onClick={onPublish} disabled={pending}>
            Use for applications
          </Button>
        </div>
        <label className="flex w-full items-center gap-2 text-xs text-muted">
          <input type="checkbox" checked={makeDefault} onChange={(e) => setMakeDefault(e.target.checked)} />
          Make it the default CV when publishing. Publishing adds this CV (as a PDF) to Settings → CVs for the agent to attach.
        </label>
        {status && (
          <p role="status" className={cx("w-full text-sm", status.ok ? "text-success" : "text-danger")}>
            {status.text}
          </p>
        )}
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)]">
        {/* Form */}
        <div className="space-y-6">
          <Card title="Template" description="All four are single-column, text-only layouts that ATS can read.">
            <div className="grid gap-3 sm:grid-cols-2">
              {TEMPLATES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setTemplate(t.id);
                    setDirty(true);
                  }}
                  aria-pressed={template === t.id}
                  className={cx(
                    "rounded-xl border p-3.5 text-left transition",
                    template === t.id ? "border-primary bg-primary/8 ring-2 ring-primary/30" : "border-border hover:border-primary/40",
                  )}
                >
                  <p className="text-sm font-semibold">{t.name}</p>
                  <p className="mt-0.5 text-xs text-muted">{t.description}</p>
                  <p className="mt-1.5 text-[11px] text-muted">Best for: {t.bestFor}</p>
                </button>
              ))}
            </div>
          </Card>

          <Card title="Contact">
            <div className="grid gap-3 sm:grid-cols-2">
              <Text label="Full name" value={b.fullName} onChange={(v) => edit((d) => void (d.basics.fullName = v))} />
              <Text label="Headline" value={b.headline} placeholder="Full-Stack Developer" onChange={(v) => edit((d) => void (d.basics.headline = v))} />
              <Text label="Email" value={b.email} onChange={(v) => edit((d) => void (d.basics.email = v))} />
              <Text label="Phone" value={b.phone} placeholder="+46 70 123 45 67" onChange={(v) => edit((d) => void (d.basics.phone = v))} />
              <Text label="Location" value={b.location} placeholder="Stockholm, Sweden" className="sm:col-span-2" onChange={(v) => edit((d) => void (d.basics.location = v))} />
            </div>
            <div className="mt-4 space-y-3">
              {b.links.map((l, i) => (
                <div key={i} className="grid grid-cols-[7rem_minmax(0,1fr)_auto] items-end gap-2">
                  <Text label="Label" value={l.label} placeholder="LinkedIn" onChange={(v) => edit((d) => void (d.basics.links[i].label = v))} />
                  <Text label="URL" value={l.url} placeholder="https://…" onChange={(v) => edit((d) => void (d.basics.links[i].url = v))} />
                  <button type="button" onClick={() => edit((d) => void d.basics.links.splice(i, 1))} aria-label="Remove link" className="mb-1 rounded-lg px-2 py-2 text-sm text-danger hover:bg-danger/10">
                    ✕
                  </button>
                </div>
              ))}
              {b.links.length < 6 && <AddButton onClick={() => edit((d) => void d.basics.links.push({ label: "", url: "" }))}>Add link</AddButton>}
            </div>
          </Card>

          <Card title="Professional summary" description="2–4 sentences: your title, experience and strongest skills.">
            <textarea className={inputClass} rows={4} value={data.summary} onChange={(e) => edit((d) => void (d.summary = e.target.value))} />
            <p className="mt-1 text-right text-xs text-muted">{data.summary.length} characters · aim for 150–600</p>
          </Card>

          <Card title="Work experience" description="Most recent first. One achievement per line.">
            <div className="space-y-4">
              {data.experience.map((e, i) => (
                <ItemShell
                  key={i}
                  title={e.role || e.company || `Role ${i + 1}`}
                  onUp={i > 0 ? () => edit((d) => move(d.experience, i, -1)) : undefined}
                  onDown={i < data.experience.length - 1 ? () => edit((d) => move(d.experience, i, 1)) : undefined}
                  onRemove={() => edit((d) => void d.experience.splice(i, 1))}
                >
                  <Text label="Job title" value={e.role} onChange={(v) => edit((d) => void (d.experience[i].role = v))} />
                  <Text label="Company" value={e.company} onChange={(v) => edit((d) => void (d.experience[i].company = v))} />
                  <Text label="Location" value={e.location} onChange={(v) => edit((d) => void (d.experience[i].location = v))} />
                  <div className="grid grid-cols-2 gap-2">
                    <Text label="Start" value={e.start} placeholder="Jan 2022" onChange={(v) => edit((d) => void (d.experience[i].start = v))} />
                    <Text label="End" value={e.end} placeholder="Present" onChange={(v) => edit((d) => void (d.experience[i].end = v))} />
                  </div>
                  <F label="Achievements" className="sm:col-span-2" hint="One per line. Start with a verb and add numbers, e.g. “Reduced page load time by 40%”.">
                    <textarea className={inputClass} rows={5} value={e.bullets.join("\n")} onChange={(ev) => edit((d) => void (d.experience[i].bullets = ev.target.value.split("\n")))} />
                  </F>
                </ItemShell>
              ))}
              <AddButton onClick={() => edit((d) => void d.experience.push({ role: "", company: "", location: "", start: "", end: "", bullets: [""] }))}>Add role</AddButton>
            </div>
          </Card>

          <Card title="Skills" description="Group by theme. Separate items with commas.">
            <div className="space-y-4">
              {data.skills.map((s, i) => (
                <ItemShell key={i} title={s.group || `Group ${i + 1}`} onRemove={() => edit((d) => void d.skills.splice(i, 1))}>
                  <Text label="Group" value={s.group} placeholder="Languages" onChange={(v) => edit((d) => void (d.skills[i].group = v))} />
                  <F label="Items" className="sm:col-span-2">
                    <textarea className={inputClass} rows={2} value={s.items} placeholder="TypeScript, React, Node.js, PostgreSQL" onChange={(ev) => edit((d) => void (d.skills[i].items = ev.target.value))} />
                  </F>
                </ItemShell>
              ))}
              {data.skills.length < 10 && <AddButton onClick={() => edit((d) => void d.skills.push({ group: "", items: "" }))}>Add skill group</AddButton>}
            </div>
          </Card>

          <Card title="Education">
            <div className="space-y-4">
              {data.education.map((e, i) => (
                <ItemShell key={i} title={e.degree || e.school || `Education ${i + 1}`} onRemove={() => edit((d) => void d.education.splice(i, 1))}>
                  <Text label="Degree" value={e.degree} onChange={(v) => edit((d) => void (d.education[i].degree = v))} />
                  <Text label="School" value={e.school} onChange={(v) => edit((d) => void (d.education[i].school = v))} />
                  <Text label="Location" value={e.location} onChange={(v) => edit((d) => void (d.education[i].location = v))} />
                  <div className="grid grid-cols-2 gap-2">
                    <Text label="Start" value={e.start} placeholder="2016" onChange={(v) => edit((d) => void (d.education[i].start = v))} />
                    <Text label="End" value={e.end} placeholder="2020" onChange={(v) => edit((d) => void (d.education[i].end = v))} />
                  </div>
                  <Text label="Details (optional)" value={e.details} className="sm:col-span-2" onChange={(v) => edit((d) => void (d.education[i].details = v))} />
                </ItemShell>
              ))}
              <AddButton onClick={() => edit((d) => void d.education.push({ degree: "", school: "", location: "", start: "", end: "", details: "" }))}>Add education</AddButton>
            </div>
          </Card>

          <Card title="Projects" description="Optional. Great for developers and career changers.">
            <div className="space-y-4">
              {data.projects.map((p, i) => (
                <ItemShell key={i} title={p.name || `Project ${i + 1}`} onRemove={() => edit((d) => void d.projects.splice(i, 1))}>
                  <Text label="Name" value={p.name} onChange={(v) => edit((d) => void (d.projects[i].name = v))} />
                  <Text label="Link" value={p.link} placeholder="https://…" onChange={(v) => edit((d) => void (d.projects[i].link = v))} />
                  <F label="Description" className="sm:col-span-2">
                    <textarea className={inputClass} rows={2} value={p.description} onChange={(ev) => edit((d) => void (d.projects[i].description = ev.target.value))} />
                  </F>
                </ItemShell>
              ))}
              {data.projects.length < 8 && <AddButton onClick={() => edit((d) => void d.projects.push({ name: "", link: "", description: "" }))}>Add project</AddButton>}
            </div>
          </Card>

          <Card title="Certifications & languages">
            <div className="space-y-4">
              {data.certifications.map((c, i) => (
                <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_5rem_auto] items-end gap-2">
                  <Text label="Certification" value={c.name} onChange={(v) => edit((d) => void (d.certifications[i].name = v))} />
                  <Text label="Issuer" value={c.issuer} onChange={(v) => edit((d) => void (d.certifications[i].issuer = v))} />
                  <Text label="Year" value={c.year} onChange={(v) => edit((d) => void (d.certifications[i].year = v))} />
                  <button type="button" onClick={() => edit((d) => void d.certifications.splice(i, 1))} aria-label="Remove certification" className="mb-1 rounded-lg px-2 py-2 text-sm text-danger hover:bg-danger/10">
                    ✕
                  </button>
                </div>
              ))}
              {data.certifications.length < 10 && <AddButton onClick={() => edit((d) => void d.certifications.push({ name: "", issuer: "", year: "" }))}>Add certification</AddButton>}
              <Text label="Languages" value={data.languages} placeholder="Swedish (fluent), English (fluent)" hint="Comma separated." onChange={(v) => edit((d) => void (d.languages = v))} />
            </div>
          </Card>
        </div>

        {/* Preview / ATS */}
        <div className="space-y-4 xl:sticky xl:top-6">
          <div role="tablist" className="grid grid-cols-2 gap-1 rounded-xl bg-surface-2 p-1 text-sm font-medium">
            {(["preview", "ats"] as const).map((t) => (
              <button
                key={t}
                role="tab"
                aria-selected={tab === t}
                type="button"
                onClick={() => setTab(t)}
                className={cx("rounded-lg px-3 py-2 transition", tab === t ? "bg-surface shadow-sm ring-1 ring-border" : "text-muted hover:text-foreground")}
              >
                {t === "preview" ? "Preview" : (
                  <>
                    ATS check <span className={cx("ml-1 tabular-nums", scoreColor)}>{report.score}</span>
                  </>
                )}
              </button>
            ))}
          </div>
          <div className={tab === "preview" ? "" : "hidden"}>
            <CvPreview html={html} />
          </div>
          {tab === "ats" && (
            <Card>
              <AtsPanel report={report} jobText={jobText} onJobText={setJobText} />
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

import { JourneyPanels } from "@/components/insights/journey";
import { journeyReport, listingLimit } from "@/server/intelligence";
import Link from "next/link";
import { connection } from "next/server";
import { Button, EmptyState, PageHeader } from "@/components/ui";
import { conversionReport, periods, type ConversionRow } from "@/server/recruitment";

type Props = { searchParams: Promise<{days?:string; source?:string; role?:string}> };
const panel = "min-w-0 rounded-2xl border border-border bg-surface p-5 card-shadow";
const field = "mt-1 block w-full min-w-0 rounded-xl border border-border bg-surface px-3 py-2.5 text-sm";
const labels: Record<string,string> = {
  manual:"Manual", jobtech:"Platsbanken", remotive:"Remotive", arbeitnow:"Arbeitnow",
  lever:"Lever", greenhouse:"Greenhouse",
};

function Breakdown({ title, rows }: { title:string; rows:ConversionRow[] }) {
  return <section className={panel}>
    <h2 className="mb-3 font-semibold">{title}</h2>
    <ul className="divide-y divide-border">
      {rows.map(row => <li key={row.label} className="space-y-2 py-3 text-sm">
        <div className="flex items-start justify-between gap-4 font-medium">
          <span className="min-w-0 break-words">{row.dimension === "source" ? labels[row.label] ?? row.label : row.label}</span>
          <span className="tabular-nums text-primary">{row.rate}%</span>
        </div>
        <div aria-hidden className="h-2 overflow-hidden rounded-full bg-surface-2">
          <div className="h-full rounded-full bg-primary" style={{width:row.rate + "%"}} />
        </div>
        <p className="flex flex-wrap justify-between gap-1 text-xs text-muted">
          <span>{row.interviewed} of {row.confirmed} reached interview · {row.offers} {row.offers === 1 ? "offer" : "offers"}</span>
          {row.confirmed < 5 && <span className="text-warning">Small sample</span>}
        </p>
      </li>)}
    </ul>
  </section>;
}

async function Report({searchParams}:Props) {
  await connection();
  const params = await searchParams;
  const days = periods.find(n => String(n) === params.days) ?? 0;
  const [report, journey] = await Promise.all([conversionReport(days,params.source ?? "",new Date(),params.role ?? ""),journeyReport()]);
  const {total} = report;
  return <div className="space-y-5">
    <JourneyPanels report={journey} limit={listingLimit}/>
    <h2 id="conversion" className="scroll-mt-32 text-xl font-semibold">Interview conversion</h2>
    <form className={panel + " grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_1fr_auto_auto]"} action="/insights#conversion">
      <label className="min-w-0 text-sm font-medium">Submitted
        <select name="days" className={field} defaultValue={days}>
          {periods.map(n => <option key={n} value={n}>{n ? "Last " + n + " days" : "All time"}</option>)}
        </select>
      </label>
      <label className="min-w-0 text-sm font-medium">Job source
        <select name="source" className={field} defaultValue={report.selected}>
          <option value="">All sources</option>
          {report.available.map(s => <option key={s} value={s}>{labels[s] ?? s}</option>)}
        </select>
      </label>
      <label className="min-w-0 text-sm font-medium">Job title
        <select name="role" className={field + " w-full"} defaultValue={report.selectedRole}>
          <option value="">All job titles</option>
          {report.roles.map(role => <option key={role} value={role}>{role}</option>)}
        </select>
      </label>
      <Button type="submit" variant="primary">Apply filters</Button>
      <Link href="/insights" className="px-2 py-2.5 text-sm text-muted">Reset</Link>
    </form>
    {!total.confirmed ? <EmptyState title="No confirmed applications in this selection" description="Try a wider date range or confirm submissions in Applications." /> : <>
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[["Interview rate",total.rate + "%"],["Confirmed applications",total.confirmed],["Reached interview",total.interviewed],["Offers",total.offers]].map(([label,value],i) =>
          <div key={label} className={i === 0 ? "rounded-2xl bg-brand p-5 text-white" : panel}>
            <p className="text-sm">{label}</p><p className="mt-1 text-3xl font-semibold tabular-nums">{value}</p>
          </div>)}
      </section>
      <p className="text-sm text-muted">The interview rate counts confirmed applications with at least one recorded screening, technical or final interview. Offers include acceptances. Each application counts once per metric, even after a later rejection.</p>
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Breakdown title="Job source" rows={report.sources} />
        <Breakdown title="Match score at preparation" rows={report.scores} />
        <Breakdown title="Submission month" rows={report.months} />
        <Breakdown title="CV version" rows={report.cvs} />
        <Breakdown title="Job title" rows={report.titles} />
      </div>
      <p className="text-xs text-muted">Dates use Stockholm time. Recent submissions have had less time to receive a reply. Groups under five applications are marked for caution. Results depend on the stages you record.</p>
    </>}
  </div>;
}

export default function InsightsPage(props:Props) {
  return <>
    <PageHeader title="Insights" description="Follow your search from the first match to an offer."
      actions={<Link className="text-sm font-medium text-primary" href="/market">Explore market →</Link>} />
    <Report {...props} />
  </>;
}

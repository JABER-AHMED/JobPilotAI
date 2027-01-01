import Link from "next/link";
import { connection } from "next/server";
import { Button, PageHeader } from "@/components/ui";
import { boards, contacts } from "@/server/network";
import { listingLimit, marketReport, type MarketJob } from "@/server/intelligence";
import { getAIProvider } from "@/server/ai";
import { boardSchema } from "@/lib/sources/boards";
import { applicationUrl } from "@/lib/automation/boards";
import { APPLICATION_STATUS_LABEL } from "@/lib/status";
import { priorityGaps, timing } from "@/lib/market";
import { localPlan } from "@/lib/ai/career";
import { watchAction } from "../network/actions";
import { Roadmap } from "./roadmap";
import { Times } from "./times";

const panel = "min-w-0 space-y-4 rounded-2xl border border-border bg-surface p-5 text-sm card-shadow";
const field = "min-w-0 rounded-xl border border-border bg-surface p-2.5";
const link = "font-medium text-primary hover:underline";
const companyKey = (name:string)=>name.trim().toLowerCase();

function employers(jobs:MarketJob[]) {
  const groups = new Map<string,MarketJob[]>();
  for (const j of jobs) {
    const key = companyKey(j.company);
    const group = groups.get(key) ?? [];
    group.push(j);
    groups.set(key,group);
  }
  return [...groups].map(([key,rows])=>{
    const scores = rows.flatMap(j=>j.score===null ? [] : [j.score]);
    return {key,name:rows[0].company,rows,best:scores.length ? Math.max(...scores) : null,
      average:scores.length ? Math.round(scores.reduce((sum,n)=>sum+n,0)/scores.length) : null};
  }).sort((a,b)=>b.rows.length-a.rows.length || (b.best ?? -1)-(a.best ?? -1) || a.name.localeCompare(b.name));
}
type Employer = ReturnType<typeof employers>[number];
type Report = Awaited<ReturnType<typeof marketReport>>;

function inferBoard(job:MarketJob) {
  const [platform,slug] = job.external_id?.split(":") ?? [];
  const input = {company:job.company,platform,slug};
  const known = boardSchema.safeParse(input);
  if (known.success) return known.data;
  const url = applicationUrl(job.url);
  if (!url) return;
  const {hostname,pathname} = new URL(url);
  return boardSchema.safeParse({company:job.company,slug:pathname.split("/")[1],
    platform:hostname==="jobs.eu.lever.co" ? "lever-eu" : hostname==="jobs.lever.co" ? "lever" : "greenhouse"}).data;
}

async function Profile({group,report}:{group:Employer;report:Report}) {
  const [watched,people] = await Promise.all([boards(),contacts()]);
  const same = ({company}:{company:string})=>companyKey(company)===group.key;
  const applications = report.apps.filter(same);
  const sent = applications.filter(a=>a.status==="applied");
  const interviewed = sent.filter(a=>a.interviewed).length;
  const counts = report.skills.map(s=>({name:s.name,n:group.rows.filter(j=>j.skills.has(s.key)).length}))
    .filter(s=>s.n).sort((a,b)=>b.n-a.n).slice(0,5);
  const board = group.rows.map(inferBoard).find(Boolean);
  return <>
    <p>Average match <strong>{group.average ?? "—"}</strong> · Best <strong>{group.best ?? "—"}</strong> · {group.rows.filter(j=>j.assisted).length} eligible for Apply with AI</p>
    {!!counts.length && <p>Most frequent skills · {counts.map(s=>s.name+" ("+s.n+")").join(", ")}</p>}
    <div className="space-y-2 rounded-xl bg-surface-2 p-4">
      <h3 className="font-semibold">Your history · all time</h3>
      <p>{sent.length} confirmed · {interviewed} reached interview {sent.length ? "("+Math.round(100*interviewed/sent.length)+"%)" : ""}</p>
      {applications.map(a=><Link className={"block "+link} key={a.id} href={"/applications?app="+a.id+"#app-"+a.id}>{a.title} · {a.stage ?? APPLICATION_STATUS_LABEL[a.status]}</Link>)}
      <p>Recruiters · {people.filter(same).map(p=>p.name).join(", ") || "None linked"}　<Link className={link} href="/network#recruiters">Manage contacts →</Link></p>
    </div>
    {watched.some(same) ? <Link className={link} href="/network">On your watchlist →</Link> :
      <details>
        <summary className={"cursor-pointer "+link}>Add to watchlist</summary>
        <p className="my-2 text-muted">Check the board ID on the employer’s careers page. Discovery uses your existing automation settings.</p>
        <form action={watchAction} className="flex flex-wrap gap-2" key={group.key}>
          <input className={field} name="company" required aria-label="Company" maxLength={100} defaultValue={group.name.slice(0,100)} />
          <select className={field} name="platform" aria-label="Careers platform" defaultValue={board?.platform}>
            <option value="greenhouse">Greenhouse</option><option value="lever">Lever</option><option value="lever-eu">Lever EU</option>
          </select>
          <input className={field} name="slug" required aria-label="Board ID" placeholder="Board ID" defaultValue={board?.slug} maxLength={80} pattern="[a-zA-Z0-9][a-zA-Z0-9_\-]*" />
          <Button type="submit" variant="primary">Watch company</Button>
        </form>
      </details>}
  </>;
}

type Params = {sweden?:string;strong?:string;skill?:string;company?:string;skipped?:string};
async function Market({searchParams}:{searchParams:Promise<Params>}) {
  await connection();
  const params = await searchParams;
  const sweden = params.sweden==="1", strong = params.strong==="1";
  const [report,provider] = await Promise.all([marketReport(sweden,strong),getAIProvider()]);
  const {jobs,skills} = report;
  const groups = employers(jobs);
  const selected = groups.find(g=>g.key===params.company);
  const skill = skills.find(s=>s.key===params.skill);
  const skipped = params.skipped==="1";
  const matches = selected?.rows ?? jobs.filter(j=>skill && j.skills.has(skill.key) && (!skipped || j.skipped));
  const gaps = priorityGaps(skills);
  const href = (extra:Params={})=>"/market?"+new URLSearchParams({sweden:sweden?"1":"0",strong:strong?"1":"0",...extra});
  const toggle = "rounded-lg px-3 py-2 text-sm font-medium hover:text-primary aria-current:bg-surface aria-current:text-primary aria-current:shadow-sm";
  return <div className="space-y-5 [overflow-wrap:anywhere]">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap gap-1 rounded-xl bg-surface-2 p-1">
        <Link className={toggle} aria-current={!strong} href={href({strong:"0"})}>All jobs</Link>
        <Link className={toggle} aria-current={strong} href={href({strong:"1"})}>Strong · 80+</Link>
        <Link className={toggle+" border-l border-border"} aria-current={sweden} href={href({sweden:sweden?"0":"1"})}>Sweden only {sweden && "✓"}</Link>
      </div>
      <p className="text-sm text-muted">{jobs.length} of {report.sampled} {report.sampled===1 ? "listing" : "listings"} · {groups.length} {groups.length===1 ? "employer" : "employers"}</p>
    </div>
    <p className="text-sm text-muted">Based on your latest {listingLimit} unique jobs, including skipped and dismissed listings. Vacancies may have closed.</p>
    {!jobs.length ? <section className={panel}>No listings in this selection. <Link className={link} href="/jobs">Discover jobs →</Link></section> : <>
      {(selected || skill) && <section id="matches" className={panel+" scroll-mt-32"}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">{selected?.name ?? skill?.name} · {matches.length} {skipped ? "skipped or rejected" : matches.length===1 ? "listing" : "listings"}</h2>
          <Link className={link} href={href()}>Close</Link>
        </div>
        {selected && <Profile group={selected} report={report}/>}
        <ul className="max-h-80 divide-y divide-border overflow-y-auto">{matches.map(j=><li key={j.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
          <Link prefetch={false} href={"/jobs?job="+j.id} className={link}>{j.title} · {j.company}</Link>
          <span>{skill && j.skills.get(skill.key)+" · "}{j.score ?? "—"}/100　{j.assisted && <Link prefetch={false} className={link} href={j.app ? "/applications?app="+j.app.id+"#app-"+j.app.id : "/jobs?job="+j.id}>Apply with AI →</Link>}</span>
        </li>)}</ul>
      </section>}
      <div className="grid items-start gap-5 xl:grid-cols-[3fr_2fr]">
        <section className={panel}>
          <h2 className="text-lg font-semibold">Skills employers ask for</h2>
          <p>{gaps.length ? gaps[0].name+" leads your gaps · "+gaps[0].required+" required, "+gaps[0].preferred+" preferred." : "No clear priority gaps in recognised technologies."}</p>
          <p className="text-xs text-muted"><span className="text-emerald-500">●</span> In profile　<span className="text-amber-500">●</span> Missing　<Link href="/settings/application-profile" className={link}>Edit skills →</Link></p>
          <div className="max-h-[28rem] space-y-3 overflow-y-auto pr-2">
            {skills.map(s=><Link prefetch={false} className="block rounded-lg hover:bg-surface-2" key={s.key} href={href({skill:s.key})+"#matches"}>
              <div className="flex items-center gap-3">
                <span className="w-24 font-medium">{s.name}<span className="sr-only">{s.known ? " in profile" : " missing"}</span></span>
                <span className="h-2 flex-1 rounded-full bg-surface-2"><span className={"block h-full rounded-full "+(s.known ? "bg-emerald-500" : "bg-amber-500")} style={{width:100*s.count/skills[0].count+"%"}}/></span>
                <strong className="w-8 text-right tabular-nums">{s.count}</strong>
              </div>
              <span className="text-xs text-muted">{s.required} required · {s.preferred} preferred · {s.mentioned} {s.mentioned===1 ? "mention" : "mentions"}</span>
            </Link>)}
          </div>
          <p className="text-xs text-muted">English and Swedish keyword analysis. Each technology counts once per listing at its strongest priority. Alternatives count as mentions.</p>
          <h3 className="font-semibold">Skipped, dismissed or rejected</h3>
          <div className="flex flex-wrap gap-2">
            {skills.filter(s=>s.skipped).sort((a,b)=>b.skipped-a.skipped).slice(0,6).map(s=>
              <Link prefetch={false} key={s.key} href={href({skill:s.key,skipped:"1"})+"#matches"} className={"rounded-lg bg-surface-2 px-3 py-2 "+link}>{s.name} · {s.skipped}</Link>)}
            {!skills.some(s=>s.skipped) && <span className="text-muted">No recognised skills in this group.</span>}
          </div>
        </section>
        <section className={panel}>
          <h2 className="text-lg font-semibold">Who is hiring most</h2>
          <p className="text-muted">Ranked by listings · best match in each circle</p>
          <ol className="max-h-[32rem] divide-y divide-border overflow-y-auto">
            {groups.map(g=><li key={g.key}><Link prefetch={false} className="flex items-center gap-3 py-3 hover:text-primary" href={href({company:g.key})+"#matches"}>
              <span className={"grid size-11 shrink-0 place-items-center rounded-full border-[3px] font-semibold tabular-nums "+((g.best ?? 0)>=80 ? "border-emerald-500" : "border-sky-500")}>{g.best ?? "—"}</span>
              <span className="flex-1 font-semibold">{g.name}<span className="block text-xs font-normal text-muted">{g.rows.length} {g.rows.length===1 ? "job" : "jobs"} · avg {g.average ?? "—"}</span></span>→
            </Link></li>)}
          </ol>
        </section>
      </div>
      <section className={panel}><Times key={href()} published={timing(jobs,"published_at")} discovered={timing(jobs,"discovered_at")}/></section>
      <section className={panel}>
        {!!gaps.length && <div className="flex flex-wrap gap-2">{gaps.map(s=>
          <Link prefetch={false} key={s.key} href={href({skill:s.key})+"#matches"} className={"rounded-xl bg-surface-2 px-3 py-2 "+link}>{s.name} · {s.required} required · {s.preferred} preferred →</Link>)}</div>}
        <Roadmap key={href()+JSON.stringify(gaps)} local={localPlan(skills)} sweden={sweden} strong={strong} enabled={!!provider}/></section>
    </>}
  </div>;
}

export default function MarketPage({searchParams}:{searchParams:Promise<Params>}) {
  return <>
    <PageHeader title="Market intelligence" description="Explore the employers and skills in your job search."
      actions={<Link className={"text-sm "+link} href="/insights">View application journey →</Link>}/>
    <Market searchParams={searchParams}/>
  </>;
}

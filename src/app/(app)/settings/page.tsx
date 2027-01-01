import Link from "next/link";
import { connection } from "next/server";
import { refresh } from "next/cache";
import { aiSummary, clearAiCache, setAiLimit } from "@/server/ai";
import { Button, Card, PageHeader } from "@/components/ui";
import { Icon, type IconName } from "@/components/ui/icons";

const SECTIONS: { href: string; title: string; text: string; icon: IconName }[] = [
  { href: "/settings/application-profile", title: "Application Profile", text: "Pre-approved answers the agent may reuse.", icon: "briefcase" },
  { href: "/settings/automation", title: "Automation & Limits", text: "Mode, daily/weekly limits, minimum match score, schedule.", icon: "settings" },
  { href: "/settings/answers", title: "Answer Library", text: "Reusable answers and templates.", icon: "list" },
  { href: "/settings/cvs", title: "CVs", text: "CV versions the agent can choose from.", icon: "inbox" },
];

async function Usage() {
  await connection();
  const u = await aiSummary();
  async function clear() {
    "use server";
    await clearAiCache();
    refresh();
  }
  async function save(form: FormData) {
    "use server";
    await setAiLimit(Number(form.get("limit")));
    refresh();
  }
  const metrics = [
    ["Provider requests", u.attempts + " / " + u.limit],
    ["Reused answers", u.hits],
    ["Input tokens", u.input],
    ["Output tokens", u.output + " / " + u.outputLimit],
    ["Estimated cost", u.unpriced || u.attempts !== u.completed ? "Incomplete" : "$" + u.estimatedUSD.toFixed(5)],
  ];
  return <Card className="mt-6" title="AI usage" description={u.day + " · Your account · Resets at midnight UTC"}>
    <p className="text-sm">{!u.enabled ? "Paid AI is off. Local matching, CV edits and interview practice are available." :
      u.attempts >= u.limit ? "Daily limit reached. Cached answers and local tools remain available." :
      u.outputLimit - u.output - u.reserved < 3000 ? "Insufficient output allowance for a new comparison, edit or interview. Cached answers and local tools remain available." :
      u.drafts ? "AI is enabled for requests and automatic application drafts." : "AI runs only when you choose an AI action."}</p>
    {u.available ? <form action={save} className="mt-4 space-y-3 rounded-xl bg-surface-2 p-4 text-sm">
      <p>Anthropic receives excerpts of your professional information and the job posting for matching, edits and interview questions.
        {u.drafts && " Automatic drafts can also send your profile when preparing applications."}</p>
      <div className="flex flex-wrap items-end gap-3">
        <label>Daily paid requests · 0 turns AI off
          <input className="mt-1 block w-28 rounded-lg border border-border bg-surface p-2" name="limit" type="number" min={0} max={u.ceiling} defaultValue={u.limit} required />
        </label>
        <Button type="submit" variant="primary">Save AI limit</Button>
      </div>
      <p>Host maximum {u.ceiling} requests. {u.reserved} output tokens reserved for pending or unconfirmed requests.
        Limits control usage and cannot guarantee a fixed bill.</p>
    </form> : <details className="mt-3 text-sm text-muted">
      <summary className="cursor-pointer">Set up personal AI access</summary>
      <p className="mt-2">The host must configure Anthropic and allow this account. Use this account ID for AI_ACCOUNT_ID.</p>
      <code className="break-all">{u.account}</code>
    </details>}
    <dl className="my-4 grid grid-cols-2 gap-3 lg:grid-cols-5">{metrics.map(([label,value]) =>
      <div key={label} className="rounded-xl bg-surface-2 p-3"><dt className="text-xs text-muted">{label}</dt>
        <dd className="mt-1 font-semibold tabular-nums">{value}</dd></div>)}</dl>
    <p className="text-xs text-muted">Attempts include failed requests. Estimates use standard Haiku 5.5 token rates. Check your provider for final charges.</p>
    {u.cached > 0 && <form action={clear} className="mt-3"><Button type="submit">Clear cached responses ({u.cached})</Button></form>}
  </Card>;
}

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" description="Control what the agent knows and what it may do." />
      <div className="grid gap-5 md:grid-cols-2">
        {SECTIONS.map((s) => (
          <Link key={s.href} href={s.href} className="group">
            <Card className="flex h-full items-start gap-4 transition group-hover:-translate-y-0.5 group-hover:border-primary/50">
              <span className="bg-brand grid size-11 shrink-0 place-items-center rounded-xl text-white">
                <Icon name={s.icon} className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{s.title}</p>
                <p className="mt-1 text-sm text-muted">{s.text}</p>
              </div>
              <span aria-hidden className="text-muted transition group-hover:translate-x-1 group-hover:text-primary">→</span>
            </Card>
          </Link>
        ))}
      </div>
      <Usage />
    </>
  );
}

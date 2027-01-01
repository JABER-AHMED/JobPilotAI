import { Contacts } from "./contacts";
import { Inbox } from "./inbox";
import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { Button, PageHeader } from "@/components/ui";
import { boards } from "@/server/network";
import { boardId } from "@/lib/sources/boards";
import { watchAction, unwatchAction } from "./actions";

const field = "block w-full min-w-0 mt-1 rounded-xl border border-border bg-surface px-3 py-2.5";
const panel = "rounded-2xl bg-surface border border-border p-5 space-y-4 text-sm";
type Props = {searchParams: Promise<{mail?:string}>};
async function Network({searchParams}: Props) {
  await connection();
  const watched = await boards();
  return <div className="space-y-5">
    <section className={panel}>
      <h2 className="text-lg font-semibold">Company watchlist · {watched.length}</h2>
      <p>Discovery checks these boards at most once an hour for your target roles. Your existing automation settings apply to new matches.</p>
      <p className="text-muted">For jobs.lever.co/atlas or job-boards.greenhouse.io/atlas, enter <strong>atlas</strong> as the board ID.</p>
      <form action={watchAction} className="grid items-end gap-3 md:grid-cols-2 xl:grid-cols-4">
        <label>Company name<input className={field} name="company" required maxLength={100} pattern=".*\S.*" /></label>
        <label>Careers platform<select name="platform" className={field}>
          <option value="greenhouse">Greenhouse</option><option value="lever">Lever</option><option value="lever-eu">Lever EU</option>
        </select></label>
        <label>Board ID<input className={field} name="slug" required maxLength={80} pattern="[a-zA-Z0-9][a-zA-Z0-9_\-]*" /></label>
        <Button type="submit" variant="primary">Watch company</Button>
      </form>
      {watched.map(b => <div key={boardId(b)} className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
        <Link href={"/jobs?q=" + encodeURIComponent(b.company)} className="min-w-0 break-all font-semibold text-primary">{b.company}</Link>
        <span className="break-all text-muted">{b.platform} · {b.slug}</span>
        <form action={unwatchAction.bind(null,b)}><Button type="submit">Stop watching</Button></form>
      </div>)}
      <Link className="inline-block font-semibold text-primary" href="/jobs">Go to job discovery →</Link>
    </section>
    <Contacts />
    <Inbox status={(await searchParams).mail} />
  </div>;
}

export default function NetworkPage(props: Props) {
  return <>
    <PageHeader title="Network" description="Keep track of employers and recruitment conversations." />
    <Suspense fallback={<p>Loading network…</p>}><Network {...props} /></Suspense>
  </>;
}

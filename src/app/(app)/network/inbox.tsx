import { cookies } from "next/headers";
import Link from "next/link";
import { getSession } from "@/lib/auth/session";
import { mailConfig, providers, replySchema, unseal } from "@/server/mail";
import { Button } from "@/components/ui";
import { sql } from "@/server/pg";
import { clearReplies, reviewReply } from "./actions";

export async function Inbox({status}:{status?:string}) {
  const user = await getSession();
  if (!user) return null;
  const replies = replySchema.safeParse(await unseal(user.userId,"replies",(await cookies()).get("jp_replies")?.value)).data;
  const apps = replies?.length ? await sql<{id:number;company:string;title:string}[]>`
    SELECT id,company,title FROM applications WHERE user_id=current_user_id() AND status='applied'
    AND id = ANY(${replies.map(r=>r.id)}::bigint[])` : [];
  return <section id="replies" className="space-y-3 rounded-2xl border border-border bg-surface p-5 text-sm">
    <h2 className="text-lg font-semibold">Application replies</h2>
    <p>Check up to 20 recent inbox messages for company names and recruitment subjects. Only headers are requested. Matching subjects stay in an encrypted browser cookie for 10 minutes. No tokens are saved.</p>
    <div className="flex flex-wrap gap-3">{providers.map(p => {
      const name = p === "gmail" ? "Gmail" : "Outlook";
      return mailConfig(p) ? <form key={p} method="post" action={"/api/mail/" + p}>
        <Button type="submit">Check {name}</Button>
      </form> : <span className="rounded-lg bg-surface-2 px-3 py-2 text-muted" key={p}>{name} · Setup required</span>;
    })}</div>
    {status === "recorded" && <p role="status">Stage recorded. Check Applications for the timeline.</p>}
    {status === "dismissed" && <p role="status">Suggestion dismissed. Application unchanged.</p>}
    {status === "review" && !replies?.length && <p>Results cleared or expired. Start a new check.</p>}
    {status === "empty" && <p>No clear matches with confirmed applications.</p>}
    {status === "cancelled" && <p>Import cancelled or expired. Start a new check.</p>}
    {status === "failed" && <p>Unable to check your inbox. Check provider permissions and try again.</p>}
    {replies?.length ? <>
      <p>Verify the original message before recording a stage. Only the stage is added to your timeline.</p>
      {replies.map(r => {
        const app = apps.find(a => a.id === r.id);
        return app && <div key={r.id} className="space-y-2 border-t border-border pt-3 break-words">
          <Link className="font-semibold text-primary" href={"/applications#app-" + r.id}>{app.company} · {app.title} →</Link>
          <p>{r.date} · {r.provider} · {r.subject}</p>
          <form action={reviewReply.bind(null,r.id)} className="flex flex-wrap gap-2">
            <input type="hidden" name="stage" value={r.stage} />
            <Button type="submit" name="decision" value="confirm">Record stage · {r.stage}</Button>
            <Button type="submit" name="decision" value="dismiss">Dismiss</Button>
          </form>
        </div>;
      })}
      <form action={clearReplies}><Button type="submit">Clear results</Button></form>
    </> : null}
  </section>;
}

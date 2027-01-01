import { cookies } from "next/headers";
import Link from "next/link";
import { getSession } from "@/lib/auth/session";
import { mailConfig, providers, replySchema, unseal } from "@/server/mail";
import { Button } from "@/components/ui";
import { clearReplies } from "./actions";

export async function Inbox({status}:{status?:string}) {
  const user = await getSession();
  if (!user) return null;
  const replies = replySchema.safeParse(await unseal(user.userId,"replies",(await cookies()).get("jp_replies")?.value)).data;
  return <section className="space-y-3 rounded-2xl border border-border bg-surface p-5 text-sm">
    <h2 className="text-lg font-semibold">Application replies</h2>
    <p>Check up to 20 recent inbox messages for company names and recruitment subjects. Only headers are requested. Matching subjects stay in an encrypted browser cookie for 10 minutes. No tokens are saved.</p>
    <div className="flex flex-wrap gap-3">{providers.map(p => {
      const name = p === "gmail" ? "Gmail" : "Outlook";
      return mailConfig(p) ? <form key={p} method="post" action={"/api/mail/" + p}>
        <Button type="submit">Check {name}</Button>
      </form> : <span className="rounded-lg bg-surface-2 px-3 py-2 text-muted" key={p}>{name} · Setup required</span>;
    })}</div>
    {status === "empty" && <p>No clear matches with confirmed applications.</p>}
    {status === "cancelled" && <p>Import cancelled or expired. Start a new check.</p>}
    {status === "failed" && <p>Unable to check your inbox. Check provider permissions and try again.</p>}
    {replies?.length ? <>
      <p>Verify each message in your inbox. Open the application to update its stage manually.</p>
      {replies.map(r => <div key={r.id} className="border-t border-border pt-3 break-words">
        <p>{r.date} · {r.provider} · {r.subject}</p>
        <Link className="font-semibold text-primary" href={"/applications#app-" + r.id}>Review suggested stage · {r.stage} →</Link>
      </div>)}
      <form action={clearReplies}><Button type="submit">Clear results</Button></form>
    </> : null}
  </section>;
}

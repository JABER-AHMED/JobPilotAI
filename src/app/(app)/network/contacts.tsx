import Link from "next/link";
import { Badge, Button } from "@/components/ui";
import { contacts, today, type Contact } from "@/server/network";
import { deleteContactAction, followUpAction, saveContactAction } from "./actions";

const field = "block w-full min-w-0 mt-1 rounded-xl border border-border bg-surface px-3 py-2.5";
function Editor({contact:c}:{contact?:Contact}) {
  return <form action={saveContactAction.bind(null,c?.id ?? null)} className="mt-4 grid gap-3 md:grid-cols-2">
    <label>Recruiter name<input className={field} name="name" required maxLength={100} pattern=".*\S.*" defaultValue={c?.name} /></label>
    <label>Employer or agency<input className={field} name="company" required maxLength={100} pattern=".*\S.*" defaultValue={c?.company} /></label>
    <label>Email<input className={field} type="email" name="email" maxLength={254} defaultValue={c?.email} /></label>
    <label>Follow-up date<input className={field} type="date" name="due" defaultValue={c?.due} /></label>
    <label className="md:col-span-2">Conversation notes<textarea className={field} name="notes" maxLength={2000} defaultValue={c?.notes} /></label>
    <div><Button type="submit" variant="primary">{c ? "Save contact" : "Add recruiter"}</Button></div>
  </form>;
}

export async function Contacts() {
  const people = await contacts();
  const day = today();
  return <section id="recruiters" className="space-y-4 rounded-2xl border border-border bg-surface p-5 text-sm">
    <h2 className="text-lg font-semibold">Recruiters · {people.length}</h2>
    <p>Follow-ups appear on your dashboard when due, using Stockholm dates. Mark each one complete after contacting the recruiter.</p>
    <details><summary className="cursor-pointer font-semibold text-primary">New contact</summary><Editor /></details>
    {people.map(p => <article key={p.id} className="space-y-3 border-t border-border pt-4 break-words">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="min-w-0 font-semibold">{p.name} · <Link className="text-primary" href={"/jobs?q=" + encodeURIComponent(p.company)}>{p.company}</Link></h3>
        {p.due && <Badge tone={p.due <= day ? "warning" : "neutral"}>{p.due < day ? "Overdue" : p.due === day ? "Due today" : "Next follow-up"} · {p.due}</Badge>}
      </div>
      {p.email && <p>{p.email}</p>}
      {p.notes && <p className="whitespace-pre-wrap text-muted">{p.notes}</p>}
      {p.lastContact && <p>Last contacted · {p.lastContact}</p>}
      {p.due && <form action={followUpAction.bind(null,p.id)}><Button type="submit">Mark followed up</Button></form>}
      <details>
        <summary className="cursor-pointer font-medium text-primary">Edit contact</summary>
        <Editor contact={p} />
        <form action={deleteContactAction.bind(null,p.id)} className="mt-4 flex flex-wrap items-center gap-3">
          <label><input type="checkbox" required name="confirm" /> Confirm removal</label>
          <Button type="submit">Delete contact</Button>
        </form>
      </details>
    </article>)}
  </section>;
}

import { reviewApplication, requestInspection } from "@/app/assisted";
import type { Task } from "@/server/apply-queue";
import { Button } from "@/components/ui";

export function AssistedPanel({id, task, online}:{id:number;task?:Task & {expired:boolean};online:boolean}) {
  if (!task) return <form className="mt-4" action={requestInspection.bind(null,id)}>
    <Button type="submit">Request form preview</Button>
  </form>;
  const expired = task.expired;
  const ready = task.state==="ready" && !expired;
  const labels = {
    queued:"Waiting for the worker to inspect this listing",
    inspecting:"Checking the employer form",
    ready:"Review before sending",
    approved:"Approved · Waiting for the worker",
    sending:"Submission in progress · Do not apply again",
    blocked:"Needs your attention",
  };
  return <section className="mt-4 space-y-3 rounded-xl border border-primary/30 bg-surface-2 p-4 text-sm">
    <h3 className="font-semibold">{expired && task.state!=="sending" ? "Request expired" : labels[task.state]}</h3>
    {!online && <p>Start your Mac worker using the instructions above. It must stay running to process the queue.</p>}
    {task.reason && <p className="break-words text-warning">{task.reason}</p>}
    {ready && task.preview && <>
      <a className="block break-all text-primary underline" href={task.preview.destination} target="_blank" rel="noopener noreferrer">{task.preview.destination}</a>
      <dl className="divide-y divide-border">{task.preview.fields.map((field,i)=>
        <div key={i} className="grid gap-1 py-2 sm:grid-cols-[1fr_2fr]">
          <dt className="break-words font-medium">{field.label}</dt>
          <dd className="min-w-0 whitespace-pre-wrap break-words">{field.value}</dd>
        </div>)}</dl>
      <p>Only the fields above are planned. Check the employer, original posting, PDF and answers. Approval expires in five minutes if the worker has not started.</p>
    </>}
    {task.state!=="sending" && <form action={reviewApplication.bind(null,id,task.nonce)} className="flex flex-wrap items-center gap-3">
      {ready && <>
        <label className="flex w-full items-start gap-2"><input className="mt-1" type="checkbox" required name="confirm"/>
          I reviewed this application and authorise the worker to fill and submit it once.</label>
        <Button type="submit" variant="primary" name="decision" value="approve">Approve and submit</Button>
      </>}
      <Button type="submit" formNoValidate name="decision" value="cancel">{task.state==="blocked" || expired ? "Dismiss" : "Cancel request"}</Button>
    </form>}
  </section>;
}

import "server-only";
import { randomUUID, createHash } from "node:crypto";
import { applicationUrl } from "@/lib/automation/boards";
import type { Inspection, FieldAction } from "@/lib/automation/types";
import { sql } from "./pg";
import { appendAudit, getSetting, putSetting } from "./repo";
import { getSubmitRow, type SubmitRow } from "./submit-repo";

const key = "assisted_queue_v1";
const heartbeat = "assisted_worker_seen";
const minute = 60_000;
type Preview = { fingerprint: string; destination: string; fields: { label:string; value:string }[] };
export type Task = {
  id: number;
  nonce: string;
  state: "queued" | "inspecting" | "ready" | "approved" | "sending" | "blocked";
  until: number;
  preview?: Preview;
  reason?: string;
};
type Queue = Task[];

export function workerSeen() { return putSetting(heartbeat, Date.now()); }
export async function workerOnline() {
  return (await getSetting<number>(heartbeat) ?? 0) > Date.now() - 90_000;
}
export async function loadQueue() { return await getSetting<Queue>(key) ?? []; }

export async function queueView() {
  const queue = await loadQueue();
  const now = Date.now();
  return queue.map(t=>({...t, expired:t.until<=now}));
}

// Serialize short state transitions per account across Vercel functions and Macs.
// Never hold a database lock during a browser action or while waiting for review.
async function update<T>(fn: (queue: Queue) => Promise<T>) {
  return sql.begin(async tx => {
    await tx`INSERT INTO settings (user_id,key,value) VALUES(current_user_id(),${key},'[]')
      ON CONFLICT (user_id,key) DO NOTHING`;
    await tx`SELECT id FROM settings WHERE user_id=current_user_id() AND key=${key} FOR UPDATE`;
    const queue = await loadQueue();
    const result = await fn(queue);
    await putSetting(key,queue);
    return result;
  });
}

export function previewOf(app: SubmitRow, inspection: Inspection, actions: FieldAction[]): Preview {
  const destination = applicationUrl(app.url);
  if (!destination) throw new Error("Unsupported application site");
  const fields = actions.map(a => ({
    label: inspection.fields.find(f => f.id === a.fieldId)!.label,
    value: a.kind === "upload" ? "Selected CV (PDF)" : a.value,
  }));
  // The host-specific temporary PDF path differs between browser sessions.
  const fingerprint = createHash("sha256").update(JSON.stringify([
    app.id, app.company, app.title, app.cvPath, app.coverLetter, destination,
    inspection.title, inspection.fields, fields, actions.map(a=>[a.fieldId,a.kind]),
  ])).digest("hex");
  return { destination, fingerprint, fields };
}

export async function enqueue(id: number) {
  return update(async queue => {
    const app = await getSubmitRow(id);
    if (!app || app.status !== "prepared" || !applicationUrl(app.url)) return false;
    const existing = queue.find(t => t.id === id);
    if (existing && existing.state !== "blocked" && existing.until > Date.now()) return false;
    if (existing?.state === "sending") return false;
    if (existing) queue.splice(queue.indexOf(existing),1);
    if (queue.length >= 30) return false;
    queue.push({ id, nonce:randomUUID(), state:"queued", until:Date.now()+24*60*minute });
    await appendAudit({action:"Application inspection requested",applicationId:id});
    return true;
  });
}

export async function decide(id: number, nonce: string, approve: boolean) {
  return update(async queue => {
    const task = queue.find(t=>t.id===id && t.nonce===nonce);
    if (!task || task.state === "sending") return false;
    if (approve) {
      if (task.state !== "ready" || !task.preview || task.until <= Date.now()) return false;
      const app = await getSubmitRow(id);
      if (app?.status !== "prepared" || applicationUrl(app.url) !== task.preview.destination) return false;
      task.state = "approved";
      task.until = Date.now()+5*minute;
    } else queue.splice(queue.indexOf(task),1);
    await appendAudit({action:approve ? "Candidate approved reviewed application" : "Assisted application cancelled", applicationId:id});
    return true;
  });
}

export async function takeTask() {
  const pending = await loadQueue();
  if (!pending.some(t=>t.until<=Date.now() || t.state==="approved" || t.state==="queued")) return null;
  return update(async queue => {
    const now = Date.now();
    for (const task of [...queue]) {
      if (task.until > now) continue;
      if (task.state === "sending") {
        // A crash after a click must never lead to an automatic second click.
        await sql`UPDATE applications SET status='submitted_uncertain', submitted_at=now(),
          status_reason='Worker interrupted. Verify with the employer before taking further action.'
          WHERE user_id=current_user_id() AND id=${task.id} AND status='submitting'`;
      }
      queue.splice(queue.indexOf(task),1);
      await appendAudit({action:"Worker request expired",applicationId:task.id});
    }
    if (queue.some(t=>t.state==="sending" || t.state==="inspecting")) return null;
    const task = queue.find(t=>t.state==="approved") ?? queue.find(t=>t.state==="queued");
    if (!task) return null;
    task.state = task.state==="approved" ? "sending" : "inspecting";
    task.until = now+5*minute;
    return task;
  });
}

export async function finishTask(task: Task, result?: Preview | string) {
  await update(async queue=>{
    const active = queue.find(t=>t.nonce===task.nonce && t.state===task.state);
    if (!active) return; // Cancelled during inspection.
    queue.splice(queue.indexOf(active),1);
    if (typeof result === "string") {
      queue.push({id:task.id,nonce:task.nonce,state:"blocked",reason:result.slice(0,350),until:Date.now()+24*60*minute});
    } else if (result) {
      queue.push({id:task.id,nonce:task.nonce,state:"ready",preview:result,until:Date.now()+30*minute});
    }
    await appendAudit({action:!result ? "Worker finished" : typeof result==="string" ? "Assisted application stopped" :
      "Application ready for approval",applicationId:task.id});
  });
}

export async function verifiedApproval(id:number, nonce:string) {
  return (await loadQueue()).find(t=>t.id===id && t.nonce===nonce && t.state==="sending" && t.until>Date.now())?.preview;
}

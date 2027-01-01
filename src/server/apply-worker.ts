import "server-only";
import { applicationUrl } from "@/lib/automation/boards";
import type { BrowserAutomation } from "@/lib/automation/types";
import { finishTask, previewOf, takeTask, type Task } from "./apply-queue";
import { getSubmitRow } from "./submit-repo";
import { getAgentControl } from "./repo";
import { inspectPlan, submitApplication } from "./submit";

async function inspect(task:Task, browser: BrowserAutomation) {
  const app = await getSubmitRow(task.id);
  const target = app && applicationUrl(app.url);
  if (!app || app.status !== "prepared" || !target) return "Draft no longer available for assisted submission.";
  const session = await browser.open(target);
  try {
    const form = await session.inspect();
    if (form.blockers.length) return form.blockers.map(b=>b.detail).join(" · ");
    if (!form.hasSubmit || form.fields.length > 100) return "Unsupported form. Apply on the employer site.";
    // The preview never uploads the file, fills inputs or submits a form.
    const plan = await inspectPlan(app, form, app.cvPath);
    if (plan.problems.length) return plan.problems.join(" · ");
    if (!plan.actions.some(a=>a.kind==="upload") || !plan.actions.some(a=>a.kind==="fill")) {
      return "Could not identify the CV and contact fields. Review the employer form manually.";
    }
    return previewOf(app,form,plan.actions);
  } finally { await session.close(); }
}

export async function processNext(browser:BrowserAutomation) {
  const control = await getAgentControl();
  if (control.allPaused || control.status==="paused" || control.cancelRequested) return false;
  const task = await takeTask();
  if (!task) return false;
  if (task.state === "inspecting") {
    const preview = await inspect(task,browser).catch(()=>"Cannot inspect this form safely. Check the listing or apply manually.");
    await finishTask(task,preview);
  } else {
    // The same server-side submission checks used by local automation run again
    // with an expiring approval bound to the exact reviewed payload.
    const result = await submitApplication(task.id,{automation:browser,workerNonce:task.nonce});
    await finishTask(task, ["blocked","retry","claimed"].includes(result.outcome) ? result.detail : undefined);
  }
  return true;
}

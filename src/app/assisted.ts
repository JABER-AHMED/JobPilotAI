"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { applicationUrl } from "@/lib/automation/boards";
import { cvToText } from "@/lib/cv/ats";
import { tailorCv } from "@/lib/cv/tailor";
import { getAIProvider } from "@/server/ai";
import { decide, enqueue } from "@/server/apply-queue";
import { getCvDoc } from "@/server/cv-docs-repo";
import { renderCvPdf } from "@/server/cv-pdf";
import { storePdf } from "@/server/cv-storage";
import { getJobById } from "@/server/jobs-repo";
import { getApplicationByJob } from "@/server/prep-repo";
import { prepareApplication } from "@/server/prepare";

export async function startAssisted(jobId:number, form:FormData) {
  if (!Number.isSafeInteger(jobId) || process.env.CV_STORAGE!=="postgres") return;
  const job = await getJobById(jobId);
  if (!job || !applicationUrl(job.url)) return;
  const existing = await getApplicationByJob(jobId);
  let id = existing?.id;
  if (!id) {
    if (job.status !== "qualified") return;
    let tailored;
    const doc = Number(form.get("doc"));
    if (doc) {
      const master = Number.isSafeInteger(doc) && await getCvDoc(doc);
      if (!master) return;
      const {data} = tailorCv(master.data, job.title + "\n" + (job.description ?? ""));
      try {
        const pdf = await renderCvPdf({data,template:master.template});
        tailored = {filePath:await storePdf(pdf),text:cvToText(data),name:"Tailored · "+master.name};
      } catch {
        redirect("/jobs?apply=pdf");
      }
    }
    const ai = form.get("draft")==="on" ? await getAIProvider() : null;
    id = (await prepareApplication(jobId,[],ai,tailored)).applicationId;
  }
  await requestInspection(id);
}

export async function requestInspection(id:number) {
  if (!Number.isSafeInteger(id) || process.env.CV_STORAGE!=="postgres") return;
  const queued = await enqueue(id);
  revalidatePath("/applications");
  redirect("/applications" + (queued ? "" : "?apply=check") + "#app-" + id);
}

export async function reviewApplication(id:number, nonce:string, form:FormData) {
  const approve = form.get("decision")==="approve";
  if (!Number.isSafeInteger(id) || (approve ? form.get("confirm")!=="on" : form.get("decision")!=="cancel")) return;
  const changed = await decide(id,nonce,approve);
  revalidatePath("/applications");
  redirect("/applications" + (changed ? "" : "?apply=expired") + "#app-" + id);
}

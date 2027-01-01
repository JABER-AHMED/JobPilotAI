"use server";

import { requireUserId } from "@/server/pg";
import { getAIProvider } from "@/server/ai";
import { marketReport } from "@/server/intelligence";
import { careerPlan } from "@/lib/ai/career";

export async function generatePlan(sweden:boolean,strong:boolean) {
  await requireUserId();
  if (typeof sweden!=="boolean" || typeof strong!=="boolean") return null;
  try {
    const provider = await getAIProvider();
    if (!provider) return null;
    const {skills} = await marketReport(sweden,strong);
    return await careerPlan(provider,skills);
  } catch { return null; }
}

"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { getSession } from "@/lib/auth/session";
import { mailConfig, replySchema, seal, openEnvelope } from "@/server/mail";
import { recordStage } from "@/server/recruitment";
import { redirect } from "next/navigation";
import { addContact, changeContact, watch, unwatch } from "@/server/network";
import type { Board } from "@/lib/sources/boards";

export async function watchAction(form: FormData) {
  await watch(Object.fromEntries(form));
  revalidatePath("/market");
  revalidatePath("/network");
}

export async function unwatchAction(board: Board) {
  await unwatch(board);
  revalidatePath("/network");
}

export async function reviewReply(id: number, form: FormData) {
  const session = await getSession();
  if (!session || !Number.isSafeInteger(id)) return;
  const jar = await cookies();
  const raw = await openEnvelope(session.userId, "replies", jar.get("jp_replies")?.value);
  const items = replySchema.safeParse(raw?.data).data;
  const item = items?.find(r => r.id === id);
  if (!raw || !item || !items || form.get("stage") !== item.stage) redirect("/network?mail=cancelled");
  const config = mailConfig(item.provider);
  if (!config) redirect("/network?mail=failed");
  const decision = form.get("decision");
  if (decision !== "confirm" && decision !== "dismiss") return;
  if (decision === "confirm" && !await recordStage(item.id, item.stage)) redirect("/network?mail=failed");
  const remaining = items.filter(r => r.id !== id);
  if (remaining.length) {
    jar.set("jp_replies", await seal(session.userId,"replies",remaining,raw.expires), {
      httpOnly:true, secure:config.origin.startsWith("https:"), sameSite:"lax", path:"/", expires:new Date(raw.expires * 1000),
    });
  } else jar.delete("jp_replies");
  revalidatePath("/", "layout");
  redirect("/network?mail=" + (decision === "confirm" ? "recorded" : "dismissed") + "#replies");
}

export async function clearReplies() {
  (await cookies()).delete("jp_replies");
  revalidatePath("/network");
}

export async function saveContactAction(id:string|null,form:FormData) {
  const data = Object.fromEntries(form);
  if (id) await changeContact(id,"edit",data);
  else await addContact(data);
  revalidatePath("/", "layout");
}

export async function followUpAction(id:string) {
  await changeContact(id,"complete");
  revalidatePath("/", "layout");
}

export async function deleteContactAction(id:string, form:FormData) {
  if (form.get("confirm") === "on") await changeContact(id,"delete");
  revalidatePath("/", "layout");
}

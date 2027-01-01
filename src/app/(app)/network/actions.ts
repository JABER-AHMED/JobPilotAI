"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { addContact, changeContact, watch, unwatch } from "@/server/network";
import type { Board } from "@/lib/sources/boards";

export async function watchAction(form: FormData) {
  await watch(Object.fromEntries(form));
  revalidatePath("/network");
}

export async function unwatchAction(board: Board) {
  await unwatch(board);
  revalidatePath("/network");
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

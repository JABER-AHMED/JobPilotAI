import "server-only";
import { z } from "zod";
import { boardId, boardSchema } from "@/lib/sources/boards";
import { sql } from "./pg";
import { putSetting } from "./repo";

async function list<T>(prefix: string, schema: z.ZodType<T>) {
  const rows = await sql<{value: string}[]>`SELECT value FROM settings WHERE user_id = current_user_id()
    AND starts_with(key, ${prefix}) ORDER BY updated_at DESC`;
  return rows.map(r => schema.parse(JSON.parse(r.value)));
}

async function remove(key: string) {
  await sql`DELETE FROM settings WHERE user_id = current_user_id() AND key = ${key}`;
}

export const boards = () => list("watch:", boardSchema);
export async function watch(input: unknown) {
  const board = boardSchema.parse(input);
  await putSetting("watch:" + boardId(board), board);
}

export async function unwatch(input: unknown) {
  await remove("watch:" + boardId(boardSchema.parse(input)));
}

const date = z.union([z.literal(""),z.iso.date()]);
const fields = z.object({
  name:z.string().trim().min(1).max(100),
  company:z.string().trim().min(1).max(100),
  email:z.string().trim().max(254).pipe(z.union([z.literal(""),z.email()])),
  notes:z.string().trim().max(2000),
  due:date,
});
const contact = fields.extend({id:z.uuid(),lastContact:date});
export type Contact = z.infer<typeof contact>;

export function today(now = new Date()) {
  return new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Stockholm",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);
}

export async function contacts() {
  const values = await list("recruiter:",contact);
  return values.sort((a,b) => (a.due || "9999-12-31").localeCompare(b.due || "9999-12-31") || a.name.localeCompare(b.name));
}

export async function addContact(input:unknown) {
  const id = crypto.randomUUID();
  await putSetting("recruiter:" + id,{id,...fields.parse(input),lastContact:""});
  return id;
}

export async function changeContact(id:string, action:"edit"|"complete"|"delete", input?:unknown) {
  const key = "recruiter:" + z.uuid().parse(id);
  return sql.begin(async tx => {
    const [row] = await tx`SELECT value FROM settings WHERE user_id = current_user_id() AND key = ${key} FOR UPDATE`;
    if (!row) return false;
    const existing = contact.parse(JSON.parse(row.value));
    if (action === "delete") await remove(key);
    else if (action === "complete") await putSetting(key,{...existing,due:"",lastContact:today()});
    else if (action === "edit") await putSetting(key,{...existing,...fields.parse(input)});
    return true;
  });
}

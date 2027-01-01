import "server-only";
import { sql } from "./pg";
import { parseCvData, type CvData } from "@/lib/cv/schema";
import { TEMPLATE_IDS, type TemplateId } from "@/lib/cv/templates";

const db = sql;

export type CvDoc = { id: number; name: string; template: TemplateId; data: CvData; createdAt: string; updatedAt: string };
type Row = { id: number; name: string; template: string; data: string; created_at: string; updated_at: string };

const toDoc = (r: Row): CvDoc => ({
  id: r.id,
  name: r.name,
  template: (TEMPLATE_IDS as readonly string[]).includes(r.template) ? (r.template as TemplateId) : "modern",
  data: parseCvData(r.data),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export async function listCvDocs(): Promise<CvDoc[]> {
  const rows = await db<Row[]>`SELECT * FROM cv_documents WHERE user_id = current_user_id() ORDER BY updated_at DESC`;
  return rows.map(toDoc);
}

export async function getCvDoc(id: number): Promise<CvDoc | null> {
  const rows = await db<Row[]>`SELECT * FROM cv_documents WHERE user_id = current_user_id() AND id = ${id}`;
  return rows[0] ? toDoc(rows[0]) : null;
}

export async function createCvDoc(name: string, template: TemplateId, data: CvData): Promise<number> {
  const now = new Date().toISOString();
  const rows = await db`INSERT INTO cv_documents (user_id, name, template, data, created_at, updated_at) VALUES (current_user_id(), ${name}, ${template}, ${JSON.stringify(data)}, ${now}, ${now}) RETURNING id`;
  return rows[0].id;
}

export async function updateCvDoc(id: number, v: { name: string; template: TemplateId; data: CvData }): Promise<boolean> {
  const rows = await db`UPDATE cv_documents SET name = ${v.name}, template = ${v.template}, data = ${JSON.stringify(v.data)}, updated_at = ${new Date().toISOString()} WHERE user_id = current_user_id() AND id = ${id}`;
  return rows.count > 0;
}

export async function deleteCvDoc(id: number): Promise<void> {
  await db`DELETE FROM cv_documents WHERE user_id = current_user_id() AND id = ${id}`;
}

/** Next free version number for a published CV name (the `cvs` table is unique on name+version). */
export async function nextCvVersion(name: string): Promise<number> {
  const rows = await db`SELECT MAX(version)::int AS v FROM cvs WHERE user_id = current_user_id() AND name = ${name}`;
  return (rows[0]?.v ?? 0) + 1;
}
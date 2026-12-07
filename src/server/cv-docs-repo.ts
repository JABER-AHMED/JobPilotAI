import "server-only";
import { db } from "./db";
import { parseCvData, type CvData } from "@/lib/cv/schema";
import { TEMPLATE_IDS, type TemplateId } from "@/lib/cv/templates";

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

export const listCvDocs = (): CvDoc[] => (db().prepare("SELECT * FROM cv_documents ORDER BY updated_at DESC").all() as Row[]).map(toDoc);

export function getCvDoc(id: number): CvDoc | null {
  const r = db().prepare("SELECT * FROM cv_documents WHERE id = ?").get(id) as Row | undefined;
  return r ? toDoc(r) : null;
}

export function createCvDoc(name: string, template: TemplateId, data: CvData): number {
  const now = new Date().toISOString();
  const r = db().prepare("INSERT INTO cv_documents (name, template, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(name, template, JSON.stringify(data), now, now);
  return Number(r.lastInsertRowid);
}

export function updateCvDoc(id: number, v: { name: string; template: TemplateId; data: CvData }): boolean {
  const r = db().prepare("UPDATE cv_documents SET name = ?, template = ?, data = ?, updated_at = ? WHERE id = ?").run(v.name, v.template, JSON.stringify(v.data), new Date().toISOString(), id);
  return Number(r.changes) > 0;
}

export const deleteCvDoc = (id: number) => void db().prepare("DELETE FROM cv_documents WHERE id = ?").run(id);

/** Next free version number for a published CV name (the `cvs` table is unique on name+version). */
export function nextCvVersion(name: string): number {
  const r = db().prepare("SELECT MAX(version) AS v FROM cvs WHERE name = ?").get(name) as { v: number | null };
  return (r.v ?? 0) + 1;
}

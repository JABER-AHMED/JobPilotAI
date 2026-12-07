import { matchSkills } from "@/lib/engine/scoring";

export type Cv = { id: number; name: string; version: number; filePath: string; text: string; isDefault: boolean };

/** Deterministic: the CV covering most of the job's matching skills wins; ties go to default, then newest version. */
export function selectCv(cvs: Cv[], jobText: string, profileSkills: string[]): { cv: Cv; reason: string } | null {
  if (cvs.length === 0) return null;
  const jobSkills = matchSkills(jobText, profileSkills);
  const ranked = cvs
    .map((cv) => ({ cv, hits: matchSkills(cv.text, jobSkills).length }))
    .sort((a, b) => b.hits - a.hits || Number(b.cv.isDefault) - Number(a.cv.isDefault) || b.cv.version - a.cv.version || a.cv.id - b.cv.id);
  const best = ranked[0];
  return { cv: best.cv, reason: `${best.hits}/${jobSkills.length} job skills present in "${best.cv.name}" v${best.cv.version}` };
}

import "server-only";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { requireUserId, sql } from "./pg";
import { saveCv } from "./prep-repo";

const directory = (userId: string) => {
  const root = process.env.VERCEL === "1" ? "/tmp/jobpilot-cvs" :
    process.env.CV_DIR ?? path.join(/* turbopackIgnore: true */ process.cwd(), "data", "cvs");
  return path.join(/* turbopackIgnore: true */ root, userId);
};
const databaseStorage = () => process.env.CV_STORAGE === "postgres";

export async function storePdf(pdf: Buffer) {
  const user = await requireUserId();
  const filename = randomUUID() + ".pdf";
  if (databaseStorage()) {
    const file = `/app/data/cvs/${user}/${filename}`;
    await sql`INSERT INTO cv_files (user_id,file_path,pdf) VALUES (current_user_id(),${file},${pdf})`;
    return file;
  }
  await mkdir(directory(user), { recursive: true, mode: 0o700 });
  const file = path.join(/* turbopackIgnore: true */ directory(user), filename);
  await writeFile(/* turbopackIgnore: true */ file, pdf, { mode: 0o600, flag: "wx" });
  return file;
}

export async function saveCvPdf(pdf: Buffer, metadata: Omit<Parameters<typeof saveCv>[0],"filePath">) {
  return sql.begin(async () => {
    const filePath = await storePdf(pdf);
    await saveCv({ ...metadata, filePath });
    return filePath;
  });
}

// On a fresh host, materialise only this account's attachment. Never read arbitrary paths from Neon.
export async function resolveCvPdf(file: string | null): Promise<string | null> {
  if (!file) return null;
  if (!databaseStorage()) return existsSync(/* turbopackIgnore: true */ file) ? file : null;
  const user = await requireUserId();
  const filename = path.posix.basename(file);
  if (!/^[0-9a-f-]{36}\.pdf$/.test(filename) || file !== `/app/data/cvs/${user}/${filename}`) return null;
  const [row] = await sql<{pdf:Buffer}[]>`SELECT pdf FROM cv_files
    WHERE user_id = current_user_id() AND file_path = ${file}`;
  if (!row) return null;
  const dir = directory(user);
  await mkdir(dir, {recursive:true, mode:0o700});
  const temp = path.join(dir, randomUUID() + ".tmp");
  const dest = path.join(/* turbopackIgnore: true */ dir, filename);
  await writeFile(temp, row.pdf, {mode:0o600,flag:"wx"});
  await rename(temp, /* turbopackIgnore: true */ dest);
  return dest;
}

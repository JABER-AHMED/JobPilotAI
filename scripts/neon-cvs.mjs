import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parseEnv } from "node:util";
import postgres from "postgres";

const transfer = resolve("data/neon-cv-transfer");
const links = `SELECT user_id, id::text AS id, 'cv' AS kind, file_path AS path, 0 AS pos FROM cvs
  UNION ALL
  SELECT user_id,id::text,'application',doc->>'path',ordinality::int
  FROM applications CROSS JOIN LATERAL jsonb_array_elements(documents_json::jsonb) WITH ORDINALITY AS d(doc,ordinality)
  WHERE doc->>'type'='cv' AND doc->>'path' IS NOT NULL
  ORDER BY 1,2,3,5`;

function check(ok, message) {
  if (!ok) throw new Error(message);
}
function sourceLinks() {
  const cmd = 'exec psql -X -At -v ON_ERROR_STOP=1 -U "${POSTGRES_USER:-postgres}" -d jobpilot -c "$1"';
  const rows = JSON.parse(execFileSync("docker",["exec","postgres","sh","-c",cmd,"psql",
    "SELECT json_agg(q) FROM (" + links + ") q"],{encoding:"utf8"}));
  check(rows?.length, "No local references");
  return rows;
}

function readPdf(file) {
  check(file.startsWith(homedir() + "/") && realpathSync(file) === file && /\.pdf$/i.test(file), "Unexpected source path");
  const info = statSync(file);
  check(info.isFile() && info.size <= 5242880, "Invalid PDF size or type");
  const pdf = readFileSync(file);
  check(pdf.subarray(0,5).toString() === "%PDF-", "PDF header missing");
  return pdf;
}

function collect(rows, stage) {
  const manifest = join(transfer,"mapping.json");
  const files = [];
  if (stage) {
    mkdirSync(transfer,{mode:0o700});
    mkdirSync(join(transfer,"cvs"),{mode:0o700});
    for (const {user_id, path} of rows) {
      if (files.some(f => f.user_id===user_id && f.path===path)) continue;
      check(/^[0-9a-f-]{36}$/.test(user_id),"Invalid account");
      const name = randomUUID() + ".pdf";
      const dir = join(transfer,"cvs",user_id);
      mkdirSync(dir,{mode:0o700,recursive:true});
      const pdf = readPdf(path);
      writeFileSync(join(dir,name),pdf,{mode:0o600,flag:"wx"});
      files.push({user_id,path,name});
    }
    writeFileSync(manifest,JSON.stringify(files),{mode:0o600,flag:"wx"});
  } else files.push(...JSON.parse(readFileSync(manifest,"utf8")));
  return files.map(f => {
    check(rows.some(r => r.user_id===f.user_id && r.path===f.path) && /^[0-9a-f-]{36}\.pdf$/.test(f.name), "Mapping changed");
    const pdf = readPdf(join(transfer,"cvs",f.user_id,f.name));
    check(pdf.equals(readPdf(f.path)), "Source file changed");
    return {...f,pdf,dest:`/app/data/cvs/${f.user_id}/${f.name}`};
  });
}

function sameLinks(actual, expected) {
  return actual.length === expected.length && actual.every((r,i) =>
    ["user_id","id","kind","path","pos"].every(k => r[k] === expected[i][k]));
}

export async function migratePdfs(db, original, files, mode) {
  const mapped = original.map(r => {
    const file = files.find(f => f.user_id===r.user_id && f.path===r.path);
    check(file,"Unmapped source path");
    return {...r,path:file.dest};
  });
  const writing = mode === "--apply";
  return db.begin(writing ? "read write" : "read only", async tx => {
    if (writing) {
      await tx`SET LOCAL lock_timeout='5s'`;
      await tx`LOCK TABLE cvs, applications IN SHARE ROW EXCLUSIVE MODE`;
    }
    const before = await tx.unsafe(links);
    const migrated = sameLinks(before,mapped);
    check(migrated || sameLinks(before,original),"Target references differ from the local source");
    if (mode === "--stage") return "Source and target match";
    if (!migrated && writing) {
      const active = await tx`SELECT id FROM applications WHERE status='submitting' LIMIT 1`;
      check(!active.length,"Submission in progress");
      const schema = readFileSync(new URL("../src/server/migrations/002-cv-files.sql",import.meta.url),"utf8");
      await tx.unsafe(schema).simple();
      for (const f of files) {
        await tx`INSERT INTO cv_files(user_id,file_path,pdf) VALUES (${f.user_id},${f.dest},${f.pdf})`;
        await tx`UPDATE cvs SET file_path=${f.dest} WHERE user_id=${f.user_id} AND file_path=${f.path}`;
        // Update just the CV path. Preserve the snapshot, additional attachments and their order.
        await tx`UPDATE applications a SET documents_json=(
            SELECT jsonb_agg(CASE WHEN d->>'type'='cv' AND d->>'path'=${f.path}
              THEN jsonb_set(d,'{path}',to_jsonb(${f.dest}::text)) ELSE d END ORDER BY pos)::text
            FROM jsonb_array_elements(a.documents_json::jsonb) WITH ORDINALITY x(d,pos))
          WHERE a.user_id=${f.user_id} AND EXISTS (
            SELECT FROM jsonb_array_elements(a.documents_json::jsonb) d
            WHERE d->>'type'='cv' AND d->>'path'=${f.path})`;
      }
    }
    check(sameLinks(await tx.unsafe(links),mapped),"Incomplete path migration");
    for (const f of files) {
      const [row] = await tx`SELECT pdf FROM cv_files WHERE user_id=${f.user_id} AND file_path=${f.dest}`;
      check(row?.pdf.equals(f.pdf),"PDF content mismatch");
    }
    return migrated ? "Verified stored files" : "Migrated and verified files";
  });
}

async function main(mode) {
  check(["--stage","--apply","--verify"].includes(mode),"Choose --stage, --apply or --verify");
  const target = new URL(parseEnv(readFileSync(".env","utf8")).DATABASE_URL);
  check(/^ep-[a-z0-9.-]+\.neon\.tech$/.test(target.hostname) && !target.hostname.split(".")[0].endsWith("-pooler"), "Use a direct Neon endpoint");
  const original = sourceLinks();
  const files = collect(original,mode==="--stage");
  console.log("PDFs",files.length,"Bytes",files.reduce((n,f)=>n+f.pdf.length,0),"References",original.length);
  const db = postgres(target.href,{ssl:true,channel_binding:"require",max:1,connect_timeout:15,onnotice:()=>{}});
  try { console.log(await migratePdfs(db,original,files,mode)); }
  finally { await db.end(); }
}

if (import.meta.main) main(process.argv[2]).catch(error => {
  console.error("CV migration stopped.",error.code ?? error.message);
  process.exitCode = 1;
});

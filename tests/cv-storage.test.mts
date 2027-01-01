import type { TransactionSql } from "postgres";
import { test,newAccount } from "./account.mts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, unlinkSync } from "node:fs";
import { pool, requireUserId, sql, withUser } from "../src/server/pg.ts";
import { resolveCvPdf, saveCvPdf } from "../src/server/cv-storage.ts";
import { migratePdfs } from "../scripts/neon-cvs.mjs";

process.env.CV_STORAGE = "postgres";
const pdf = Buffer.from("%PDF-1.7\nprivate example");
test("a different account cannot read a PDF and a fresh host can recover it from PostgreSQL", async () => {
  const file = await saveCvPdf(pdf,{name:"Private",version:1,isDefault:true,text:"fixture"});
  assert.ok(file.startsWith("/app/data/cvs/" + await requireUserId() + "/"));
  const local = await resolveCvPdf(file);
  assert.ok(local);
  assert.ok(readFileSync(local).equals(pdf));
  unlinkSync(local);
  assert.ok(readFileSync((await resolveCvPdf(file))!).equals(pdf));
  const other = await newAccount();
  await withUser(other,async () => {
    assert.equal(await resolveCvPdf(file),null);
    assert.equal(await resolveCvPdf(local),null);
    await sql.begin(async tx => {
      await tx`SET LOCAL ROLE jobpilot_rls_test`;
      const rows = await tx`SELECT pdf FROM cv_files WHERE file_path=${file}`;
      assert.equal(rows.length,0);
    });
  });
  await assert.rejects(saveCvPdf(Buffer.from("invalid"),{name:"Broken",version:1,isDefault:false,text:""}));
});

test("migration preserves snapshots, rolls back a failed batch and supports verification and reruns", async () => {
  const user_id = await newAccount();
  // Run the importer against an isolated schema so concurrent tests cannot alter its reference list.
  const schema = "test_" + randomUUID().replaceAll("-","");
  const db = pool();
  await db.begin(async tx => {
    await tx`CREATE SCHEMA ${tx(schema)}`;
    await tx`SET LOCAL search_path TO ${tx(schema)}, public`;
    await tx`CREATE TABLE cvs (id int,user_id uuid,file_path text)`;
    await tx`CREATE TABLE applications (id int,user_id uuid,documents_json text,status text)`;
    await tx`CREATE TABLE cv_files (LIKE public.cv_files INCLUDING ALL)`;
    const original = [
      {user_id,id:"1",kind:"application",path:"old.pdf",pos:2},
      {user_id,id:"1",kind:"cv",path:"old.pdf",pos:0},
      {user_id,id:"2",kind:"cv",path:"two.pdf",pos:0},
    ];
    const files = ["old.pdf","two.pdf"].map(path=>({path,user_id,pdf,dest:`/app/data/cvs/${user_id}/${randomUUID()}.pdf`}));
    const docs = [{type:"other",path:"keep"},{type:"cv",path:"old.pdf",text:"evidence"}];
    await tx`INSERT INTO cvs VALUES (1,${user_id},'old.pdf'),(2,${user_id},'two.pdf')`;
    await tx`INSERT INTO applications VALUES(1,${user_id},${JSON.stringify(docs)},'applied')`;
    const scoped = {begin: (_mode:string,fn:(inner:TransactionSql)=>Promise<unknown>) => tx.savepoint(fn)};
    await assert.rejects(migratePdfs(scoped,original,[files[0],{...files[1],pdf:Buffer.from("bad")}],"--apply"));
    assert.equal((await tx`SELECT * FROM cv_files`).length,0);
    assert.equal((await tx`SELECT file_path FROM cvs WHERE id=1`)[0].file_path,"old.pdf");
    await migratePdfs(scoped,original,files,"--apply");
    await migratePdfs(scoped,original,files,"--apply");
    await migratePdfs(scoped,original,files,"--verify");
    assert.equal((await tx`SELECT * FROM cv_files`).length,2);
    const [app] = await tx`SELECT documents_json FROM applications`;
    assert.deepEqual(JSON.parse(app.documents_json),[docs[0],{...docs[1],path:files[0].dest}]);
    await tx`DROP SCHEMA ${tx(schema)} CASCADE`;
  });
});

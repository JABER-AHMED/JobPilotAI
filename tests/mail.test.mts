import { test } from "node:test";
import assert from "node:assert/strict";
import { findReplies, mailConfig, providers, recentHeaders, seal, startImport, unseal } from "../src/server/mail.ts";

test("encrypted mailbox data is bound to the user and flow", async () => {
  process.env.AUTH_SECRET = "test-only";
  const cookie = await seal("user","gmail",{state:"123"});
  assert.deepEqual(await unseal("user","gmail",cookie),{state:"123"});
  assert.equal(await unseal("other","gmail",cookie),null);
  assert.equal(await unseal("user","outlook",cookie),null);
  assert.equal(await unseal("user","gmail",cookie+"x"),null);
});

test("permissions and metadata-only requests for Gmail and Outlook", async () => {
  Object.assign(process.env,{APP_URL:"https://example.org", GOOGLE_CLIENT_ID:"id",GOOGLE_CLIENT_SECRET:"secret",MICROSOFT_CLIENT_ID:"id",MICROSOFT_CLIENT_SECRET:"secret"});
  for (const provider of providers) {
    const config = mailConfig(provider)!;
    const {url,data} = startImport(config);
    assert.match(url,/code_challenge_method=S256/);
    assert.match(url,/gmail.metadata|Mail.ReadBasic/);
    assert.ok(!url.includes("secret") && !url.includes(data.verifier));
    const subject = "Technical interview";
    const headers = await recentHeaders(config,"code",data.verifier,async (input,init) => {
      const url = new URL(String(input));
      if (init?.method === "POST") {
        assert.equal((init.body as URLSearchParams).get("code_verifier"),data.verifier);
        return Response.json({access_token:"test"});
      }
      assert.equal(new Headers(init?.headers).get("Authorization"),"Bearer test");
      if (provider === "outlook") {
        assert.equal(url.searchParams.get("$select"),"subject,from,receivedDateTime");
        return Response.json({value:[{subject,receivedDateTime:new Date().toISOString()}]});
      }
      if (url.pathname.endsWith("/messages")) return Response.json({messages:[{id:"abc"}]});
      assert.equal(url.searchParams.get("format"),"metadata");
      return Response.json({payload:{headers:[{name:"Subject",value:subject}]},internalDate:Date.now()});
    });
    assert.equal(headers[0].subject,subject);
  }
});

test("replies exclude unrelated, older and ambiguous applications", () => {
  const app = {id:1,title:"Engineer",company:"Atlas AB",submitted_at:"2026-01-05"};
  const apps = [app,{...app,id:2,title:"Manager"}];
  const msg = {subject:"Technical interview",from:"hr@atlas.com",date:"2026-01-06"};
  assert.deepEqual(findReplies([msg],apps,"gmail"),[]);
  assert.deepEqual(findReplies([{...msg,date:"2026-01-01"},{...msg,from:"greatatlas.org"}],[app],"gmail"),[]);
  const replies = findReplies([{...msg,subject:msg.subject+" Engineer"}],apps,"outlook");
  assert.equal(replies[0].id,1);
  assert.equal(replies[0].stage,"Technical interview");
});

test("final interviews and Swedish offers are reviewable suggestions", () => {
  const app = {id:3,title:"Developer",company:"Atlas AB",submitted_at:"2026-01-05"};
  const from = "hr@atlas.com", date = "2026-01-06";
  for (const [subject,expected] of [["Final interview","Final interview"],["Slutintervju","Final interview"],["Anställningserbjudande","Offer"]]) {
    assert.equal(findReplies([{from,date,subject}],[app],"gmail")[0]?.stage, expected);
  }
});

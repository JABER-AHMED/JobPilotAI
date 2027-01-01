import { test, newAccount } from "./account.mts";
import assert from "node:assert/strict";
import { aiSummary, clearAiCache, getAIProvider, metered, setAiLimit } from "../src/server/ai.ts";
import { getSetting, putSetting } from "../src/server/repo.ts";
import { requireUserId, withUser } from "../src/server/pg.ts";
import type { AIProvider, AIRequest } from "../src/lib/ai/provider.ts";

const model = "claude-haiku-5-5";
const req:AIRequest = {task:"match",promptName:"match",promptVersion:"v1",system:"system",user:"secret profile",maxTokens:100};
const fake:AIProvider = { name:"fake", async generate(r) {
  return {text:'{"valid":true}',provider:"fake",model,promptName:r.promptName,promptVersion:r.promptVersion,
    usage:{input_tokens:100,output_tokens:20}};
}};

test("a key alone never enables paid requests", async () => {
  process.env.ANTHROPIC_API_KEY = "test-only";
  process.env.ANTHROPIC_MODEL = model;
  assert.equal(await getAIProvider(),null);
});

test("account cache reuses validated results and respects prompt and user boundaries", async () => {
  const ai = metered(fake,model,2);
  await ai.generate(req,JSON.parse);
  await ai.generate(req,JSON.parse);
  await ai.generate({...req,promptVersion:"v2"},JSON.parse);
  await assert.rejects(ai.generate({...req,user:"new profile"},JSON.parse), /limit/);
  const u = await aiSummary();
  assert.deepEqual([u.attempts,u.hits,u.cached,u.input,u.output],[2,1,2,200,40]);
  assert.equal(u.estimatedUSD,0.00004);
  const state = await getSetting<object>("ai_usage_v1");
  assert.ok(!JSON.stringify(state).includes(req.user));
  await withUser(await newAccount(),async()=>{
    await ai.generate(req,JSON.parse);
    assert.equal((await aiSummary()).hits,0);
  });
  await clearAiCache();
  assert.equal((await aiSummary()).cached,0);
  await assert.rejects(ai.generate(req,JSON.parse),/limit/);
  await putSetting("ai_usage_v1",{...state,day:"2000-01-01"});
  await ai.generate(req,JSON.parse);
  assert.equal((await aiSummary()).attempts,1);
});

test("concurrent attempts cannot exceed the limit and invalid output is never cached", async () => {
  await withUser(await newAccount(),async()=>{
    let calls = 0;
    const ai = metered({...fake,async generate(r) { calls++; return fake.generate(r); }},model,3);
    const all = await Promise.allSettled(Array.from({length:10},()=>ai.generate(req,()=>{throw new Error("invalid");})));
    assert.equal(all.filter(a=>a.status==="fulfilled").length,3);
    assert.equal(calls,3);
    assert.equal((await aiSummary()).cached,0);
  });
});

test("failed requests consume one slot but do not cache partial output", async () => {
  await withUser(await newAccount(),async()=>{
    const ai = metered({name:"fake",async generate(){throw new Error("unavailable");}},model,1);
    await assert.rejects(ai.generate(req),/unavailable/);
    await assert.rejects(ai.generate(req),/limit/);
    assert.equal((await aiSummary()).completed,0);
    assert.equal((await aiSummary()).reserved,req.maxTokens);
  });
});

test("host access and account consent both gate paid features without a provider call", async () => {
  const account = await newAccount();
  const original = { ...process.env };
  try {
    Object.assign(process.env, { AI_ENABLED:"true", AI_ACCOUNT_ID:account, ANTHROPIC_API_KEY:"fake",
      ANTHROPIC_MODEL:model, AI_DAILY_LIMIT:"4" });
    assert.notEqual(await requireUserId(), account);
    assert.equal(await setAiLimit(1),false);
    assert.equal(await getAIProvider(),null);
    await withUser(account,async()=>{
      assert.equal(await getAIProvider(),null);
      assert.equal(await setAiLimit(5),false);
      assert.equal(await setAiLimit(2),true);
      assert.equal((await aiSummary()).limit,2);
      assert.equal((await getAIProvider())?.name,"anthropic");
      await setAiLimit(0);
      assert.equal(await getAIProvider(),null);
    });
  } finally { process.env = original; }
});

test("output budget releases unused capacity", async () => {
  await withUser(await newAccount(), async()=>{
    const ai = metered(fake,model,10,120);
    await ai.generate(req);
    await ai.generate(req);
    await assert.rejects(ai.generate(req),/output limit/);
    const u = await aiSummary();
    assert.deepEqual([u.output,u.reserved,u.attempts],[40,0,2]);
  });
});

test("a concurrent request cannot borrow a pending response's token allowance", async () => {
  await withUser(await newAccount(), async()=>{
    const started = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    const ai = metered({...fake,async generate(r) {
      started.resolve();
      await gate.promise;
      return fake.generate(r);
    }},model,10,120);
    const first = ai.generate(req);
    await started.promise;
    try {
      await assert.rejects(ai.generate(req),/output limit/);
    } finally { gate.resolve(); await first; }
    assert.equal((await aiSummary()).reserved,0);
  });
});

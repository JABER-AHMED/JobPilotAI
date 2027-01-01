import "server-only";
import { createHash } from "node:crypto";
import { AnthropicProvider, type AIProvider, type AIResult } from "@/lib/ai/provider";
import { registrationMode } from "./registration";
import { requireUserId, sql } from "./pg";
import { getSetting, putSetting } from "./repo";

const key = "ai_usage_v1";
const today = () => new Date().toISOString().slice(0,10);
type Entry = { digest: string; result: AIResult };
const empty = (day: string) => ({
  day, reserved:0, attempts:0, hits:0, input:0, output:0, estimatedUSD:0, unpriced:0, completed:0, cache:[] as Entry[],
});
type Usage = ReturnType<typeof empty>;

export function dailyLimit() {
  const limit = Number(process.env.AI_DAILY_LIMIT ?? "5");
  return Number.isInteger(limit) && limit >= 1 && limit <= 100 ? limit : 0;
}

const preference = "ai_request_limit";
function outputLimit() {
  const size = Number(process.env.AI_DAILY_OUTPUT_TOKENS ?? "15000");
  return Number.isSafeInteger(size) && size > 0 ? size : 0;
}

async function access() {
  const account = await requireUserId();
  const allowed = process.env.AI_ACCOUNT_ID?.trim();
  const available = process.env.AI_ENABLED === "true" && !!process.env.ANTHROPIC_API_KEY?.trim() &&
    !!process.env.ANTHROPIC_MODEL?.trim() && !!dailyLimit() && !!outputLimit() &&
    (allowed ? allowed === account : process.env.VERCEL !== "1" && registrationMode() !== "open");
  const cap = available ? await getSetting<number>(preference) : null;
  const limit = typeof cap === "number" && Number.isInteger(cap) && cap > 0 ? Math.min(cap, dailyLimit()) : 0;
  return { available, account, limit };
}

export async function setAiLimit(limit: number) {
  if (!Number.isInteger(limit) || limit < 0 || limit > dailyLimit()) return false;
  if (limit && !(await access()).available) return false;
  await putSetting(preference, limit);
  return true;
}

async function current() {
  const usage = await getSetting<Usage>(key);
  return usage?.day === today() ? { ...empty(today()), ...usage } : empty(today());
}

// Lock only the current account's counter. Never hold a transaction over the provider call.
async function update<T>(change: (state: Usage) => T) {
  return sql.begin(async tx => {
    await tx`INSERT INTO settings (user_id,key,value) VALUES(current_user_id(),${key},${JSON.stringify(empty(today()))})
      ON CONFLICT (user_id,key) DO NOTHING`;
    await tx`SELECT id FROM settings WHERE user_id=current_user_id() AND key=${key} FOR UPDATE`;
    const state = await current();
    const result = change(state);
    await putSetting(key,state);
    return result;
  });
}

export async function aiSummary() {
  const [{ day, attempts, hits, input, output, reserved, estimatedUSD, unpriced, completed, cache }, config] =
    await Promise.all([current(), access()]);
  return { day, attempts, hits, input, output, estimatedUSD, unpriced, completed, cached:cache.length,
    ...config, ceiling:dailyLimit(), outputLimit:outputLimit(), reserved, enabled:config.limit > 0, drafts:process.env.AI_AUTO_DRAFTS === "true" };
}

export async function clearAiCache() {
  await update(state => { state.cache = []; });
}

export function metered(provider:AIProvider, model:string, limit:number, tokens = outputLimit()): AIProvider {
  return {
    name:provider.name,
    async generate(req,validate) {
      const digest = createHash("sha256").update(JSON.stringify([provider.name,model,req])).digest("hex");
      const reservation = await update(state => {
        const cached = validate && state.cache.find(e=>e.digest === digest);
        if (cached) {
          state.hits++;
          return { result:cached.result, day:state.day };
        }
        if (state.attempts >= limit) throw new Error("Daily AI request limit reached");
        // Reserve the entire response allowance before the network call. Keep
        // it charged for failures or missing usage because billing is unknown.
        if (state.output + state.reserved + req.maxTokens > tokens) throw new Error("Daily AI output limit reached");
        state.reserved += req.maxTokens;
        state.attempts++;
        return { result:null, day:state.day };
      });
      if (reservation.result) return reservation.result;
      const result = await provider.generate(req);
      let cacheable = false;
      if (validate && result.text.length <= 16000) {
        try { validate(result.text); cacheable = true; } catch { /* Count malformed responses without reusing them. */ }
      }
      await update(state => {
        if (state.day !== reservation.day) return;
        state.completed++;
        if (result.usage) {
          const {input_tokens:input,output_tokens:output} = result.usage;
          state.reserved -= req.maxTokens;
          state.input += input;
          state.output += output;
          if (model === "claude-haiku-5-5") {
            state.estimatedUSD += (input * 0.1 + output * 0.5) * (input > 100000 ? 5 : 1) / 1e6;
          } else state.unpriced++;
        } else state.unpriced++;
        if (cacheable) state.cache = [{digest,result},...state.cache.filter(e=>e.digest !== digest)].slice(0,8);
      });
      return result;
    },
  };
}

export async function getAIProvider(): Promise<AIProvider | null> {
  if (process.env.AI_ENABLED !== "true") return null;
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  const model = process.env.ANTHROPIC_MODEL?.trim();
  const { limit } = await access();
  if (!apiKey || !model || !limit) return null;
  return metered(new AnthropicProvider(apiKey, model),model,limit);
}

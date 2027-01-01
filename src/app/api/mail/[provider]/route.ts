import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { findReplies, mailConfig, providers, recentHeaders, seal, startImport, unseal, type Application } from "@/server/mail";
import { sql } from "@/server/pg";

type Context = { params: Promise<{provider:string}> };
const options = (origin:string) => ({httpOnly:true,secure:origin.startsWith("https:"),sameSite:"lax" as const,path:"/",maxAge:600});
const flow = "jp_import";

export async function POST(request: NextRequest, ctx: Context) {
  const user = await getSession();
  const {provider} = await ctx.params;
  const config = mailConfig(provider);
  if (!user || !config || request.headers.get("origin") !== config.origin) return new Response(null,{status:403});
  const auth = startImport(config);
  const response = NextResponse.redirect(auth.url,303);
  response.cookies.set(flow,await seal(user.userId,provider,auth.data),options(config.origin));
  response.cookies.delete("jp_replies");
  return response;
}

export async function GET(request: NextRequest, ctx: Context) {
  const user = await getSession();
  const {provider} = await ctx.params;
  const config = mailConfig(provider);
  if (!user || !config) return new Response(null,{status:403});
  function back(status:string) {
    const r = NextResponse.redirect(config!.origin + "/network?mail=" + status,303);
    r.headers.set("Cache-Control","no-store");
    r.headers.set("Referrer-Policy","no-referrer");
    r.cookies.delete(flow);
    return r;
  }
  const data = z.object({state:z.string(),verifier:z.string()}).safeParse(
    await unseal(user.userId,provider,request.cookies.get(flow)?.value)).data;
  const code = request.nextUrl.searchParams.get("code");
  if (!data || !code || data.state !== request.nextUrl.searchParams.get("state")) return back("cancelled");
  try {
    const apps = await sql<Application[]>`SELECT id, company, title, submitted_at FROM applications
      WHERE user_id = current_user_id() AND status='applied' AND submitted_at IS NOT NULL`;
    const headers = await recentHeaders(config,code,data.verifier);
    const replies = findReplies(headers,apps,z.enum(providers).parse(provider));
    if (!replies.length) return back("empty");
    const response = back("review");
    response.cookies.set("jp_replies",await seal(user.userId,"replies",replies),options(config.origin));
    return response;
  } catch { return back("failed"); }
}

import { authorizedCron, dailyDiscovery } from "@/server/daily-discovery";

const reply = (status: number, result: string) =>
  Response.json({ result }, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(request: Request) {
  if (!authorizedCron(request.headers.get("authorization"))) return reply(401, "unauthorized");
  if (process.env.ENABLE_DAILY_DISCOVERY !== "true") return reply(200, "disabled");
  const email = process.env.CRON_ACCOUNT_EMAIL;
  if (!email?.trim()) return reply(503, "unavailable");
  const result = await dailyDiscovery(email).catch(() => "failed");
  return reply(result === "failed" || result === "unavailable" ? 503 : 200, result);
}

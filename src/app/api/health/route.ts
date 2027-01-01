import { connection } from "next/server";
import { ready } from "@/server/access";

export async function GET() {
  await connection();
  const ok = await ready().catch(() => false);
  return Response.json({status:ok ? "ok" : "error"}, {
    status:ok ? 200 : 503, headers:{"Cache-Control":"no-store"},
  });
}

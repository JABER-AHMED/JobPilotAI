import { connection } from "next/server";
import { db } from "@/server/db";

/** Liveness/readiness probe: unauthenticated, reveals nothing except ok/error. */
export async function GET() {
  await connection();
  try {
    db().prepare("SELECT 1").get();
    return Response.json({ status: "ok" });
  } catch {
    return Response.json({ status: "error" }, { status: 503 });
  }
}

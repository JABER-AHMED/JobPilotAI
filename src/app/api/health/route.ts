export async function GET() {
  let ok = false;
  try {
    const { ready } = await import("@/server/access");
    ok = await ready();
  } catch (error) {
    // Keep connection strings, SQL, and credentials out of responses and logs.
    console.error("JobPilot readiness check failed", error instanceof Error ? error.name : "UnknownError");
  }
  return Response.json({status:ok ? "ok" : "error"}, {
    status:ok ? 200 : 503, headers:{"Cache-Control":"no-store"},
  });
}

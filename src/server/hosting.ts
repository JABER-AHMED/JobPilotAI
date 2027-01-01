import "server-only";

export function validHostingConfig(env: NodeJS.ProcessEnv = process.env) {
  if (env.VERCEL !== "1") return true;
  if (env.CV_STORAGE !== "postgres" || env.DATABASE_SSL !== "true" ||
      env.INSECURE_COOKIES === "1" || !["open", "invite", "closed"].includes(env.REGISTRATION_MODE ?? "invite") ||
      env.ENABLE_BROWSER_SUBMISSION === "true" || (env.AUTH_SECRET?.trim().length ?? 0) < 32) return false;
  if (env.ENABLE_DAILY_DISCOVERY === "true" &&
      (!env.CRON_ACCOUNT_EMAIL?.trim() || (env.CRON_SECRET?.trim().length ?? 0) < 16)) return false;
  try {
    const url = new URL(env.DATABASE_URL ?? "");
    return ["postgres:", "postgresql:"].includes(url.protocol) &&
      url.username === "jobpilot_runtime" && !!url.password && url.hostname.endsWith(".neon.tech") &&
      url.searchParams.get("sslmode") === "verify-full";
  } catch {
    return false;
  }
}

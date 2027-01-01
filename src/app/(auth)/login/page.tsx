import { Suspense } from "react";
import { Icon } from "@/components/ui/icons";

async function Notice({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  if (!error) return null;
  const messages: Record<string, string> = {
    missing_credentials: "Email and password are required.",
    invalid: "Incorrect email or password.",
    locked: "Too many attempts. Try again in 15 minutes.",
    exists: "An account with this email already exists.",
  };
  return (
    <p role="alert" className="mb-5 rounded-xl bg-danger/10 px-4 py-2.5 text-sm text-danger">
      {messages[error] || "An error occurred."}
    </p>
  );
}

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <div className="mx-auto mt-16 max-w-md sm:mt-28">
      <div className="mb-8 text-center">
        <span className="bg-brand mx-auto grid size-14 place-items-center rounded-2xl text-white shadow-lg">
          <Icon name="plane" className="size-7" />
        </span>
        <h1 className="mt-5 text-2xl font-bold tracking-tight">
          JobPilot <span className="text-gradient">AI</span>
        </h1>
        <p className="mt-1.5 text-sm text-muted">Sign in to your job agent.</p>
        <a href="/demo" className="mt-3 inline-block text-sm font-semibold text-primary hover:underline">Try the interactive demo →</a>
      </div>
      <div className="card-shadow rounded-3xl border border-border bg-surface p-6 sm:p-8">
        <Suspense fallback={null}>
          <Notice searchParams={searchParams} />
        </Suspense>
        <form method="post" action="/api/login" className="space-y-5">
          <div>
            <label className="mb-1.5 block text-sm font-medium" htmlFor="email">
              Email
            </label>
            <input
              id="email"
              name="email"
              type="email"
              required
              autoFocus
              autoComplete="email"
              className="w-full rounded-xl border border-border bg-background px-4 py-2.5 outline-none transition focus:border-primary focus:ring-4 focus:ring-primary/15"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-medium" htmlFor="password">
              Password
            </label>
            <input
              id="password"
              name="password"
              type="password"
              required
              autoComplete="current-password"
              className="w-full rounded-xl border border-border bg-background px-4 py-2.5 outline-none transition focus:border-primary focus:ring-4 focus:ring-primary/15"
            />
          </div>
          <button type="submit" className="bg-brand w-full rounded-xl px-4 py-2.5 font-semibold text-white shadow-sm transition hover:brightness-110">
            Sign in
          </button>
        </form>
        <p className="mt-6 text-center text-sm text-muted">
          Don&apos;t have an account?{" "}
          <a href="/register" className="text-primary hover:underline font-medium">
            Create one
          </a>
        </p>
      </div>
    </div>
  );
}
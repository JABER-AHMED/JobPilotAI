import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import postgres, { type Row, type Sql, type TransactionSql } from "postgres";
import { getSession } from "@/lib/auth/session";
import { validHostingConfig } from "./hosting";

const globalDb = globalThis as typeof globalThis & { jobpilotPool?: Sql };
const context = new AsyncLocalStorage<{ userId: string; transaction?: TransactionSql }>();

/** Unscoped access is reserved for authentication, readiness and enumerating scheduler accounts. */
export function pool(): Sql {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL not set");
  if (!validHostingConfig()) throw new Error("Invalid Vercel environment. Check docs/VERCEL.md.");
  const serverless = process.env.VERCEL === "1";
  return globalDb.jobpilotPool ??= postgres(process.env.DATABASE_URL, {
    ssl: process.env.DATABASE_SSL === "true",
    max: serverless ? 3 : 10, idle_timeout: serverless ? 10 : 30,
    prepare: !serverless, connect_timeout: 10, onnotice: () => {},
    types: {
      id: { to: 20, from: [20], serialize: String, parse: (value: string) => {
        const id = Number(value);
        if (!Number.isSafeInteger(id)) throw new Error("ID outside safe integer range");
        return id;
      } },
      timestamp: { to: 1184, from: [1184], serialize: String, parse: (value: string) => new Date(value).toISOString() },
    },
  });
}

export async function requireUserId() {
  const id = context.getStore()?.userId ?? (await getSession())?.userId;
  if (!id) throw new Error("Sign in required");
  return id;
}

/** Only trusted background tasks may supply an account ID. */
export function withUser<T>(userId: string, fn: () => T): T {
  return context.run({ userId }, fn);
}

async function begin<T>(fn: (tx: TransactionSql) => Promise<T>) {
  const active = context.getStore()?.transaction;
  if (active) return fn(active);
  const userId = await requireUserId();
  return pool().begin(async (tx) => {
    await tx`SELECT set_config('app.current_user_id', ${userId}, true)`;
    return context.run({ userId, transaction: tx }, () => fn(tx));
  });
}

// Each query runs with transaction-local RLS context. Nested repository calls share the transaction.
export const sql = Object.assign(
  <T extends object[] = Row[]>(...args: Parameters<Sql>) => begin(async (tx) => tx<T>(...args)),
  { begin },
);

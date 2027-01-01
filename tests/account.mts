import { after, test as nodeTest, type TestOptions } from "node:test";
import { randomUUID } from "node:crypto";
import { pool, withUser } from "../src/server/pg.ts";

if (!process.env.JOBPILOT_TEST_DIR) throw new Error("Run npm test to provision an isolated test cluster.");
export async function newAccount() {
  const [user] = await pool()`INSERT INTO users (email, password_hash) VALUES (${randomUUID() + "@example.org"}, 'fixture') RETURNING id`;
  return user.id as string;
}
const userId = await newAccount();
export function asAccount<T>(fn: () => T) {
  return withUser(userId, fn);
}
type Body = () => Promise<void> | void;
export function test(name: string, opts: TestOptions | Body, body?: Body) {
  return typeof opts === "function"
    ? nodeTest(name, () => asAccount(opts))
    : nodeTest(name, opts, () => asAccount(body!));
}
after(async () => { await pool().end(); });

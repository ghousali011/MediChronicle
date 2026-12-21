import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { createHmac, randomBytes } from "node:crypto";
import { defaults } from "./fields";
const globalDB = globalThis as typeof globalThis & { db?: PrismaClient };
export const db = (globalDB.db ??= new PrismaClient({
  adapter: new PrismaPg(
    { connectionString: process.env.DATABASE_URL, max: 4 },
    { schema: process.env.DB_SCHEMA || "public" },
  ),
  log: [],
}));
export class Problem extends Error {
  constructor(
    message = "Access denied",
    public status = 403,
  ) {
    super(message);
  }
}
export function check(
  ok: unknown,
  message?: string,
  status?: number,
): asserts ok {
  if (!ok) throw new Problem(message, status);
}
export function secret(name: string) {
  const value = process.env[name];
  check(value && /^[a-f0-9]{64}$/i.test(value), "Server secret missing", 503);
  return Buffer.from(value, "hex");
}
export const token = () => randomBytes(32).toString("base64url");
export const digest = (s: string) =>
  createHmac("sha256", secret("SESSION_SECRET")).update(s).digest("hex");
export async function settings() {
  return ((await db.settings.findUnique({ where: { id: 1 } }))?.data ??
    defaults) as typeof defaults;
}
export async function throttle(key: string, max: number) {
  const minute = Math.floor(Date.now() / 60000),
    id = digest(key + ":" + minute);
  const r = await db.limit.upsert({
    where: { id },
    create: { id, count: 1, expires: new Date(Date.now() + 120000) },
    update: { count: { increment: 1 } },
  });
  if (Math.random() < 0.05)
    await db.limit.deleteMany({ where: { expires: { lt: new Date() } } });
  check(r.count <= max, "Please try again in a minute", 429);
}

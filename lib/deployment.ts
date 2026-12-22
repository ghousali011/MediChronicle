import { verifyMigrations } from "./migrations.mjs";
import nodemailer from "nodemailer";
import { db, secret, settings, throttle } from "./db";
import { decrypt } from "./ai";
import { groqModel } from "./fields";
import { mailConfig } from "./mail";
import { checkStorage } from "./storage";

export async function deployment(actor: string) {
  await throttle("deployment:" + actor, 3);
  await db.audit.create({ data: { actor, action: "deployment check" } });
  async function probe(name: string, help: string, fn: () => Promise<boolean>) {
    let ok = false;
    try {
      ok = await fn();
    } catch {
      /* Remote errors can contain addresses and secrets. */
    }
    return { name, ok, help: ok ? "" : help };
  }
  const checks = await Promise.all([
    probe(
      "Migration history",
      "Run npm run verify:migrations against this database and review migration status.",
      async () => !!(await verifyMigrations()),
    ),
    probe(
      "Database tables",
      "Check database access and apply migration 005_security.",
      async () => {
        await db.$transaction([
          db.security.findFirst({ select: { owner: true } }),
          db.operations.findFirst({ select: { id: true } }),
          db.usage.findFirst({ select: { provider: true } }),
        ]);
        return true;
      },
    ),
    probe(
      "SMTP connection",
      "Check SMTP credentials, TLS mode and port.",
      async () => {
        const mail = mailConfig();
        if (!mail) return false;
        const transport = nodemailer.createTransport(mail.options);
        try {
          await transport.verify();
          return true;
        } finally {
          transport.close();
        }
      },
    ),
    probe(
      "Document write, read and deletion",
      "Check private R2 bucket permissions and credentials.",
      async () => {
        await checkStorage();
        return true;
      },
    ),
    probe(
      "Server secrets",
      "Use distinct 32-byte keys. Preserve the existing encryption key.",
      async () => !secret("KEY_SECRET").equals(secret("SESSION_SECRET")),
    ),
    probe(
      "AI key decryption",
      "Check KEY_SECRET and enabled keys.",
      async () => {
        const keys = await db.apiKey.findMany({
          where: { enabled: true },
          select: { encrypted: true },
        });
        return keys.length > 0 && keys.every((k) => !!decrypt(k.encrypted));
      },
    ),
    probe(
      "AI task routing",
      "Assign available Gemini keys for both document types and Gemini or Groq for chat and summaries.",
      async () => {
        const config = await settings();
        const keys = await db.apiKey.findMany({
          where: {
            enabled: true,
            OR: [{ cooldown: null }, { cooldown: { lte: new Date() } }],
          },
          select: { models: true },
        });
        const models = new Set(keys.flatMap((k) => k.models));
        const ready = (task: string) =>
          config.models.includes(config.mapping[task]) &&
          models.has(config.mapping[task]);
        return (
          ready("Lab") &&
          ready("Prescription") &&
          (ready("Question") || models.has(groqModel))
        );
      },
    ),
    probe(
      "Scheduled tasks",
      "Set CRON_SECRET and check the last successful run in Vercel.",
      async () => {
        const state = await db.operations.findUnique({ where: { id: 1 } });
        return (
          (process.env.CRON_SECRET?.length ?? 0) >= 16 &&
          !!state?.checked &&
          Date.now() - state.checked.getTime() < 26 * 3600000 &&
          state.failed === 0
        );
      },
    ),
  ]);
  return {
    checks,
    at: new Date(),
    revision: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 8),
  };
}

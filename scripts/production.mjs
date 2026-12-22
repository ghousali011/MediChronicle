import "dotenv/config";
import { z } from "zod";

// Test and preview builds must never connect to production by default.
if (
  process.env.VERCEL_ENV === "production" ||
  process.argv.includes("--check")
) {
  const env = process.env;
  const invalid = new Set();
  function requireValue(key, valid = env[key]?.trim()) {
    if (!valid) invalid.add(key);
  }
  const origin =
    env.APP_URL?.trim()
      .replace(/^(["'])(.*)\1$/, "$2")
      .trim() ||
    (env.VERCEL_PROJECT_PRODUCTION_URL
      ? "https://" + env.VERCEL_PROJECT_PRODUCTION_URL
      : "");
  const url = URL.parse(origin);
  requireValue(
    "APP_URL",
    url &&
      /^https:\/\/[^/?#\\\s@]+\/*$/i.test(origin) &&
      !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname),
  );
  const pg = URL.parse(env.DATABASE_URL || "");
  requireValue(
    "DATABASE_URL",
    pg &&
      ["postgres:", "postgresql:"].includes(pg.protocol) &&
      !["localhost", "127.0.0.1", "[::1]"].includes(pg.hostname) &&
      pg.searchParams.get("sslmode") !== "disable",
  );
  for (const key of ["KEY_SECRET", "SESSION_SECRET"])
    requireValue(key, /^[a-f0-9]{64}$/i.test(env[key] || ""));
  requireValue(
    "distinct KEY_SECRET and SESSION_SECRET",
    env.KEY_SECRET?.toLowerCase() !== env.SESSION_SECRET?.toLowerCase(),
  );
  requireValue("STORAGE_PROVIDER", (env.STORAGE_PROVIDER || "r2") === "r2");
  for (const key of [
    "R2_ACCOUNT_ID",
    "R2_BUCKET",
    "R2_ACCESS_KEY_ID",
    "R2_SECRET_ACCESS_KEY",
    "SMTP_HOST",
    "SMTP_USER",
    "SMTP_PASS",
  ])
    requireValue(key);
  requireValue("EMAIL_FROM", z.email().safeParse(env.EMAIL_FROM).success);
  const port = Number(env.SMTP_PORT ?? 587);
  const tls = env.SMTP_SECURE ?? "false";
  requireValue(
    "SMTP_PORT",
    Number.isInteger(port) && port > 0 && port <= 65535,
  );
  requireValue(
    "SMTP_SECURE",
    ["true", "false"].includes(tls) &&
      !(port === 465 && tls !== "true") &&
      !(port === 587 && tls === "true"),
  );
  if (invalid.size) {
    console.error(
      "Check production configuration before deployment — " +
        [...invalid].join(", "),
    );
    if (process.argv.includes("--check")) process.exitCode = 1;
  } else {
    if ((env.CRON_SECRET?.length ?? 0) < 16)
      console.warn("Scheduled reminder delivery and cleanup need CRON_SECRET.");
    if (
      process.argv.includes("--check") &&
      !process.argv.includes("--config-only")
    )
      await import("./verify-migrations.mjs");
  }
}

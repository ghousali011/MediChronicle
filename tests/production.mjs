import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
const env = {
  ...process.env,
  VERCEL_ENV: "production",
  APP_URL: "https://example.com",
  DATABASE_URL:
    "postgresql://synthetic:pass@db.example.com/app?sslmode=require",
  SESSION_SECRET: "a".repeat(64),
  KEY_SECRET: "b".repeat(64),
  SMTP_HOST: "smtp.example.com",
  SMTP_USER: "test",
  SMTP_PASS: "hidden-example-password",
  SMTP_PORT: "587",
  SMTP_SECURE: "false",
  EMAIL_FROM: "mail@example.com",
  STORAGE_PROVIDER: "r2",
  R2_BUCKET: "test",
  R2_ACCOUNT_ID: "test",
  R2_ACCESS_KEY_ID: "test",
  R2_SECRET_ACCESS_KEY: "test",
};
function check(extra) {
  return spawnSync(
    process.execPath,
    ["scripts/production.mjs", "--check", "--config-only"],
    { env: { ...env, ...extra }, encoding: "utf8" },
  );
}
test("production build rejects unsafe configuration without disclosing values", () => {
  assert.equal(check({}).status, 0);
  const result = check({
    STORAGE_PROVIDER: "local",
    APP_URL: "http://localhost",
    KEY_SECRET: env.SESSION_SECRET,
    SMTP_PORT: "465",
    R2_BUCKET: "",
  });
  assert.equal(result.status, 1);
  for (const name of [
    "STORAGE_PROVIDER",
    "APP_URL",
    "KEY_SECRET",
    "SMTP_SECURE",
    "R2_BUCKET",
  ])
    assert.ok(result.stderr.includes(name));
  for (const value of [env.SMTP_PASS, env.SESSION_SECRET, env.DATABASE_URL])
    assert.ok(!result.stderr.includes(value));
});

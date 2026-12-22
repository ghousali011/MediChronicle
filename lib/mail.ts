import { appOrigin } from "./origin";
import nodemailer from "nodemailer";
import { z } from "zod";
import { check } from "./db";

const config = z.object({
  SMTP_HOST: z.string().trim().min(1),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_SECURE: z.enum(["true", "false"]).default("false"),
  SMTP_USER: z.string().default(""),
  SMTP_PASS: z.string().default(""),
  EMAIL_FROM: z.email(),
});

export function mailConfig() {
  const env = process.env;
  if (!env.SMTP_HOST && !env.SMTP_USER && !env.SMTP_PASS && !env.EMAIL_FROM)
    return null;
  const result = config.safeParse(env);
  check(result.success, "Check SMTP settings and sender address", 503);
  const {
    SMTP_HOST: host,
    SMTP_PORT: port,
    SMTP_SECURE,
    SMTP_USER: user,
    SMTP_PASS: pass,
    EMAIL_FROM: from,
  } = result.data;
  const secure = SMTP_SECURE === "true";
  const local = ["localhost", "127.0.0.1", "::1"].includes(host);
  check(
    (user && pass) || (local && !user && !pass),
    "Check SMTP credentials",
    503,
  );
  check(
    !((port === 465 && !secure) || (port === 587 && secure)),
    "Check SMTP port and TLS mode",
    503,
  );
  return {
    from,
    options: {
      host,
      port,
      secure,
      requireTLS: !secure && (!local || !!user),
      auth: user ? { user, pass } : undefined,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
      disableFileAccess: true,
      disableUrlAccess: true,
    },
  };
}

export async function sendLink(
  to: string,
  purpose: "verify" | "reset",
  value: string,
) {
  const mail = mailConfig();
  check(mail, "Email delivery has not been configured", 503);
  const action =
    purpose === "verify" ? "Complete your registration" : "Reset your password";
  const link = appOrigin() + "/#" + purpose + "=" + value;
  await nodemailer.createTransport(mail.options).sendMail({
    from: { name: "MediChronicle", address: mail.from },
    to,
    subject: action + " for MediChronicle",
    text: [
      action + " using this link within 30 minutes:",
      link,
      "",
      "If you did not request this, ignore this email.",
    ].join("\n"),
  });
}

export async function sendReminder(to: string) {
  const mail = mailConfig();
  check(mail, "Email delivery has not been configured", 503);
  await nodemailer.createTransport(mail.options).sendMail({
    from: { name: "MediChronicle", address: mail.from },
    to,
    subject: "Your MediChronicle reminder",
    text:
      "You have a reminder. Sign in to review it in your dashboard.\n" +
      appOrigin() +
      "\nManage your reminders in Care plan.",
  });
}

export async function sendAdminCode(to: string, code: string) {
  const mail = mailConfig();
  check(mail, "Administrator sign-in requires SMTP delivery.", 503);
  await nodemailer.createTransport(mail.options).sendMail({
    from: { name: "MediChronicle", address: mail.from },
    to,
    subject: "MediChronicle administrator sign-in",
    text:
      "Your sign-in code is " +
      code +
      ". It expires in 5 minutes. Never share this code. If you did not sign in, change your password immediately.",
  });
}

import { secondFactor } from "./security";
import { appOrigin } from "./origin";
import { randomInt } from "node:crypto";
import { mailConfig, sendLink, sendAdminCode } from "./mail";
import { hash, verify } from "@node-rs/argon2";
import { cookies } from "next/headers";
import { z } from "zod";
import { check, db, token, digest, Problem, throttle } from "./db";
import type { Account } from "@prisma/client";
const password = z.string().min(6).max(128);
const encode = (value: unknown) =>
  hash(password.parse(value), { memoryCost: 19456, timeCost: 2 });
async function issue(account: Account, purpose: "reset" | "login") {
  const value = token(),
    expires = new Date(Date.now() + (purpose === "login" ? 43200000 : 1800000));
  await db.session.create({
    data: {
      owner: account.id,
      purpose: account.admin && purpose === "login" ? "adminLogin" : purpose,
      hash: digest(value),
      expires,
    },
  });
  if (purpose === "login") {
    (await cookies()).set("mc", value, {
      httpOnly: true,
      sameSite: "lax",
      secure: appOrigin().startsWith("https:"),
      path: "/",
      expires,
    });
    return;
  }
  try {
    await sendLink(account.email, purpose, value);
  } catch {
    await db.session.deleteMany({ where: { hash: digest(value) } });
    throw new Problem(
      "Could not send email. Check SMTP delivery and request a new link.",
      503,
    );
  }
}
export async function current() {
  const raw = (await cookies()).get("mc")?.value;
  if (!raw) return null;
  const session = await db.session.findUnique({
    where: {
      hash: digest(raw),
      purpose: { in: ["login", "adminLogin"] },
      expires: { gt: new Date() },
    },
    include: { account: true },
  });
  return session?.account.verified &&
    !session.account.suspended &&
    session.account.admin === (session.purpose === "adminLogin")
    ? session.account
    : null;
}

const expired =
  "Invalid or expired link. Request a new email and use the latest link.";
async function beginRegistration(email: string) {
  const value = token();
  const pending = {
    hash: digest(value),
    expires: new Date(Date.now() + 1800000),
  };
  await db.pendingRegistration.deleteMany({
    where: { expires: { lte: new Date() } },
  });
  await db.pendingRegistration.upsert({
    where: { email },
    create: { email, ...pending },
    update: pending,
  });
  try {
    await sendLink(email, "verify", value);
  } catch {
    await db.pendingRegistration.deleteMany({ where: { hash: pending.hash } });
    throw new Problem(
      "Could not send verification email. Please try registering again.",
      503,
    );
  }
}

async function finishRegistration(b: Record<string, unknown>) {
  const hash = digest(z.string().length(43).parse(b.token));
  const pending = await db.pendingRegistration.findUnique({
    where: { hash, expires: { gt: new Date() } },
  });
  check(pending, expired);
  const name = z.string().trim().min(1).max(80).parse(b.name);
  const encoded = await encode(b.password);
  await db.$transaction(async (tx) => {
    const used = await tx.pendingRegistration.deleteMany({
      where: { hash, expires: { gt: new Date() } },
    });
    check(used.count === 1, expired);
    const account = await tx.account.create({
      data: {
        email: pending.email,
        name,
        password: encoded,
        verified: true,
        profiles: { create: { data: { Name: name, Relationship: "Self" } } },
      },
    });
    await tx.audit.create({ data: { actor: account.id, action: "register" } });
  });
  return {
    message:
      "Email verified. Your account is ready. Sign in with your new password.",
    email: pending.email,
  };
}

export async function auth(action: string, b: Record<string, unknown>) {
  if (action === "logout") {
    const jar = await cookies();
    await db.session.deleteMany({
      where: { hash: digest(jar.get("mc")?.value ?? "") },
    });
    jar.delete("mc");
    return { ok: true };
  }
  if (action === "adminCode") {
    const challenge = z.string().length(43).parse(b.token);
    await throttle("adminCode:" + challenge, 5);
    const code = z
      .string()
      .regex(/^\d{8}$/)
      .parse(b.code);
    const hash = digest("admin:" + challenge + ":" + code);
    const session = await db.session.findFirst({
      where: { hash, purpose: "adminCode", expires: { gt: new Date() } },
      include: { account: true },
    });
    check(
      session?.account.admin &&
        session.account.verified &&
        !session.account.suspended,
      "Incorrect or expired code. Sign in again for a new code.",
      403,
    );
    await secondFactor(session.owner, b.authenticator);
    const used = await db.session.deleteMany({
      where: { hash, purpose: "adminCode", expires: { gt: new Date() } },
    });
    check(used.count === 1, "Code already used. Sign in again.", 403);
    return login(session.account);
  }
  if (action === "verify") return finishRegistration(b);
  if (action === "reset") {
    const hash = digest(z.string().length(43).parse(b.token));
    const where = { hash, purpose: "reset", expires: { gt: new Date() } };
    const s = await db.session.findFirst({ where });
    check(s, expired);
    const encoded = await encode(b.password);
    await db.$transaction(async (tx) => {
      const used = await tx.session.deleteMany({
        where: { ...where, expires: { gt: new Date() } },
      });
      check(used.count === 1, expired);
      await tx.account.update({
        where: { id: s.owner },
        data: { password: encoded, verified: true },
      });
      await tx.session.deleteMany({ where: { owner: s.owner } });
    });
    return { message: "Email verified and password updated. Please sign in." };
  }
  const email = z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email().max(254))
    .parse(b.email);
  await throttle("email" + email, 10);
  const a = await db.account.findUnique({ where: { email } });
  if (action === "forgot" || action === "register") {
    check(
      mailConfig(),
      "Email delivery has not been configured. Contact the administrator.",
      503,
    );
    if (action === "register") {
      check(
        !a,
        "This email already has an account. Sign in or use password recovery to verify it.",
        409,
      );
      await beginRegistration(email);
      return {
        message:
          "Check your inbox to finish registration within 30 minutes. Only the latest link works.",
      };
    }
    if (a && !a.suspended) await issue(a, "reset");
    return {
      message: "If registered, check your email for a password reset link.",
    };
  }
  const supplied = password.parse(b.password);
  check(
    a && (await verify(a.password, supplied)),
    "Incorrect email or password. If you just registered, finish the email link first.",
    401,
  );
  check(!a.suspended, "Account suspended. Contact the administrator.", 403);
  check(
    a.verified,
    "Email verification required. Choose password recovery to verify your existing account.",
    403,
  );
  if (a.admin) {
    await throttle("adminMail:" + a.id, 3);
    const challenge = token();
    const code = String(randomInt(10000000, 100000000));
    const hash = digest("admin:" + challenge + ":" + code);
    await db.session.deleteMany({
      where: { owner: a.id, purpose: "adminCode" },
    });
    await db.session.create({
      data: {
        owner: a.id,
        purpose: "adminCode",
        hash,
        expires: new Date(Date.now() + 300000),
      },
    });
    try {
      await sendAdminCode(a.email, code);
    } catch {
      await db.session.deleteMany({ where: { hash } });
      throw new Problem(
        "Administrator code delivery failed. Check SMTP settings and sign in again.",
        503,
      );
    }
    return {
      challenge,
      authenticator: !!(
        await db.security.findUnique({ where: { owner: a.id } })
      )?.totp,
    };
  }
  return login(a);
}
async function login(a: Account) {
  await db.account.update({ where: { id: a.id }, data: { login: new Date() } });
  await issue(a, "login");
  await db.audit.create({
    data: { actor: a.id, action: a.admin ? "admin login MFA" : "login" },
  });
  return { admin: a.admin };
}

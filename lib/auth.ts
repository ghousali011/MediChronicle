import { hash, verify } from "@node-rs/argon2";
import { cookies } from "next/headers";
import { z } from "zod";
import { check, db, token, digest, Problem, throttle } from "./db";
import type { Account } from "@prisma/client";
const password = z.string().min(12).max(128);
const encode = (value: unknown) =>
  hash(password.parse(value), { memoryCost: 19456, timeCost: 2 });
async function issue(account: Account, purpose: string) {
  const value = token(),
    expires = new Date(Date.now() + (purpose === "login" ? 43200000 : 1800000));
  await db.session.create({
    data: { owner: account.id, purpose, hash: digest(value), expires },
  });
  if (purpose === "login") {
    (await cookies()).set("mc", value, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.APP_URL!.startsWith("https:"),
      path: "/",
      expires,
    });
    return;
  }
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + process.env.RESEND_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM,
      to: account.email,
      subject: "MediChronicle • " + purpose,
      text:
        "Open within 30 minutes: " +
        process.env.APP_URL +
        "/#" +
        purpose +
        "=" +
        value,
    }),
  });
  check(r.ok, "Could not send email. Request a fresh link.", 503);
}
export async function current() {
  const raw = (await cookies()).get("mc")?.value;
  if (!raw) return null;
  const session = await db.session.findUnique({
    where: { hash: digest(raw), purpose: "login", expires: { gt: new Date() } },
    include: { account: true },
  });
  return session && !session.account.suspended ? session.account : null;
}
export async function auth(action: string, b: Record<string, unknown>) {
  const mail = !!(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
  if (action === "logout") {
    const jar = await cookies();
    await db.session.deleteMany({
      where: { hash: digest(jar.get("mc")?.value ?? "") },
    });
    jar.delete("mc");
    return { ok: true };
  }
  if (action === "reset" || action === "verify") {
    const where = {
      hash: digest(z.string().length(43).parse(b.token)),
      purpose: action,
      expires: { gt: new Date() },
    };
    const s = await db.session.findFirst({ where });
    check(s, "Invalid or expired link");
    await db.$transaction([
      db.session.delete({ where }),
      db.account.update({
        where: { id: s.owner },
        data:
          action === "verify"
            ? { verified: true }
            : { password: await encode(b.password), verified: true },
      }),
      db.session.deleteMany({ where: { owner: s.owner } }),
    ]);
    return { message: "Complete. Please sign in." };
  }
  const email = z.email().max(254).parse(b.email).toLowerCase();
  await throttle("email" + email, 10);
  let a = await db.account.findUnique({ where: { email } });
  if (action === "forgot") {
    check(mail, "Email delivery has not been configured", 503);
    if (a && !a.suspended) await issue(a, "reset");
    return { message: "If registered, check your email." };
  }
  if (action === "register") {
    check(!a, "Try signing in or requesting an email link", 409);
    const name = z.string().trim().min(1).max(80).parse(b.name);
    a = await db.account.create({
      data: {
        email,
        name,
        password: await encode(b.password),
        verified: false,
        profiles: { create: { data: { Name: name, Relationship: "Self" } } },
      },
    });
    if (mail) {
      await issue(a, "verify");
      return { message: "Check your email to verify your account." };
    }
  } else
    check(
      a &&
        !a.suspended &&
        (await verify(a.password, password.parse(b.password))),
      "Invalid credentials or inactive account",
      401,
    );
  check(!mail || a.verified, "Verify your email first");
  await db.account.update({ where: { id: a.id }, data: { login: new Date() } });
  await issue(a, "login");
  await db.audit.create({ data: { actor: a.id, action } });
  return { admin: a.admin };
}

import { cookies } from "next/headers";
import { Secret, TOTP } from "otpauth";
import { verify } from "@node-rs/argon2";
import { z } from "zod";
import { check, db, digest, throttle } from "./db";
import { encrypt, decrypt } from "./ai";
import type { Account } from "@prisma/client";

type Body = Record<string, unknown>;
const permissions = z.object({
  chat: z.boolean(),
  document: z.boolean(),
  sharedAI: z.boolean(),
});
function step(secret: string, code: unknown) {
  const time = Date.now();
  const delta = new TOTP({ secret }).validate({
    token: z
      .string()
      .regex(/^\d{6}$/)
      .parse(code),
    timestamp: time,
    window: 1,
  });
  check(delta !== null, "Incorrect authenticator code");
  return Math.floor(time / 30000) + delta;
}
export async function secondFactor(owner: string, code: unknown) {
  const row = await db.security.findUnique({ where: { owner } });
  if (!row?.totp) return;
  await throttle("factor:" + owner, 6);
  const lastStep = step(decrypt(row.totp), code);
  const used = await db.security.updateMany({
    where: { owner, totp: row.totp, lastStep: { lt: lastStep } },
    data: { lastStep },
  });
  check(used.count === 1, "Wait for the next authenticator code");
}
export async function security(action: string, b: Body, user: Account) {
  const owner = user.id;
  const hash = digest((await cookies()).get("mc")!.value);
  const where = {
    owner,
    purpose: { in: ["login", "adminLogin"] },
    expires: { gt: new Date() },
  };
  const row = await db.security.findUnique({ where: { owner } });
  const audit = (action: string) =>
    db.audit.create({ data: { actor: owner, action } });
  if (action === "security") {
    const sessions = await db.session.findMany({
      where,
      orderBy: { expires: "desc" },
    });
    return {
      mfa: !!row?.totp,
      permissions: permissions.parse(
        row ?? { chat: true, document: true, sharedAI: true },
      ),
      sessions: sessions.map((s) => ({
        id: digest("device:" + s.hash),
        current: s.hash === hash,
        expires: s.expires,
      })),
      history: await db.audit.findMany({
        where: { actor: owner, action: { startsWith: "consent " } },
        orderBy: { at: "desc" },
        take: 20,
      }),
    };
  }
  if (action === "endSession") {
    const sessions = await db.session.findMany({ where });
    const targets = sessions.filter(
      (s) =>
        s.hash !== hash &&
        (b.all === true || digest("device:" + s.hash) === b.id),
    );
    check(targets.length, "No matching session", 404);
    await db.$transaction([
      db.session.deleteMany({
        where: { ...where, hash: { in: targets.map((s) => s.hash) } },
      }),
      audit("sessions revoked " + targets.length),
    ]);
  } else if (action === "permissions") {
    check(!user.admin);
    const data = permissions.parse(b);
    await db.$transaction([
      db.security.upsert({
        where: { owner },
        create: { owner, ...data },
        update: data,
      }),
      audit(
        "consent " +
          Object.entries(data)
            .map(([k, v]) => k + "=" + v)
            .join(" "),
      ),
    ]);
  } else {
    check(user.admin);
    await throttle("enroll:" + owner, 6);
    check(
      await verify(user.password, z.string().max(128).parse(b.password)),
      "Confirm your current password",
    );
    if (action === "beginFactor") {
      check(!row?.totp);
      const secret = new Secret({ size: 20 });
      return {
        uri: new TOTP({
          issuer: "MediChronicle",
          label: user.email,
          secret,
        }).toString(),
        ticket: encrypt(
          JSON.stringify({
            hash,
            secret: secret.base32,
            expires: Date.now() + 300000,
          }),
        ),
      };
    }
    let totp: string | null = null,
      lastStep = 0;
    if (action === "enableFactor") {
      check(!row?.totp);
      const ticket = JSON.parse(decrypt(z.string().max(1024).parse(b.ticket)));
      check(
        ticket.hash === hash && ticket.expires > Date.now(),
        "Enrollment expired",
      );
      lastStep = step(ticket.secret, b.code);
      totp = encrypt(ticket.secret);
    } else {
      check(action === "disableFactor" && row?.totp);
      await secondFactor(owner, b.code);
    }
    await db.$transaction(async (tx) => {
      await tx.security.upsert({
        where: { owner },
        create: { owner },
        update: {},
      });
      await tx.security.update({
        where: { owner, totp: row?.totp ?? null },
        data: { totp, lastStep },
      });
      await tx.session.deleteMany({ where: { owner, hash: { not: hash } } });
      await tx.audit.create({ data: { actor: owner, action } });
    });
  }
  return { ok: true };
}

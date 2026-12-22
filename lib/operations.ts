import { db, check } from "./db";
import { emailReady } from "./reminders";
import { z } from "zod";
const day = 86400000;
export async function operations(
  action: string,
  b: Record<string, unknown>,
  actor: string,
) {
  if (action === "auditHistory") {
    const q = z.string().trim().max(100).default("").parse(b.q);
    const page = z.number().int().min(0).max(100000).default(0).parse(b.page);
    const match = { contains: q, mode: "insensitive" as const };
    return db.audit.findMany({
      where: { OR: [{ actor: match }, { action: match }] },
      orderBy: [{ at: "desc" }, { id: "desc" }],
      take: 51,
      skip: page * 50,
    });
  }
  if (action === "retention") {
    const days = z.number().int().parse(b.days);
    check(
      [0, 30, 90, 180, 365].includes(days) && b.confirmed === true,
      "Confirm the retention policy",
      400,
    );
    await db.$transaction([
      db.operations.upsert({
        where: { id: 1 },
        create: { id: 1, days },
        update: { days },
      }),
      db.audit.create({ data: { actor, action: "retention days " + days } }),
    ]);
    return { ok: true };
  }
  const start = Date.now();
  const window = z.number().int().min(1).max(90).default(7).parse(b.window);
  const [policy, sessions, links, cleanup, stats, ready] = await Promise.all([
    db.operations.findUnique({ where: { id: 1 } }),
    db.session.count({
      where: {
        purpose: { in: ["login", "adminLogin"] },
        expires: { gt: new Date() },
      },
    }),
    db.share.count({ where: { revoked: false, expires: { gt: new Date() } } }),
    db.fileCleanup.count(),
    db.usage.groupBy({
      by: ["provider", "model", "outcome"],
      where: { at: { gte: new Date(start - window * day) } },
      _count: true,
      _sum: { tokens: true, latency: true },
    }),
    db.apiKey.count({
      where: {
        enabled: true,
        OR: [{ cooldown: null }, { cooldown: { lte: new Date() } }],
      },
    }),
  ]);
  return {
    policy,
    sessions,
    links,
    cleanup,
    stats,
    ready,
    email: emailReady(),
    storage: process.env.STORAGE_PROVIDER || "r2",
    elapsed: Date.now() - start,
    at: new Date(),
  };
}

export async function housekeeping(failed: number) {
  const now = new Date();
  const days =
    (await db.operations.findUnique({ where: { id: 1 } }))?.days ?? 0;
  const cutoff = new Date(+now - days * day);
  await db.$transaction(async (tx) => {
    const expired = { lt: now };
    let removed = (await tx.session.deleteMany({ where: { expires: expired } }))
      .count;
    removed += (
      await tx.pendingRegistration.deleteMany({ where: { expires: expired } })
    ).count;
    removed += (await tx.limit.deleteMany({ where: { expires: expired } }))
      .count;
    if (days > 0) {
      removed += (await tx.usage.deleteMany({ where: { at: { lt: cutoff } } }))
        .count;
      removed += (
        await tx.share.deleteMany({ where: { expires: { lt: cutoff } } })
      ).count;
    }
    await tx.operations.upsert({
      where: { id: 1 },
      create: { id: 1, checked: now, removed, failed },
      update: { checked: now, removed, failed },
    });
  });
}

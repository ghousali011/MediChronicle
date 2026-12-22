import { Prisma } from "@prisma/client";
import { drainCleanup } from "../../../lib/storage";
import { dayKey } from "../../../lib/care";
import { db } from "../../../lib/db";
import { emailReady } from "../../../lib/reminders";
import { sendReminder } from "../../../lib/mail";
export const maxDuration = 120;
export async function GET(request: Request) {
  if (
    (process.env.CRON_SECRET?.length ?? 0) < 16 ||
    request.headers.get("authorization") !== "Bearer " + process.env.CRON_SECRET
  )
    return new Response(null, { status: 401 });
  await drainCleanup().catch(() =>
    console.warn("Unable to run file cleanup. Verify database migrations."),
  );
  if (!emailReady())
    return Response.json({ sent: 0, failed: 0, emailConfigured: false });
  const today = dayKey();
  const sending = "sending " + today,
    delivered = "sent " + today;
  // A previous day's abandoned claim can be retried. Never claim the same
  // occurrence twice during simultaneous scheduler invocations.
  const eligible = {
    OR: [
      { status: "pending" },
      { status: { startsWith: "sending ", lt: sending } },
      {
        status: { startsWith: "sent ", lt: delivered },
        data: { path: ["until"], gte: today },
      },
    ],
  };
  const due = await db.entry.findMany({
    where: {
      kind: "Reminder",
      AND: [
        eligible,
        {
          OR: [
            { data: { path: ["until"], equals: Prisma.AnyNull } },
            { data: { path: ["until"], gte: today } },
          ],
        },
      ],
      date: { lte: new Date() },
      profile: { account: { verified: true, admin: false, suspended: false } },
    },
    select: {
      id: true,
      version: true,
      profile: {
        select: { owner: true, account: { select: { email: true } } },
      },
    },
    orderBy: { date: "asc" },
  });
  const groups = new Map<string, typeof due>();
  for (const entry of due) {
    const id = entry.profile.owner;
    const group = groups.get(id) ?? [];
    group.push(entry);
    groups.set(id, group);
  }
  let sent = 0,
    failed = 0;
  const deadline = Date.now() + 85000;
  for (const items of groups.values()) {
    if (Date.now() > deadline) break;
    const versions = items.map((e) => e.version);
    const where = { kind: "Reminder", version: { in: versions } };
    const claimed = await db.entry.updateMany({
      where: { ...where, ...eligible },
      data: { status: sending },
    });
    if (!claimed.count) continue;
    try {
      await sendReminder(items[0].profile.account.email);
    } catch {
      failed++;
      await db.entry.updateMany({
        where: { ...where, status: sending },
        data: { status: "pending" },
      });
      continue;
    }
    await db.entry.updateMany({
      where: { ...where, status: sending },
      data: { status: delivered },
    });
    sent++;
  }
  return Response.json(
    { sent, failed },
    { headers: { "Cache-Control": "no-store" } },
  );
}

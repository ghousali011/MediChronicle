import { housekeeping } from "../../../lib/operations";
import { clock, reminderDue } from "../../../lib/clock";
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
  if (!emailReady()) {
    await housekeeping(0);
    return Response.json({ sent: 0, failed: 0, emailConfigured: false });
  }
  const now = new Date();
  const due = await db.entry.findMany({
    where: {
      kind: "Reminder",
      status: { not: "local" },
      date: { lte: new Date(+now + 86400000) },
      data: { path: ["email"], equals: true },
      profile: { account: { verified: true, admin: false, suspended: false } },
    },
    select: {
      id: true,
      date: true,
      data: true,
      status: true,
      version: true,
      profile: {
        select: { owner: true, account: { select: { email: true } } },
      },
    },
    orderBy: { date: "asc" },
  });
  const groups = new Map<string, typeof due>();
  for (const entry of due) {
    const data = entry.data as Record<string, string>;
    const day = clock(data.zone, now).day;
    if (!reminderDue(dayKey(entry.date), data, now)) continue;
    if (
      entry.status === "sent " + day ||
      entry.status === "sending " + day ||
      (!data.until && entry.status.startsWith("sent "))
    )
      continue;
    const id = entry.profile.owner + "|" + day;
    const group = groups.get(id) ?? [];
    group.push(entry);
    groups.set(id, group);
  }
  let sent = 0,
    failed = 0;
  const deadline = Date.now() + 85000;
  for (const [key, items] of groups) {
    const day = key.split("|").at(-1)!;
    const sending = "sending " + day,
      delivered = "sent " + day;
    if (Date.now() > deadline) break;
    const versions = items.map((e) => e.version);
    const where = { kind: "Reminder", version: { in: versions } };
    const claimed = await db.entry.updateMany({
      where: {
        ...where,
        OR: items.map((e) => ({ version: e.version, status: e.status })),
      },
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
  await housekeeping(failed);
  return Response.json(
    { sent, failed },
    { headers: { "Cache-Control": "no-store" } },
  );
}

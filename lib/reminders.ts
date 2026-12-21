import { z } from "zod";
import { randomUUID } from "node:crypto";
import { db, check } from "./db";
import { dayKey, nextDay, reminderTypes } from "./care";
import type { Entry } from "@prisma/client";
type Body = Record<string, unknown>;
const schema = z.object({
  title: z.string().trim().min(1).max(140),
  type: z.enum(reminderTypes),
  email: z.boolean(),
  until: z.iso.date().optional(),
  confirmed: z.boolean().default(false),
});
export const emailReady = () =>
  Boolean(
    process.env.CRON_SECRET?.length &&
    process.env.CRON_SECRET.length >= 16 &&
    process.env.SMTP_HOST &&
    process.env.EMAIL_FROM,
  );
export async function reminderAction(
  action: string,
  profileId: string,
  b: Body,
  records: Entry[],
) {
  const existing = records.find((e) => e.id === b.id && e.kind === "Reminder");
  if (b.id || action !== "scheduleReminder")
    check(
      existing && existing.version === b.version,
      "Reminder changed or unavailable",
      409,
    );
  const where = {
    profileId,
    kind: "Reminder",
    id: existing?.id,
    version: existing?.version,
  };
  if (existing && action === "removeReminder")
    return db.entry.delete({ where });
  if (existing && action === "completeReminder") {
    const data = schema.parse(existing.data);
    const next = nextDay(
      dayKey(existing.date) > dayKey() ? dayKey(existing.date) : dayKey(),
    );
    if (data.until && next <= data.until)
      return db.entry.update({
        where,
        data: {
          date: new Date(next),
          status: data.email ? "pending" : "local",
          version: randomUUID(),
        },
      });
    return db.entry.delete({ where });
  }
  const data = schema.parse(b.data);
  const day = z.iso.date().parse(b.day);
  check(
    day >= dayKey() && (!data.until || data.until >= day),
    "Choose today or a future date and check the end date",
    400,
  );
  check(
    data.type !== "Medication" || data.confirmed,
    "Confirm your medication schedule first",
    400,
  );
  check(!data.email || emailReady(), "Email reminders are not configured", 400);
  const values = {
    date: new Date(day),
    data,
    status: data.email
      ? existing?.status === "sent " + dayKey() && day === dayKey()
        ? existing.status
        : "pending"
      : "local",
    version: randomUUID(),
  };
  if (existing) return db.entry.update({ where, data: values });
  check(
    records.filter((e) => e.kind === "Reminder").length < 100,
    "Finish or remove an existing reminder first",
    400,
  );
  return db.entry.create({ data: { profileId, kind: "Reminder", ...values } });
}

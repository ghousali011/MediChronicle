export function clock(zone = "UTC", now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(now);
  const p = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return {
    day: p.year + "-" + p.month + "-" + p.day,
    time: p.hour + ":" + p.minute,
  };
}
export function reminderDue(
  start: string,
  data: { zone?: string; time?: string; until?: string },
  now = new Date(),
) {
  const { day, time } = clock(data.zone, now);
  return (
    start <= day &&
    (!data.until || data.until >= day) &&
    ((!data.until && start < day) || time >= (data.time || "00:00"))
  );
}

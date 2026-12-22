// Optional scheduler for hosts with a long-running Node process.
import "dotenv/config";
import { setTimeout as delay } from "node:timers/promises";
const endpoint = new URL("/api/reminders", process.env.APP_URL);
if (
  endpoint.protocol !== "https:" &&
  !["localhost", "127.0.0.1"].includes(endpoint.hostname)
)
  throw Error("Use HTTPS for the reminder worker");
if ((process.env.CRON_SECRET?.length ?? 0) < 16)
  throw Error("Configure CRON_SECRET");
while (true) {
  const start = Date.now();
  try {
    const response = await fetch(endpoint, {
      redirect: "error",
      headers: { Authorization: "Bearer " + process.env.CRON_SECRET },
      signal: AbortSignal.timeout(125000),
    });
    if (!response.ok) throw Error();
    const result = await response.json();
    if (result.failed || result.emailConfigured === false)
      console.warn("Check reminder email configuration and delivery");
  } catch {
    console.error("Reminder check failed. Retrying on next tick.");
  }
  await delay(Math.max(1000, 60000 - (Date.now() - start)));
}

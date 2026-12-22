import test from "node:test";
import assert from "node:assert/strict";
import { clock, reminderDue } from "../lib/clock.ts";

test("local reminder time crosses UTC midnight and respects daily limits", () => {
  const now = new Date("2026-01-01T19:15:00Z");
  const data = { zone: "Asia/Karachi", time: "00:15", until: "2026-01-03" };
  assert.deepEqual(clock(data.zone, now), { day: "2026-01-02", time: "00:15" });
  assert.equal(reminderDue("2026-01-02", data, now), true);
  assert.equal(reminderDue("2026-01-02", data, new Date(+now - 60000)), false);
  assert.equal(
    reminderDue("2026-01-02", data, new Date(+now + 86400000 - 60000)),
    false,
  );
  assert.equal(
    reminderDue("2026-01-02", data, new Date(+now + 86400000)),
    true,
  );
  assert.equal(
    reminderDue("2026-01-02", data, new Date(+now + 172800000)),
    false,
  );
  assert.equal(
    reminderDue("2026-01-01", { zone: data.zone, time: "23:00" }, now),
    true,
  );
});
test("daily reminder follows local wall time after daylight saving transition", () => {
  const data = { zone: "America/New_York", time: "08:00", until: "2026-03-10" };
  assert.equal(
    reminderDue("2026-03-07", data, new Date("2026-03-07T12:00:00Z")),
    false,
  );
  assert.equal(
    reminderDue("2026-03-07", data, new Date("2026-03-08T12:00:00Z")),
    true,
  );
});

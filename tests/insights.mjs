import test from "node:test";
import assert from "node:assert/strict";
import { monthIndex, activity, plot } from "../lib/insights.ts";
test("activity preserves calendar dates and empty months across years", () => {
  const rows = [
    "2025-10-31",
    "2025-11-01",
    "2026-01-01",
    "2026-01-31T23:59:00-05:00",
  ].map((date) => ({ kind: "Lab", date }));
  const months = activity(rows, monthIndex("2026-01"), 3);
  assert.deepEqual(
    months.map((m) => m.label),
    ["2025-11", "2025-12", "2026-01"],
  );
  assert.deepEqual(
    months.map((m) => m.rows.length),
    [1, 0, 2],
  );
  assert.equal(months[2].rows[1], rows[3]);
});
test("lab plot preserves elapsed time and avoids ambiguous trends", () => {
  const point = (day, value, unit = "mg") => ({
    day: "2026-01-" + day,
    row: { unit, value },
  });
  const start = point("01", "0.0");
  const chart = plot([start, point("02", "-1"), point("11", "2")]);
  assert.deepEqual(
    chart.xy.map((p) => p[0]),
    [20, 52, 340],
  );
  assert.equal(plot([start, point("02", "0")]).xy[1][1], 60);
  for (const other of [
    point("01", "1"),
    point("02", "<5"),
    point("02", "Negative"),
  ])
    assert.equal(plot([start, other]), null);
  assert.equal(plot([point("01", "2", ""), point("02", "1", "")]), null);
});

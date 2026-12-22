type RecordDate = { date: string; kind: string };
export function monthIndex(date: string) {
  return Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
}
export function activity<T extends RecordDate>(
  records: T[],
  end: number,
  length: number,
) {
  const months = Array.from({ length }, (_, i) => {
    const n = end - length + 1 + i;
    return {
      label:
        String(Math.floor(n / 12)).padStart(4, "0") +
        "-" +
        String((n % 12) + 1).padStart(2, "0"),
      rows: [] as T[],
    };
  });
  for (const e of records)
    months[monthIndex(e.date) - end + length - 1]?.rows.push(e);
  return months;
}
export function plot(points: { day: string; row: Record<string, string> }[]) {
  const days = points.map((p) => Date.parse(p.day));
  const values = points.map(({ row }) =>
    /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(row.value) ? Number(row.value) : NaN,
  );
  if (
    points.length < 2 ||
    !points[0].row.unit.trim() ||
    !days.every(Number.isFinite) ||
    new Set(days).size !== days.length ||
    !values.every(Number.isFinite)
  )
    return null;
  const low = values.reduce((a, v) => Math.min(a, v)),
    high = values.reduce((a, v) => Math.max(a, v));
  if (!Number.isFinite(high - low)) return null;
  const xy = values.map((v, i) => [
    20 + 320 * ((days[i] - days[0]) / (days.at(-1)! - days[0])),
    high === low ? 60 : 100 - ((v - low) / (high - low)) * 80,
  ]);
  return { low, high, xy };
}

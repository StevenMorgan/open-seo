import {
  isPartial,
  type Period,
  type TimeGrouping,
} from "@/shared/time-grouping";
import type { MetricKey } from "./metrics";

/* Dates, scales and paths for the performance chart. */

/** "Nov 18" or "Tue, Nov 18", from a YYYY-MM-DD date in UTC. */
export function formatDay(date: string, weekday = false) {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    ...(weekday ? { weekday: "short" } : {}),
  });
}

/** "Oct 31 – Nov 27" */
export function formatPeriod(start: string, end: string) {
  return `${formatDay(start)} – ${formatDay(end)}`;
}

function formatMonth(date: string, month: "short" | "long") {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month,
    year: "numeric",
  });
}

/** The chart's grouping control. */
export const GROUPINGS: { value: TimeGrouping; label: string }[] = [
  { value: "day", label: "Daily" },
  { value: "week", label: "Weekly" },
  { value: "month", label: "Monthly" },
];

/** A chart point on the axis: "Nov 18" for a day or a week (its first day),
 *  "Nov 2026" for a month. */
export function formatAxisPoint(date: string, grouping: TimeGrouping) {
  return grouping === "month" ? formatMonth(date, "short") : formatDay(date);
}

/**
 * A chart point's dates in full: "Tue, Nov 18" for a day, "Nov 17 – 23" for
 * a week, "November 2026" for a whole month. A part week or month gives the
 * days it covers.
 */
export function formatPoint(
  point: { date: string; period?: Period },
  short = false,
) {
  const { period } = point;
  if (!period || period.days === 1) return formatDay(point.date, !short);
  const sameMonth = period.start.slice(0, 7) === period.end.slice(0, 7);
  const monthEnd =
    new Date(
      Date.parse(`${period.end}T00:00:00Z`) + 86_400_000,
    ).getUTCDate() === 1;
  if (sameMonth && period.start.endsWith("-01") && monthEnd)
    return formatMonth(period.start, short ? "short" : "long");
  const end = sameMonth
    ? String(Number(period.end.slice(8)))
    : formatDay(period.end);
  return `${formatDay(period.start)} – ${end}`;
}

/** "3 of 7 days" for a part week or month; null for a whole one. */
export function partialNote(period: Period | undefined) {
  return period && isPartial(period)
    ? `${period.days} of ${period.length} days`
    : null;
}

function niceStep(raw: number) {
  const power = 10 ** Math.floor(Math.log10(raw));
  const unit = raw / power;
  const nice =
    unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 2.5 ? 2.5 : unit <= 5 ? 5 : 10;
  return nice * power;
}

export type Scale = {
  lo: number;
  hi: number;
  ticks: number[];
  invert: boolean;
};

/** Counts and CTR start at 0; position runs from its best rank down. */
export function scaleFor(key: MetricKey, values: number[]): Scale {
  if (key === "position") {
    const best = Math.max(1, Math.floor(Math.min(...values, 99)));
    const worst = Math.max(best + 3, Math.ceil(Math.max(...values)));
    const step = Math.max(1, niceStep((worst - best) / 3));
    const hi = best + Math.ceil((worst - best) / step) * step;
    const ticks: number[] = [];
    for (let tick = best; tick <= hi + 1e-9; tick += step) ticks.push(tick);
    return { lo: best, hi, ticks, invert: true };
  }
  const max = Math.max(0, ...values);
  // Clicks and impressions are whole numbers, so their ticks are too.
  const step =
    key === "ctr"
      ? max > 0
        ? niceStep(max / 3)
        : 0.01
      : Math.max(1, max > 0 ? niceStep(max / 3) : 1);
  const hi = Math.max(step, Math.ceil(max / step) * step);
  const ticks: number[] = [];
  for (let tick = 0; tick <= hi + 1e-9; tick += step) ticks.push(tick);
  return { lo: 0, hi, ticks, invert: false };
}

/** A line through the days that have a value; days without one are skipped. */
export function linePath(points: ({ x: number; y: number } | null)[]) {
  let d = "";
  for (const point of points) {
    if (!point) continue;
    d += `${d ? "L" : "M"}${point.x.toFixed(1)} ${point.y.toFixed(1)}`;
  }
  return d;
}

/**
 * A line in two parts: through the whole weeks or months, and the faint
 * segments out to a part week or month (only the first and last point can
 * be one).
 */
export function splitPartialEnds(
  points: ({ x: number; y: number } | null)[],
  partial: boolean[],
) {
  return {
    whole: linePath(points.filter((_, index) => !partial[index])),
    ends: partial
      .flatMap((part, index) =>
        part
          ? [linePath([points[index], points[index === 0 ? 1 : index - 1]])]
          : [],
      )
      .join(""),
  };
}

/** Says which end of the chart is a part week or month, and how short. */
export function partialHint(
  trend: { period?: Period }[],
  grouping: TimeGrouping,
) {
  const first = trend[0]?.period;
  const last = trend.at(-1)?.period;
  const firstPartial = first ? isPartial(first) : false;
  const lastPartial = last && trend.length > 1 ? isPartial(last) : false;
  if (firstPartial && lastPartial)
    return `First and last ${grouping}s are partial`;
  if (lastPartial) return `Last ${grouping} has ${partialNote(last)}`;
  if (firstPartial) return `First ${grouping} has ${partialNote(first)}`;
  return null;
}

/** The area under a line, down to the baseline. */
export function areaPath(
  points: ({ x: number; y: number } | null)[],
  base: number,
) {
  const valued = points.filter((point) => point !== null);
  const first = valued[0];
  const last = valued.at(-1);
  if (!first || !last) return "";
  return `${linePath(valued)}L${last.x.toFixed(1)} ${base}L${first.x.toFixed(1)} ${base}Z`;
}

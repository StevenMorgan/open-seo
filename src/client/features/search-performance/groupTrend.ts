import {
  alignedDays,
  daysByPeriod,
  periodsIn,
  sumSearchDays,
  type Period,
  type TimeGrouping,
} from "@/shared/time-grouping";
import type { Day } from "./ChartTip";

/** A day as the report sends it. */
type TrendDay = {
  date: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number | null;
};

function point(days: TrendDay[], period: Period): Day | null {
  const first = days[0];
  const last = days.at(-1);
  if (!first || !last) return null;
  return {
    date: first.date,
    period: { ...period, start: first.date, end: last.date, days: days.length },
    ...sumSearchDays(days),
  };
}

/**
 * The chart's days as weeks or months. The current period groups by the
 * calendar; the previous one groups to line up with it day for day, so each
 * dashed point covers as many days as the point it is set against. Both
 * series are one row per day (the report fills days without data).
 */
export function groupTrend(
  trend: TrendDay[],
  prevTrend: TrendDay[],
  grouping: TimeGrouping,
): { trend: Day[]; prevTrend: Day[] } {
  const first = trend[0]?.date;
  const last = trend.at(-1)?.date;
  if (grouping === "day" || !first || !last) return { trend, prevTrend };
  const periods = periodsIn(first, last, grouping);
  const current = daysByPeriod(periods, trend);
  const previous = alignedDays(periods, first, prevTrend);
  return {
    trend: periods.flatMap((period, index) => {
      const grouped = point(current[index] ?? [], period);
      return grouped ? [grouped] : [];
    }),
    prevTrend: periods.flatMap((period, index) => {
      const grouped = point(previous[index] ?? [], period);
      return grouped ? [grouped] : [];
    }),
  };
}

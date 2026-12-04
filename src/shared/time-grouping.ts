/* Grouping a daily series into weeks or months for the date-based charts. */

export const TIME_GROUPINGS = ["day", "week", "month"] as const;
export type TimeGrouping = (typeof TIME_GROUPINGS)[number];

const DAY_MS = 86_400_000;
// Day by day reads well up to about three months; a "last 3 months" range
// spans 90 to 92 days.
const DAILY_UP_TO_DAYS = 93;

const toMs = (date: string) => Date.parse(`${date}T00:00:00Z`);
const toDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const daysFrom = (from: string, to: string) =>
  Math.round((toMs(to) - toMs(from)) / DAY_MS);

/** Daily up to about three months, weekly beyond. */
export function defaultGrouping(
  startDate: string,
  endDate: string,
): TimeGrouping {
  return daysFrom(startDate, endDate) + 1 > DAILY_UP_TO_DAYS ? "week" : "day";
}

export type Period = {
  /** The period's first and last day inside the window, YYYY-MM-DD. */
  start: string;
  end: string;
  /** Its days inside the window. */
  days: number;
  /** Its days in all. Fewer `days` means a part week or month, cut by the
   *  window's start or end. */
  length: number;
};

export const isPartial = (period: Period) => period.days < period.length;

/** The whole day, week (Monday to Sunday) or calendar month around a day. */
function bounds(ms: number, grouping: TimeGrouping): [number, number] {
  if (grouping === "day") return [ms, ms];
  const date = new Date(ms);
  if (grouping === "week") {
    const monday = ms - ((date.getUTCDay() + 6) % 7) * DAY_MS;
    return [monday, monday + 6 * DAY_MS];
  }
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  return [Date.UTC(year, month, 1), Date.UTC(year, month + 1, 0)];
}

/**
 * The days, weeks or months covering a window (inclusive YYYY-MM-DD dates),
 * cut to it, so the first and last can be partial.
 */
export function periodsIn(
  startDate: string,
  endDate: string,
  grouping: TimeGrouping,
): Period[] {
  const periods: Period[] = [];
  const last = toMs(endDate);
  for (let ms = toMs(startDate); ms <= last; ) {
    const [from, to] = bounds(ms, grouping);
    const end = Math.min(to, last);
    periods.push({
      start: toDate(ms),
      end: toDate(end),
      days: Math.round((end - ms) / DAY_MS) + 1,
      length: Math.round((to - from) / DAY_MS) + 1,
    });
    ms = end + DAY_MS;
  }
  return periods;
}

/** The index of the period holding a date, or -1 outside them all. */
export function periodIndexOf(periods: readonly Period[], date: string) {
  return periods.findIndex(
    (period) => period.start <= date && date <= period.end,
  );
}

/** Each period's days, matched by date. Days outside every period drop. */
export function daysByPeriod<T extends { date: string }>(
  periods: readonly Period[],
  days: readonly T[],
): T[][] {
  const groups = periods.map((): T[] => []);
  for (const day of days) groups[periodIndexOf(periods, day.date)]?.push(day);
  return groups;
}

/**
 * A previous period's days (one per day, the same length as the window
 * starting at `windowStart`), grouped to line up with the current periods:
 * each group holds the days the same distance from the start as its period's
 * days. A comparison then always sets equal numbers of days side by side,
 * even when the two windows' weeks or months fall differently.
 */
export function alignedDays<T>(
  periods: readonly Period[],
  windowStart: string,
  previous: readonly T[],
): T[][] {
  return periods.map((period) => {
    const from = daysFrom(windowStart, period.start);
    return previous.slice(from, from + period.days);
  });
}

type SearchDay = {
  clicks: number;
  impressions: number;
  position: number | null;
};

/**
 * Search Console numbers for several days together: clicks and impressions
 * summed, CTR worked out from those sums, and position averaged weighted by
 * each day's impressions, which is how Search Console averages it over a
 * range. A plain mean would let a day with 3 impressions count as much as one
 * with 3,000.
 */
export function sumSearchDays(days: readonly SearchDay[]) {
  let clicks = 0;
  let impressions = 0;
  let weighted = 0;
  let weight = 0;
  for (const day of days) {
    clicks += day.clicks;
    impressions += day.impressions;
    if (day.position !== null && day.impressions > 0) {
      weighted += day.position * day.impressions;
      weight += day.impressions;
    }
  }
  return {
    clicks,
    impressions,
    ctr: impressions > 0 ? clicks / impressions : 0,
    position: weight > 0 ? weighted / weight : null,
  };
}

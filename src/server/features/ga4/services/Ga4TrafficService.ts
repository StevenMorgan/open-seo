import { Ga4ConnectionRepository } from "@/server/features/ga4/repositories/Ga4ConnectionRepository";
import { createGa4DataClient } from "@/server/lib/ga4Client";
import { Ga4ReportError } from "@/server/lib/ga4Errors";
import {
  daysByPeriod,
  defaultGrouping,
  periodsIn,
  type Period,
  type TimeGrouping,
} from "@/shared/time-grouping";
import type { Ga4TrafficInput } from "@/types/schemas/dashboard";
import { shiftGa4Date } from "./Ga4Dates";
import { buildGa4TrafficRequest } from "./Ga4ReportDefinitions";
import { previousPeriod } from "./Ga4ReportEnhancements";
import { mapGa4ReportError, resolveGa4DateRange } from "./Ga4ReportingService";
import { normalizeGa4Response } from "./Ga4ReportNormalization";

// Organic sessions and users for the dashboard's traffic card, over a preset
// or custom range, by day, week or month.

type Row = Record<string, string | number | null>;

export type TrafficPoint = {
  /** The day, or the first day of the week or month inside the range. */
  date: string;
  /** A week's or month's days; absent for a single day. */
  period?: Period;
  sessions: number;
  users: number;
};

const MONTHS = {
  last_3_months: 3,
  last_6_months: 6,
  last_12_months: 12,
} as const;

/** The same day `months` months earlier, or that month's last day. */
function monthsBefore(date: string, months: number) {
  const [year, month, day] = date.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month - 1 - months + 1, 0));
  const target = new Date(
    Date.UTC(year, month - 1 - months, Math.min(day, lastDay.getUTCDate())),
  );
  return target.toISOString().slice(0, 10);
}

function resolveRange(input: Ga4TrafficInput, timeZone: string, now?: Date) {
  if (input.range === "custom")
    return resolveGa4DateRange(input, timeZone, now).resolvedDateRange;
  const { endDate } = resolveGa4DateRange({}, timeZone, now).resolvedDateRange;
  if (input.range === "last_28_days")
    return { startDate: shiftGa4Date(endDate, -27), endDate };
  // "Last 3 months" ends yesterday and starts the day after the same date
  // three months before, so it holds exactly three months.
  return {
    startDate: shiftGa4Date(monthsBefore(endDate, MONTHS[input.range]), 1),
    endDate,
  };
}

const num = (row: Row | undefined, key: string) => {
  const value = row?.[key];
  return typeof value === "number" ? value : 0;
};

/** GA4's `date` is YYYYMMDD; ranges and periods are YYYY-MM-DD. */
const isoDate = (value: string) =>
  `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;

/** The ISO week a date is in, as GA4's `isoYearIsoWeek` writes it: 202649. */
function isoWeekKey(date: string) {
  const day = new Date(`${date}T00:00:00Z`);
  // An ISO week belongs to the year its Thursday is in.
  const thursday = new Date(day);
  thursday.setUTCDate(day.getUTCDate() + 3 - ((day.getUTCDay() + 6) % 7));
  const year = thursday.getUTCFullYear();
  const week =
    Math.floor((thursday.valueOf() - Date.UTC(year, 0, 1)) / 86_400_000 / 7) +
    1;
  return `${year}${String(week).padStart(2, "0")}`;
}

const periodKey = (grouping: TimeGrouping, start: string) =>
  grouping === "week"
    ? isoWeekKey(start)
    : `${start.slice(0, 4)}${start.slice(5, 7)}`;

/**
 * Sessions add up across days, so a week's or month's are the sum of its
 * days. Users don't: someone back on three days of a week is one user that
 * week, not three. So a week's or month's users come from GA4 grouped by ISO
 * week or by month, over the same range, which also cuts the first and last
 * to the range as the periods are cut.
 */
async function getOrganicTraffic(input: Ga4TrafficInput, now?: Date) {
  const connection = await Ga4ConnectionRepository.getByProjectId(
    input.projectId,
  );
  if (!connection) {
    throw new Ga4ReportError(
      "ga4_not_connected",
      "Google Analytics is not connected for this project.",
    );
  }
  const range = resolveRange(input, connection.propertyTimeZone, now);
  const previous = previousPeriod(range);
  const grouping =
    input.grouping ?? defaultGrouping(range.startDate, range.endDate);
  const both = ["sessions", "activeUsers"] as const;
  const requests = {
    current: buildGa4TrafficRequest({ ...range, metrics: both }),
    previous: buildGa4TrafficRequest({ ...previous, metrics: both }),
    daily: buildGa4TrafficRequest({
      ...range,
      dimension: "date",
      metrics: both,
    }),
    grouped:
      grouping === "day"
        ? null
        : buildGa4TrafficRequest({
            ...range,
            dimension: grouping === "week" ? "isoYearIsoWeek" : "yearMonth",
            metrics: ["activeUsers"],
          }),
  };
  const client = createGa4DataClient({
    userId: connection.connectedByUserId,
    ga4AccountId: connection.ga4AccountId,
    propertyId: connection.propertyId,
  });

  try {
    const [current, prev, daily, grouped] = await Promise.all(
      [
        requests.current,
        requests.previous,
        requests.daily,
        requests.grouped,
      ].map(async (request) =>
        request
          ? normalizeGa4Response(await client.runReport(request), request).rows
          : [],
      ),
    );
    const totals = (rows: Row[]) => ({
      sessions: num(rows[0], "sessions"),
      users: num(rows[0], "activeUsers"),
    });

    // GA4 leaves out days without organic sessions; the chart needs them.
    const byDate = new Map(
      daily.flatMap((row) =>
        typeof row.date === "string" ? [[isoDate(row.date), row] as const] : [],
      ),
    );
    const days = periodsIn(range.startDate, range.endDate, "day").map(
      ({ start }) => ({
        date: start,
        sessions: num(byDate.get(start), "sessions"),
        users: num(byDate.get(start), "activeUsers"),
      }),
    );

    let trend: TrafficPoint[] = days;
    if (grouping !== "day") {
      const dimension = grouping === "week" ? "isoYearIsoWeek" : "yearMonth";
      const usersByKey = new Map(
        grouped.map((row) => [String(row[dimension]), num(row, "activeUsers")]),
      );
      const periods = periodsIn(range.startDate, range.endDate, grouping);
      const groups = daysByPeriod(periods, days);
      trend = periods.map((period, index) => ({
        date: period.start,
        period,
        sessions: (groups[index] ?? []).reduce(
          (sum, day) => sum + day.sessions,
          0,
        ),
        users: usersByKey.get(periodKey(grouping, period.start)) ?? 0,
      }));
    }

    return {
      range: {
        ...range,
        prevStartDate: previous.startDate,
        prevEndDate: previous.endDate,
      },
      grouping,
      totals: totals(current),
      prevTotals: totals(prev),
      trend,
    };
  } catch (error) {
    mapGa4ReportError(error);
  }
}

export const Ga4TrafficService = { getOrganicTraffic } as const;

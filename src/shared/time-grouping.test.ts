import { describe, expect, it } from "vitest";
import {
  alignedDays,
  daysByPeriod,
  defaultGrouping,
  isPartial,
  periodsIn,
  sumSearchDays,
} from "./time-grouping";

describe("periodsIn", () => {
  it("runs weeks Monday to Sunday and cuts the first and last to the window", () => {
    // Thursday 26 November to Wednesday 9 December 2026.
    const weeks = periodsIn("2026-11-26", "2026-12-09", "week");
    expect(weeks).toEqual([
      { start: "2026-11-26", end: "2026-11-29", days: 4, length: 7 },
      { start: "2026-11-30", end: "2026-12-06", days: 7, length: 7 },
      { start: "2026-12-07", end: "2026-12-09", days: 3, length: 7 },
    ]);
    expect(weeks.map(isPartial)).toEqual([true, false, true]);
  });

  it("leaves no partial week when the window runs Monday to Sunday", () => {
    const weeks = periodsIn("2026-11-30", "2026-12-13", "week");
    expect(weeks.map(isPartial)).toEqual([false, false]);
  });

  it("uses calendar months, across a year end and a leap February", () => {
    expect(periodsIn("2027-12-20", "2028-03-01", "month")).toEqual([
      { start: "2027-12-20", end: "2027-12-31", days: 12, length: 31 },
      { start: "2028-01-01", end: "2028-01-31", days: 31, length: 31 },
      { start: "2028-02-01", end: "2028-02-29", days: 29, length: 29 },
      { start: "2028-03-01", end: "2028-03-01", days: 1, length: 31 },
    ]);
  });

  it("gives each day its own whole period", () => {
    const days = periodsIn("2026-11-29", "2026-12-01", "day");
    expect(days.map((day) => day.start)).toEqual([
      "2026-11-29",
      "2026-11-30",
      "2026-12-01",
    ]);
    expect(days.some(isPartial)).toBe(false);
  });
});

describe("defaultGrouping", () => {
  it("is daily up to three months and weekly beyond", () => {
    expect(defaultGrouping("2026-09-01", "2026-12-01")).toBe("day");
    expect(defaultGrouping("2026-06-01", "2026-12-01")).toBe("week");
  });
});

describe("daysByPeriod", () => {
  it("groups days by date, so a missing day leaves no hole", () => {
    const weeks = periodsIn("2026-11-26", "2026-12-09", "week");
    const groups = daysByPeriod(weeks, [
      { date: "2026-11-27" },
      { date: "2026-12-01" },
      { date: "2026-12-09" },
      { date: "2026-12-10" },
    ]);
    expect(groups).toEqual([
      [{ date: "2026-11-27" }],
      [{ date: "2026-12-01" }],
      [{ date: "2026-12-09" }],
    ]);
  });
});

describe("alignedDays", () => {
  it("sets as many previous days against each period as it holds", () => {
    const weeks = periodsIn("2026-11-26", "2026-12-09", "week");
    const previous = Array.from({ length: 14 }, (_, index) => index);
    expect(alignedDays(weeks, "2026-11-26", previous)).toEqual([
      [0, 1, 2, 3],
      [4, 5, 6, 7, 8, 9, 10],
      [11, 12, 13],
    ]);
  });
});

describe("sumSearchDays", () => {
  it("sums counts, takes CTR from the sums and weights position by impressions", () => {
    expect(
      sumSearchDays([
        { clicks: 1, impressions: 2, position: 1 },
        { clicks: 1, impressions: 98, position: 10 },
        { clicks: 0, impressions: 0, position: null },
      ]),
    ).toEqual({
      clicks: 2,
      impressions: 100,
      // Not the mean of the daily rates (0.5 and about 0.01).
      ctr: 0.02,
      // Not the mean of the daily positions (5.5).
      position: 9.82,
    });
  });

  it("has no position and a zero CTR without impressions", () => {
    expect(
      sumSearchDays([{ clicks: 0, impressions: 0, position: null }]),
    ).toEqual({ clicks: 0, impressions: 0, ctr: 0, position: null });
  });
});

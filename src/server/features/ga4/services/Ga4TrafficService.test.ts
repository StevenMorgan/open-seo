import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Ga4RunReportRequest } from "@/server/lib/ga4Client";
import { makeGa4Connection } from "./ga4-test-fixtures";
import { Ga4TrafficService } from "./Ga4TrafficService";

const mocks = vi.hoisted(() => ({
  getByProjectId: vi.fn(),
  runReport: vi.fn<(request: Ga4RunReportRequest) => Promise<unknown>>(),
}));

vi.mock("@/server/features/ga4/repositories/Ga4ConnectionRepository", () => ({
  Ga4ConnectionRepository: { getByProjectId: mocks.getByProjectId },
}));

vi.mock("@/server/lib/ga4Client", () => ({
  createGa4DataClient: () => ({ runReport: mocks.runReport }),
}));

type Rows = Record<string, string[][]>;

/** Answers each request with the rows given for its dimension ("" for the
 *  totals), and the previous period's totals for a second total request. */
function answer(rows: Rows) {
  let totals = 0;
  mocks.runReport.mockImplementation((request) => {
    const dimension = request.dimensions[0]?.name ?? "";
    const key = dimension === "" && totals++ > 0 ? "previous" : dimension;
    return Promise.resolve({
      dimensionHeaders: request.dimensions,
      metricHeaders: request.metrics,
      rows: (rows[key] ?? []).map((values) => ({
        dimensionValues: dimension ? [{ value: values[0] }] : [],
        metricValues: (dimension ? values.slice(1) : values).map((value) => ({
          value,
        })),
      })),
    });
  });
}

const dimensionsAsked = () =>
  mocks.runReport.mock.calls.map(
    ([request]) => request.dimensions[0]?.name ?? "",
  );

describe("Ga4TrafficService.getOrganicTraffic", () => {
  beforeEach(() => {
    mocks.getByProjectId.mockResolvedValue(makeGa4Connection());
  });

  it("sums a week's sessions but takes its users from GA4's ISO weeks", async () => {
    answer({
      "": [["10", "7"]],
      previous: [["5", "4"]],
      // date, sessions, activeUsers
      date: [
        ["20261230", "2", "2"],
        ["20270104", "3", "3"],
        ["20270105", "4", "3"],
        ["20270112", "1", "1"],
      ],
      // The same people came back on the 4th and 5th: 5 users, not 6.
      isoYearIsoWeek: [
        ["202653", "2"],
        ["202701", "5"],
        ["202702", "1"],
      ],
    });

    const traffic = await Ga4TrafficService.getOrganicTraffic(
      {
        projectId: "project_1",
        range: "custom",
        startDate: "2026-12-30",
        endDate: "2027-01-12",
        grouping: "week",
      },
      new Date("2027-01-20T12:00:00Z"),
    );

    expect(traffic.totals).toEqual({ sessions: 10, users: 7 });
    expect(traffic.prevTotals).toEqual({ sessions: 5, users: 4 });
    expect(traffic.trend).toEqual([
      {
        date: "2026-12-30",
        period: { start: "2026-12-30", end: "2027-01-03", days: 5, length: 7 },
        sessions: 2,
        users: 2,
      },
      {
        date: "2027-01-04",
        period: { start: "2027-01-04", end: "2027-01-10", days: 7, length: 7 },
        sessions: 7,
        users: 5,
      },
      {
        date: "2027-01-11",
        period: { start: "2027-01-11", end: "2027-01-12", days: 2, length: 7 },
        sessions: 1,
        users: 1,
      },
    ]);
  });

  it("takes a month's users from GA4's months", async () => {
    answer({
      date: [["20261130", "3", "3"]],
      yearMonth: [
        ["202611", "3"],
        ["202612", "0"],
      ],
    });

    const traffic = await Ga4TrafficService.getOrganicTraffic(
      {
        projectId: "project_1",
        range: "custom",
        startDate: "2026-11-30",
        endDate: "2026-12-02",
        grouping: "month",
      },
      new Date("2026-12-20T12:00:00Z"),
    );

    expect(dimensionsAsked()).toContain("yearMonth");
    expect(
      traffic.trend.map(({ date, sessions, users }) => [date, sessions, users]),
    ).toEqual([
      ["2026-11-30", 3, 3],
      ["2026-12-01", 0, 0],
    ]);
  });

  it("ends a preset range yesterday and reads twelve months by week", async () => {
    answer({});

    const traffic = await Ga4TrafficService.getOrganicTraffic(
      { projectId: "project_1", range: "last_12_months" },
      new Date("2026-12-20T12:00:00Z"),
    );

    expect(traffic.range).toEqual({
      startDate: "2025-12-20",
      endDate: "2026-12-19",
      prevStartDate: "2024-12-20",
      prevEndDate: "2025-12-19",
    });
    expect(traffic.grouping).toBe("week");
    expect(dimensionsAsked()).toContain("isoYearIsoWeek");
  });
});

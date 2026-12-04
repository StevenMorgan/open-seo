import { beforeEach, describe, expect, it, vi } from "vitest";
import { KeywordTargetService } from "./KeywordTargetService";
import { RankTargetCheckService } from "./rankTargetCheck";

const { testDb } = await vi.hoisted(async () => {
  const { createAiVisibilityTestDb } =
    await import("@/server/features/ai-visibility/aiVisibilityTestDb");
  return { testDb: await createAiVisibilityTestDb() };
});
const mocks = vi.hoisted(() => ({
  getConfigsForProject: vi.fn(),
  getLatestResults: vi.fn(),
}));
vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));
vi.mock("@/db", () => ({ db: testDb.db }));
vi.mock("@/db/runBatch", () => ({ runBatch: testDb.runBatch }));
vi.mock(
  "@/server/features/rank-tracking/repositories/RankTrackingRepository",
  () => ({
    RankTrackingRepository: {
      getConfigsForProject: mocks.getConfigsForProject,
    },
  }),
);
vi.mock("@/server/features/rank-tracking/services/rankTrackingResults", () => ({
  getLatestResults: mocks.getLatestResults,
}));

const project = {
  id: "project",
  domain: "openseo.so",
  locationCode: 2826,
  languageCode: "en",
};
const market = { locationCode: 2826, languageCode: "en", locationName: null };

function row(
  keyword: string,
  desktop: { position: number | null; url?: string; checked?: boolean },
) {
  const result = {
    position: desktop.position,
    previousPosition: null,
    rankingUrl: desktop.url ?? null,
    serpFeatures: [],
    checkedAt: desktop.checked === false ? null : "2026-12-01 06:00:00",
  };
  return {
    trackingKeywordId: `kw-${keyword}`,
    keyword,
    matchCase: false,
    pinned: false,
    searchVolume: null,
    keywordDifficulty: null,
    cpc: null,
    desktop: result,
    mobile: { ...result, checkedAt: null },
  };
}

beforeEach(async () => {
  await testDb.seedProject();
  mocks.getConfigsForProject.mockResolvedValue([
    { id: "own", domain: "www.openseo.so", devices: "desktop", ...market },
    { id: "rival", domain: "rival.com", devices: "both", ...market },
  ]);
});

describe("rank tracking target check", () => {
  it("derives each device's status against the target in the tracker's market", async () => {
    await KeywordTargetService.setTargets(
      project,
      {
        set: [
          { keyword: "valves", targetUrl: "openseo.so/valves" },
          { keyword: "brass valves", targetUrl: "openseo.so/valves" },
          { keyword: "pipe", targetUrl: "openseo.so/pipe" },
          { keyword: "flanges", targetUrl: "openseo.so/flanges" },
        ],
      },
      "user",
    );
    mocks.getLatestResults.mockResolvedValue({
      run: null,
      rows: [
        row("Valves", {
          position: 3,
          url: "https://www.openseo.so/valves/?utm_source=feed",
        }),
        row("brass valves", {
          position: 7,
          url: "https://openseo.so/blog/brass",
        }),
        row("pipe", { position: null }),
        row("flanges", { position: null, checked: false }),
        row("fittings", { position: 2, url: "https://openseo.so/fittings" }),
      ],
    });

    const result = await RankTargetCheckService.checkRankTargets(project);

    // The competitor's tracker can never rank with the project's pages.
    expect(mocks.getLatestResults).toHaveBeenCalledTimes(1);
    expect(
      result.trackers[0].rows.map((r) => [r.keyword, r.desktop, r.mobile]),
    ).toEqual([
      ["Valves", expect.objectContaining({ status: "on_target" }), null],
      [
        "brass valves",
        expect.objectContaining({
          status: "other_page",
          rankingUrl: "https://openseo.so/blog/brass",
        }),
        null,
      ],
      ["pipe", expect.objectContaining({ status: "not_ranking" }), null],
      ["flanges", expect.objectContaining({ status: "not_checked" }), null],
      ["fittings", expect.objectContaining({ status: "no_target" }), null],
    ]);
  });
});

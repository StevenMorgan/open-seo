import { beforeEach, describe, expect, it, vi } from "vitest";
import { KeywordTargetService } from "./KeywordTargetService";
import { ExclusionService } from "./ExclusionService";
import { GscTargetCheckService } from "./gscTargetCheck";

const { testDb } = await vi.hoisted(async () => {
  const { createAiVisibilityTestDb } =
    await import("@/server/features/ai-visibility/aiVisibilityTestDb");
  return { testDb: await createAiVisibilityTestDb() };
});
const mocks = vi.hoisted(() => ({
  getByProjectId: vi.fn(),
  querySearchAnalytics: vi.fn(),
}));
vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));
vi.mock("@/db", () => ({ db: testDb.db }));
vi.mock("@/db/runBatch", () => ({ runBatch: testDb.runBatch }));
vi.mock("@/server/features/gsc/repositories/GscConnectionRepository", () => ({
  GscConnectionRepository: { getByProjectId: mocks.getByProjectId },
}));
vi.mock("@/server/lib/gscClient", () => ({
  createGscClient: () => ({ querySearchAnalytics: mocks.querySearchAnalytics }),
}));

const project = {
  id: "project",
  domain: "openseo.so",
  locationCode: 2826,
  languageCode: "en",
};

const gscRow = (
  query: string,
  page: string,
  impressions: number,
  position = 5,
) => ({
  keys: [query, `https://openseo.so${page}`],
  clicks: Math.floor(impressions / 10),
  impressions,
  ctr: 0.1,
  position,
});

async function setTargets(set: { keyword: string; targetUrl: string }[]) {
  await KeywordTargetService.setTargets(project, { set }, "user");
}

beforeEach(async () => {
  await testDb.seedProject();
  mocks.getByProjectId.mockResolvedValue({
    siteUrl: "sc-domain:openseo.so",
    connectedByUserId: "user",
    gscAccountId: null,
  });
  mocks.querySearchAnalytics.mockResolvedValue([]);
});

describe("Search Console target check", () => {
  it("flags competing pages by share and impressions, honouring exclusions", async () => {
    await setTargets([
      { keyword: "valves", targetUrl: "openseo.so/valves" },
      { keyword: "pipe", targetUrl: "openseo.so/pipe" },
      { keyword: "gaskets", targetUrl: "openseo.so/gaskets" },
      { keyword: "flanges", targetUrl: "openseo.so/flanges" },
      { keyword: "seals", targetUrl: "openseo.so/seals" },
    ]);
    await ExclusionService.updateExclusions(
      "project",
      { add: [{ pattern: "/search", mode: "contains" }] },
      "user",
    );
    mocks.querySearchAnalytics.mockResolvedValue([
      // URL variants of the target add up, position weighted by impressions.
      gscRow("valves", "/valves/", 60, 4),
      gscRow("valves", "/valves?utm_source=feed", 20, 8),
      gscRow("valves", "/blog/valves", 10),
      gscRow("valves", "/search?q=valves", 10),
      // Under 10% of the keyword's impressions.
      gscRow("pipe", "/pipe", 200),
      gscRow("pipe", "/pipe-guide", 19),
      // 31% of impressions, but fewer than 10.
      gscRow("gaskets", "/gaskets", 20),
      gscRow("gaskets", "/blog/gaskets", 9),
      gscRow("flanges", "/blog/flanges", 30),
    ]);

    const result = await GscTargetCheckService.checkGscTargets(project);

    if (!result.ok) throw new Error(result.message);
    const byKeyword = new Map(result.keywords.map((k) => [k.keyword, k]));
    expect(byKeyword.get("valves")).toMatchObject({
      status: "competing",
      impressions: 100,
      targetPage: { impressions: 80, share: 0.8, position: 5 },
      competingPages: [
        { url: "https://openseo.so/blog/valves", impressions: 10 },
      ],
    });
    expect(byKeyword.get("pipe")?.status).toBe("on_target");
    expect(byKeyword.get("gaskets")?.status).toBe("on_target");
    expect(byKeyword.get("flanges")).toMatchObject({
      status: "target_absent",
      topOtherPage: { url: "https://openseo.so/blog/flanges" },
    });
    expect(byKeyword.get("seals")?.status).toBe("no_data");
  });

  it("matches keywords literally in the query regex", async () => {
    await setTargets([
      { keyword: "c++ (1/2) valves", targetUrl: "openseo.so/v" },
    ]);

    await GscTargetCheckService.checkGscTargets(project);

    expect(mocks.querySearchAnalytics).toHaveBeenCalledWith(
      "sc-domain:openseo.so",
      expect.objectContaining({
        dimensions: ["query", "page"],
        dimensionFilterGroups: [
          {
            groupType: "and",
            filters: [
              {
                dimension: "query",
                operator: "includingRegex",
                expression: String.raw`^(?:c\+\+ \(1/2\) valves)$`,
              },
            ],
          },
        ],
      }),
    );
  });

  it("reports a missing connection instead of failing", async () => {
    mocks.getByProjectId.mockResolvedValue(null);

    const result = await GscTargetCheckService.checkGscTargets(project);

    expect(result).toMatchObject({ ok: false, reason: "not_connected" });
  });
});

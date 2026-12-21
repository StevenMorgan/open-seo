import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CheckpointService } from "./CheckpointService";
import { KeywordTargetService } from "./KeywordTargetService";
import { CheckpointComparisonService } from "./checkpointComparison";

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

beforeEach(async () => {
  await testDb.seedProject();
  mocks.getByProjectId.mockResolvedValue({
    siteUrl: "sc-domain:openseo.so",
    connectedByUserId: "user",
    gscAccountId: null,
  });
  mocks.querySearchAnalytics.mockResolvedValue([]);
  // Search Console's data ends three days back: 1 December.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-04T12:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("comparison around a checkpoint", () => {
  it("shortens the before window to match an after window cut short by Search Console's lag", async () => {
    await KeywordTargetService.setTargets(
      project,
      { set: [{ keyword: "valves", targetUrl: "openseo.so/valves" }] },
      "user",
    );
    const { checkpoint } = await CheckpointService.saveCheckpoint(
      project,
      { date: "2026-11-18", label: "Relaunch" },
      "user",
    );

    const comparison =
      await CheckpointComparisonService.compareAroundCheckpoint(project, {
        checkpointId: checkpoint.id,
        source: "gsc",
        windowDays: 28,
      });

    expect(comparison.gsc).toMatchObject({
      ok: true,
      days: 14,
      shortenedByLag: true,
      note: "Search Console's data lag cut the after window short, so both windows are 14 days instead of the requested 28.",
      before: { startDate: "2026-11-04", endDate: "2026-11-17" },
      after: { startDate: "2026-11-18", endDate: "2026-12-01" },
    });
  });

  it("keeps the full window and adds no note when Search Console covers it", async () => {
    await KeywordTargetService.setTargets(
      project,
      { set: [{ keyword: "valves", targetUrl: "openseo.so/valves" }] },
      "user",
    );
    const { checkpoint } = await CheckpointService.saveCheckpoint(
      project,
      { date: "2026-10-01", label: "Earlier change" },
      "user",
    );

    const comparison =
      await CheckpointComparisonService.compareAroundCheckpoint(project, {
        checkpointId: checkpoint.id,
        source: "gsc",
        windowDays: 28,
      });

    expect(comparison.gsc).toMatchObject({
      ok: true,
      days: 28,
      shortenedByLag: false,
      before: { startDate: "2026-09-03", endDate: "2026-09-30" },
      after: { startDate: "2026-10-01", endDate: "2026-10-28" },
    });
    expect(comparison.gsc).not.toHaveProperty("note");
  });
});

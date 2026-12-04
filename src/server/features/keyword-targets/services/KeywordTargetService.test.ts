import { beforeEach, describe, expect, it, vi } from "vitest";
import { KeywordTargetService } from "./KeywordTargetService";

// Real SQLite with every production migration, so the upsert conflict
// clauses, primary-flag CASE and move UPDATE run as generated SQL.
const { testDb } = await vi.hoisted(async () => {
  const { createAiVisibilityTestDb } =
    await import("@/server/features/ai-visibility/aiVisibilityTestDb");
  return { testDb: await createAiVisibilityTestDb() };
});
vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));
vi.mock("@/db", () => ({ db: testDb.db }));
vi.mock("@/db/runBatch", () => ({ runBatch: testDb.runBatch }));

const project = {
  id: "project",
  domain: "openseo.so",
  locationCode: 2826,
  languageCode: "en",
};

async function storedTargets() {
  const { targets } = await KeywordTargetService.listTargets(project);
  return targets.map(({ keyword, url, isPrimary, notes }) => ({
    keyword,
    url,
    isPrimary,
    notes,
  }));
}

beforeEach(async () => {
  await testDb.seedProject();
});

describe("keyword target service", () => {
  it("saves on-domain rows, www-insensitive, and rejects the rest without failing the batch", async () => {
    const result = await KeywordTargetService.setTargets(
      project,
      {
        set: [
          {
            keyword: "  Ball Valves ",
            targetUrl: "WWW.OpenSEO.so/valves/?utm_source=x#top",
          },
          { keyword: "gate valves", targetUrl: "https://example.com/gate" },
        ],
      },
      "user",
    );

    expect(result).toMatchObject({
      set: 1,
      rejected: [
        {
          keyword: "gate valves",
          reason: "Not on the project's domain (openseo.so).",
        },
      ],
    });
    expect(await storedTargets()).toEqual([
      {
        keyword: "ball valves",
        url: "https://www.openseo.so/valves/",
        isPrimary: false,
        notes: null,
      },
    ]);
  });

  it("keeps one primary per page and drops the flag when a keyword changes page", async () => {
    await KeywordTargetService.setTargets(
      project,
      {
        set: [
          {
            keyword: "valves",
            targetUrl: "openseo.so/valves",
            isPrimary: true,
          },
          { keyword: "brass valves", targetUrl: "openseo.so/valves" },
        ],
      },
      "user",
    );
    await KeywordTargetService.setTargets(
      project,
      {
        set: [
          // A trailing slash is the same page, so the stored flag survives.
          { keyword: "valves", targetUrl: "openseo.so/valves/", notes: "kept" },
          {
            keyword: "brass valves",
            targetUrl: "openseo.so/valves",
            isPrimary: true,
          },
        ],
      },
      "user",
    );
    expect(await storedTargets()).toEqual([
      expect.objectContaining({ keyword: "brass valves", isPrimary: true }),
      expect.objectContaining({
        keyword: "valves",
        isPrimary: false,
        notes: "kept",
      }),
    ]);

    await KeywordTargetService.setTargets(
      project,
      { set: [{ keyword: "brass valves", targetUrl: "openseo.so/brass" }] },
      "user",
    );
    expect(await storedTargets()).toContainEqual(
      expect.objectContaining({ keyword: "brass valves", isPrimary: false }),
    );
  });

  it("moves every keyword on a page to its replacement in one step", async () => {
    await KeywordTargetService.setTargets(
      project,
      {
        set: [
          { keyword: "valves", targetUrl: "openseo.so/old", isPrimary: true },
          { keyword: "brass valves", targetUrl: "openseo.so/old/" },
          { keyword: "pipe", targetUrl: "openseo.so/new", isPrimary: true },
        ],
      },
      "user",
    );

    const result = await KeywordTargetService.setTargets(
      project,
      {
        move: {
          fromUrl: "https://www.openseo.so/old?gclid=1",
          toUrl: "openseo.so/new",
        },
      },
      "mcp",
    );

    expect(result.moved).toBe(2);
    // The destination keeps its own primary keyword.
    expect(await storedTargets()).toEqual([
      expect.objectContaining({
        keyword: "brass valves",
        url: "https://openseo.so/new",
        isPrimary: false,
      }),
      expect.objectContaining({ keyword: "pipe", isPrimary: true }),
      expect.objectContaining({
        keyword: "valves",
        url: "https://openseo.so/new",
        isPrimary: false,
      }),
    ]);
  });

  it("clears targets only in the requested market", async () => {
    const us = { locationCode: 2840, languageCode: "en" };
    await KeywordTargetService.setTargets(
      project,
      { set: [{ keyword: "valves", targetUrl: "openseo.so/valves" }] },
      "user",
    );
    await KeywordTargetService.setTargets(
      project,
      { ...us, set: [{ keyword: "valves", targetUrl: "openseo.so/us" }] },
      "user",
    );

    const result = await KeywordTargetService.setTargets(
      project,
      { clear: ["Valves"] },
      "user",
    );

    expect(result.cleared).toBe(1);
    expect(await storedTargets()).toEqual([]);
    expect(
      (await KeywordTargetService.listTargets(project, us)).targets,
    ).toHaveLength(1);
  });
});

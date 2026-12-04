import { describe, expect, it } from "vitest";
import { parseKeywordImport } from "./keywordImport";

describe("parseKeywordImport", () => {
  it("reads a plain list, skipping a header and repeats", () => {
    expect(
      parseKeywordImport("keyword\nBall valves\nball valves\n\ngate valves\n"),
    ).toEqual({ keywords: ["Ball valves", "gate valves"], targets: [] });
  });

  it("reads target_url and primary columns from an export", () => {
    const csv = [
      "Keyword,Volume,target_url,primary",
      '"valves, brass",10,https://example.com/brass,yes',
      "gate valves,20,https://example.com/gate,no",
      "check valves,30,,",
    ].join("\n");
    expect(parseKeywordImport(csv)).toEqual({
      keywords: ["valves, brass", "gate valves", "check valves"],
      targets: [
        {
          keyword: "valves, brass",
          targetUrl: "https://example.com/brass",
          isPrimary: true,
        },
        {
          keyword: "gate valves",
          targetUrl: "https://example.com/gate",
          isPrimary: false,
        },
      ],
    });
  });
});

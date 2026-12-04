import { describe, expect, it } from "vitest";
import { cleanTargetUrl, urlKey } from "./targetUrls";

describe("target URL key", () => {
  it.each([
    ["trailing slash", "https://acme.com/valves/", "https://acme.com/valves"],
    ["www and http", "http://www.ACME.com/valves", "https://acme.com/valves"],
    [
      "tracking parameters and fragment",
      "https://acme.com/valves?utm_source=x&gclid=1#specs",
      "https://acme.com/valves",
    ],
    ["query order", "https://acme.com/v?b=2&a=1", "https://acme.com/v?a=1&b=2"],
    ["no scheme", "acme.com/valves", "https://acme.com/valves/"],
  ])("treats %s as the same page", (_, a, b) => {
    expect(urlKey(a)).toBe(urlKey(b));
  });

  it("keeps the root's slash and real path differences", () => {
    expect(urlKey("https://www.acme.com")).toBe("https://acme.com/");
    expect(urlKey("https://acme.com/valves")).not.toBe(
      urlKey("https://acme.com/valves/brass"),
    );
    expect(urlKey("https://acme.com/v?size=1")).not.toBe(
      urlKey("https://acme.com/v?size=2"),
    );
  });
});

describe("cleaned target URL", () => {
  it("stores https with a lowercase host and no fragment or tracking parameters, keeping www and the slash", () => {
    expect(
      cleanTargetUrl("http://WWW.Acme.com/Valves/?fbclid=1&size=2#top"),
    ).toBe("https://www.acme.com/Valves/?size=2");
  });

  it("rejects what isn't a web page URL", () => {
    expect(cleanTargetUrl("mailto:sales@acme.com")).toBeNull();
    expect(cleanTargetUrl("not a url")).toBeNull();
  });
});

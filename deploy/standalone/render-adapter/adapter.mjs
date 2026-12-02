// Render adapter: answers OpenSEO's Context.dev HTML-scrape call with Firecrawl.
//
// Docker installs have no browser, so site audits render JavaScript through
// Context.dev's API. CONTEXT_API_BASE_URL points that call at this service
// (compose.firecrawl.yaml sets it), which speaks the same contract and fetches
// the rendered page from Firecrawl instead.
//
// Contract OpenSEO relies on (src/server/lib/audit/rendered-page.ts):
//   GET /v1/web/scrape/html?url=...&waitForMs=...&timeoutOpts[milliseconds]=...
//   Authorization: Bearer <CONTEXT_API_KEY>
//   200 { success: true, type: "html", html, metadata: { finalUrl },
//         finalDOMState: "loaded", key_metadata: { credits_consumed } }
//   Any non-2xx is a failed render; key_metadata is read on errors too.
import http from "node:http";
import { timingSafeEqual } from "node:crypto";

// OpenSEO keeps the first 1 MiB of a rendered page and refuses a response over
// 8 MiB before parsing it. Characters, not bytes: the JSON stays under 8 MiB.
const MAX_HTML_CHARS = 1_048_576;

const clamp = (value, min, max, fallback) => {
  const n = value === null || value === "" ? NaN : Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

function send(res, status, body) {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json",
    "content-length": Buffer.byteLength(json),
  });
  res.end(json);
}

export function createAdapter({
  token,
  firecrawlKey,
  firecrawlUrl = "https://api.firecrawl.dev/v2/scrape",
  maxConcurrency = 10,
  log = (line) => console.log(line),
}) {
  if (!token || !firecrawlKey)
    throw new Error("token and firecrawlKey are required");
  const expected = Buffer.from(`Bearer ${token}`);
  const authorised = (header) => {
    const given = Buffer.from(header || "");
    return given.length === expected.length && timingSafeEqual(given, expected);
  };

  // A small semaphore keeps us inside the Firecrawl plan's concurrency.
  let active = 0;
  const waiting = [];
  async function withSlot(fn) {
    if (active < maxConcurrency) active += 1;
    // A finishing render hands its slot straight to the next one waiting.
    else await new Promise((resolve) => waiting.push(resolve));
    try {
      return await fn();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active -= 1;
    }
  }

  async function render(target, waitFor, timeout) {
    const response = await fetch(firecrawlUrl, {
      method: "POST",
      headers: {
        authorization: `Bearer ${firecrawlKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        url: target,
        formats: ["rawHtml"],
        onlyMainContent: false,
        waitFor,
        timeout,
        maxAge: 0,
        storeInCache: false,
        proxy: "auto",
        parsers: [],
      }),
      signal: AbortSignal.timeout(timeout + 5_000),
    });
    let json = {};
    try {
      json = await response.json();
    } catch {
      // Non-JSON error body: a failed render below.
    }
    const meta = json?.data?.metadata ?? {};
    const credits = Number.isFinite(meta.creditsUsed)
      ? meta.creditsUsed
      : response.ok
        ? 1
        : 0;
    const html = json?.data?.rawHtml;
    const status = Number(meta.statusCode);
    if (
      !response.ok ||
      json?.success !== true ||
      typeof html !== "string" ||
      !html.trim()
    ) {
      return { ok: false, credits, reason: `firecrawl ${response.status}` };
    }
    // Context returns only pages that loaded; an origin error is a failed render.
    if (Number.isFinite(status) && status >= 400) {
      return { ok: false, credits, reason: `origin ${status}` };
    }
    return {
      ok: true,
      credits,
      html: html.length > MAX_HTML_CHARS ? html.slice(0, MAX_HTML_CHARS) : html,
      finalUrl: meta.url || meta.sourceURL || target,
    };
  }

  return http.createServer(async (req, res) => {
    const started = Date.now();
    const { pathname, searchParams } = new URL(req.url, "http://adapter");
    if (req.method === "GET" && pathname === "/health")
      return send(res, 200, { ok: true });
    if (req.method !== "GET" || pathname !== "/v1/web/scrape/html") {
      return send(res, 404, { success: false, error: "not found" });
    }
    if (!authorised(req.headers.authorization)) {
      return send(res, 401, { success: false, error: "unauthorised" });
    }

    let target;
    try {
      target = new URL(searchParams.get("url") || "");
      if (!["http:", "https:"].includes(target.protocol))
        throw new Error("scheme");
    } catch {
      return send(res, 400, {
        success: false,
        error: "url must be http(s)",
        key_metadata: { credits_consumed: 0 },
      });
    }
    const waitFor = clamp(searchParams.get("waitForMs"), 0, 10_000, 1_000);
    const timeout = clamp(
      searchParams.get("timeoutOpts[milliseconds]"),
      5_000,
      60_000,
      30_000,
    );

    let result;
    try {
      result = await withSlot(() => render(target.href, waitFor, timeout));
    } catch (error) {
      result = {
        ok: false,
        credits: 0,
        reason: error?.name === "TimeoutError" ? "timeout" : "fetch failed",
      };
    }
    // One line per render: host only, never the page or a key.
    log(
      JSON.stringify({
        host: target.host,
        ok: result.ok,
        reason: result.reason,
        credits: result.credits,
        ms: Date.now() - started,
      }),
    );
    if (!result.ok) {
      return send(res, 502, {
        success: false,
        error: "render failed",
        key_metadata: { credits_consumed: result.credits },
      });
    }
    send(res, 200, {
      success: true,
      type: "html",
      html: result.html,
      metadata: { finalUrl: result.finalUrl },
      finalDOMState: "loaded",
      key_metadata: { credits_consumed: result.credits },
    });
  });
}

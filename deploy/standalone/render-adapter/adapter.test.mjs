// node --test deploy/standalone/render-adapter/adapter.test.mjs
// Runs the adapter against a fake Firecrawl and checks the Context.dev
// contract OpenSEO parses (see adapter.mjs).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createAdapter } from "./adapter.mjs";

let firecrawlReply; // (body) => [status, json]
let lastFirecrawlBody;
const firecrawl = http.createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  lastFirecrawlBody = JSON.parse(raw);
  const [status, json] = firecrawlReply(lastFirecrawlBody);
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(json));
});

let adapter;
let base;
before(async () => {
  await new Promise((r) => firecrawl.listen(0, r));
  adapter = createAdapter({
    token: "t0ken",
    firecrawlKey: "fc-test",
    firecrawlUrl: `http://127.0.0.1:${firecrawl.address().port}/v2/scrape`,
    log: () => {},
  });
  await new Promise((r) => adapter.listen(0, r));
  base = `http://127.0.0.1:${adapter.address().port}`;
});
after(() => {
  adapter.close();
  firecrawl.close();
});

const scrape = (url, auth = "Bearer t0ken") =>
  fetch(
    `${base}/v1/web/scrape/html?${new URLSearchParams({ url, waitForMs: "1000", "timeoutOpts[milliseconds]": "30000" })}`,
    {
      headers: auth ? { authorization: auth } : {},
    },
  );

test("returns rendered HTML in Context's shape", async () => {
  firecrawlReply = () => [
    200,
    {
      success: true,
      data: {
        rawHtml: "<html><body>hi</body></html>",
        metadata: {
          url: "https://example.com/a",
          statusCode: 200,
          creditsUsed: 1,
        },
      },
    },
  ];
  const res = await scrape("https://example.com/a");
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {
    success: true,
    type: "html",
    html: "<html><body>hi</body></html>",
    metadata: { finalUrl: "https://example.com/a" },
    finalDOMState: "loaded",
    key_metadata: { credits_consumed: 1 },
  });
  assert.equal(lastFirecrawlBody.url, "https://example.com/a");
  assert.deepEqual(lastFirecrawlBody.formats, ["rawHtml"]);
  assert.equal(lastFirecrawlBody.maxAge, 0);
});

test("an origin error is a failed render that still reports the credit", async () => {
  firecrawlReply = () => [
    200,
    {
      success: true,
      data: {
        rawHtml: "<html>Not found</html>",
        metadata: {
          url: "https://example.com/x",
          statusCode: 404,
          creditsUsed: 1,
        },
      },
    },
  ];
  const res = await scrape("https://example.com/x");
  assert.equal(res.status, 502);
  assert.deepEqual((await res.json()).key_metadata, { credits_consumed: 1 });
});

test("a Firecrawl failure is a failed render", async () => {
  firecrawlReply = () => [500, { success: false, error: "boom" }];
  const res = await scrape("https://example.com/y");
  assert.equal(res.status, 502);
  assert.equal((await res.json()).success, false);
});

test("rejects a wrong token without calling Firecrawl", async () => {
  lastFirecrawlBody = undefined;
  const res = await scrape("https://example.com/z", "Bearer nope");
  assert.equal(res.status, 401);
  assert.equal(lastFirecrawlBody, undefined);
});

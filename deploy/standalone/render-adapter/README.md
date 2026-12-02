# Firecrawl rendering for Docker installs

Docker installs have no browser, so the site audit **Render JavaScript** option renders pages through
[Context.dev](https://www.context.dev). This adapter lets a Docker install use
[Firecrawl](https://www.firecrawl.dev) instead: it answers Context's HTML scrape request and fetches the
rendered page from Firecrawl's `/v2/scrape` (no cache, automatic proxies).

It is a small Node service with no dependencies. It runs on the OpenSEO image, accepts only the
`CONTEXT_API_KEY` OpenSEO sends, caps concurrent renders (10 by default), and logs one line per render:
host, outcome, credits and time, never page content or keys.

## Turn it on

1. In `deploy/standalone/.env`, set:

   ```sh
   FIRECRAWL_API_KEY=fc-...
   # Any long random value; OpenSEO sends it to the adapter as its token.
   CONTEXT_API_KEY=<output of: openssl rand -hex 32>
   # Optional: concurrent renders, within your Firecrawl plan's limit.
   RENDER_MAX_CONCURRENCY=10
   ```

2. From the repository root, add the Firecrawl file to the stack and apply:

   ```sh
   export COMPOSE_FILE=deploy/standalone/compose.yaml:deploy/standalone/compose.firecrawl.yaml
   docker compose up -d --force-recreate init web crawl-gateway render-adapter
   ```

   `compose.firecrawl.yaml` sets `CONTEXT_API_BASE_URL=http://render-adapter:8787` for you. Keep
   `COMPOSE_FILE` set for later updates.

3. Start a small site audit with **Render JavaScript** on, and watch renders with
   `docker compose logs -f render-adapter`.

A page Firecrawl can't load, or whose site answers with an error status, is a failed render, as with
Context. Each rendered page uses one Firecrawl credit, so a 1,000-page rendered audit uses 1,000 credits.

To turn it off, set `COMPOSE_FILE` back to `deploy/standalone/compose.yaml`, remove `CONTEXT_API_KEY`
(or set your real Context key), and run `docker compose up -d --remove-orphans --force-recreate init web
crawl-gateway`.

## Tests

```sh
node --test deploy/standalone/render-adapter/adapter.test.mjs
```

They run the adapter against a fake Firecrawl and check the response OpenSEO parses.

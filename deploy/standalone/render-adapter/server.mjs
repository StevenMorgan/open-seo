// Entry point: reads the environment and serves the adapter (adapter.mjs).
// ADAPTER_TOKEN must equal the CONTEXT_API_KEY OpenSEO is configured with.
import { createAdapter } from "./adapter.mjs";

const port = Number(process.env.PORT || 8787);
const server = createAdapter({
  token: process.env.ADAPTER_TOKEN,
  firecrawlKey: process.env.FIRECRAWL_API_KEY,
  firecrawlUrl: process.env.FIRECRAWL_URL || undefined,
  maxConcurrency: Number(process.env.MAX_CONCURRENCY || 10),
});
server.listen(port, () => console.log(`render adapter listening on :${port}`));
for (const signal of ["SIGTERM", "SIGINT"])
  process.on(signal, () => server.close(() => process.exit(0)));

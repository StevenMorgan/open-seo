import { GscConnectionRepository } from "@/server/features/gsc/repositories/GscConnectionRepository";
import {
  resolveDateRange,
  type GscDateRange,
} from "@/server/features/gsc/searchAnalytics";
import { urlKey } from "@/server/features/keyword-targets/targetUrls";
import { AppError } from "@/server/lib/errors";
import {
  createGscClient,
  type GscSearchAnalyticsRequest,
} from "@/server/lib/gscClient";
import {
  GSC_API_DISABLED_MESSAGE,
  GscApiError,
  GscTokenError,
} from "@/server/lib/gscErrors";

// Live Search Console reads for the keyword target checks: the project's
// connection, paginated queries, and per-page aggregation by URL key. Nothing
// from Search Console is stored.

const ROW_LIMIT = 25_000;
const MAX_PAGES_PER_REQUEST = 4;

export type GscWindow = { startDate: string; endDate: string };

export type GscUnavailable = {
  ok: false;
  reason: "not_connected" | "reconnect_required" | "api_error";
  message: string;
};

export type PageMetrics = {
  url: string;
  clicks: number;
  impressions: number;
  share: number;
  position: number | null;
};

export type GscRow = {
  keys: string[];
  clicks: number;
  impressions: number;
  position: number;
};

/** Resolve a window the way the Search Console tools do. */
export function resolveGscWindow(input: {
  dateRange?: GscDateRange;
  startDate?: string;
  endDate?: string;
}): GscWindow {
  if (Boolean(input.startDate) !== Boolean(input.endDate)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Provide both startDate and endDate, or neither (use dateRange instead).",
    );
  }
  return resolveDateRange(input);
}

export function toUnavailable(error: unknown): GscUnavailable {
  if (error instanceof GscTokenError) {
    return {
      ok: false,
      reason: "reconnect_required",
      message:
        "The Search Console connection has expired or was revoked. Reconnect it to continue.",
    };
  }
  if (error instanceof GscApiError) {
    return {
      ok: false,
      reason: "api_error",
      message: error.apiDisabled ? GSC_API_DISABLED_MESSAGE : error.message,
    };
  }
  throw error;
}

export const NOT_CONNECTED: GscUnavailable = {
  ok: false,
  reason: "not_connected",
  message:
    "Search Console is not connected for this project, so only the Rank Tracking check is available.",
};

export type GscQuery = (body: GscSearchAnalyticsRequest) => Promise<GscRow[]>;

/** A paginating query function for the project's connected property. */
export async function connectGsc(
  projectId: string,
): Promise<{ siteUrl: string; query: GscQuery } | null> {
  const connection = await GscConnectionRepository.getByProjectId(projectId);
  if (!connection) return null;
  const client = createGscClient({
    userId: connection.connectedByUserId,
    gscAccountId: connection.gscAccountId ?? undefined,
  });
  const query: GscQuery = async (body) => {
    const rows: GscRow[] = [];
    for (let page = 0; page < MAX_PAGES_PER_REQUEST; page++) {
      const batch = await client.querySearchAnalytics(connection.siteUrl, {
        ...body,
        rowLimit: ROW_LIMIT,
        startRow: page * ROW_LIMIT,
      });
      for (const row of batch) {
        rows.push({
          keys: row.keys ?? [],
          clicks: row.clicks,
          impressions: row.impressions,
          position: row.position,
        });
      }
      if (batch.length < ROW_LIMIT) break;
    }
    return rows;
  };
  return { siteUrl: connection.siteUrl, query };
}

export function aggregateByPage(rows: { page: string; row: GscRow }[]) {
  const pages = new Map<
    string,
    { url: string; clicks: number; impressions: number; weighted: number }
  >();
  for (const { page, row } of rows) {
    const key = urlKey(page);
    const entry = pages.get(key) ?? {
      url: page,
      clicks: 0,
      impressions: 0,
      weighted: 0,
    };
    entry.clicks += row.clicks;
    entry.impressions += row.impressions;
    entry.weighted += row.position * row.impressions;
    pages.set(key, entry);
  }
  return pages;
}

export function weightedPosition(entry: {
  impressions: number;
  weighted: number;
}) {
  return entry.impressions > 0
    ? Math.round((entry.weighted / entry.impressions) * 10) / 10
    : null;
}

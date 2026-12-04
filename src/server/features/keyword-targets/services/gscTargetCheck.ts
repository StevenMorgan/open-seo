import { sortBy } from "remeda";
import { KeywordTargetRepository } from "@/server/features/keyword-targets/repositories/KeywordTargetRepository";
import type { GscDateRange } from "@/server/features/gsc/searchAnalytics";
import {
  resolveTargetMarket,
  toTargetView,
  type KeywordTargetView,
  type Market,
  type TargetProject,
} from "@/server/features/keyword-targets/services/KeywordTargetService";
import {
  buildExclusionMatcher,
  ExclusionService,
} from "@/server/features/keyword-targets/services/ExclusionService";
import {
  aggregateByPage,
  connectGsc,
  NOT_CONNECTED,
  resolveGscWindow,
  toUnavailable,
  weightedPosition,
  type GscQuery,
  type GscRow,
  type GscUnavailable,
  type GscWindow,
  type PageMetrics,
} from "@/server/features/keyword-targets/services/gscQuery";
import { normalizeKeyword } from "@/server/features/keywords/services/research/helpers";

// The Search Console check: for each target keyword, which of the site's pages
// earned its impressions in a window. Read live from Google in a few batched
// requests; nothing is stored.

// A page competes with the target when it earns at least this share of the
// keyword's impressions, and at least this many. Fixed on purpose: a site with
// many near-duplicate URLs uses exclusions rather than tuning.
const COMPETING_SHARE = 0.1;
const COMPETING_MIN_IMPRESSIONS = 10;

// Google caps a regex filter expression's length; stay well under it.
const REGEX_MAX_CHARS = 3000;
// A Worker holds at most 6 outbound connections; leave room for the rest.
const REQUEST_CONCURRENCY = 3;

export type GscKeywordStatus =
  | "on_target"
  | "competing"
  | "target_absent"
  | "no_data";

export type GscKeywordCheck = {
  keyword: string;
  target: Pick<KeywordTargetView, "url" | "isPrimary" | "notes">;
  status: GscKeywordStatus;
  clicks: number;
  impressions: number;
  targetPage: Omit<PageMetrics, "url">;
  competingPages: PageMetrics[];
  /** The page with the most impressions when it isn't the target. */
  topOtherPage: PageMetrics | null;
};

function escapeRegex(value: string): string {
  return value.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
}

/** Anchored alternations of the keywords, each under Google's length cap. */
function keywordRegexBatches(keywords: string[]): string[] {
  const batches: string[] = [];
  let current: string[] = [];
  let length = 0;
  for (const keyword of keywords) {
    const escaped = escapeRegex(keyword);
    if (current.length > 0 && length + escaped.length + 1 > REGEX_MAX_CHARS) {
      batches.push(`^(?:${current.join("|")})$`);
      current = [];
      length = 0;
    }
    current.push(escaped);
    length += escaped.length + 1;
  }
  if (current.length > 0) batches.push(`^(?:${current.join("|")})$`);
  return batches;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker),
  );
  return results;
}

/** Sum rows that share a URL key; position is impression-weighted. */
function evaluateKeyword(
  target: KeywordTargetView,
  rows: { page: string; row: GscRow }[],
  isExcluded: (url: string) => boolean,
): GscKeywordCheck {
  const pages = aggregateByPage(rows);
  let clicks = 0;
  let impressions = 0;
  for (const page of pages.values()) {
    clicks += page.clicks;
    impressions += page.impressions;
  }
  const share = (value: number) =>
    impressions > 0 ? Math.round((value / impressions) * 1000) / 1000 : 0;
  const toMetrics = (entry: {
    url: string;
    clicks: number;
    impressions: number;
    weighted: number;
  }): PageMetrics => ({
    url: entry.url,
    clicks: entry.clicks,
    impressions: entry.impressions,
    share: share(entry.impressions),
    position: weightedPosition(entry),
  });

  const targetEntry = pages.get(target.targetKey);
  const others = sortBy(
    [...pages]
      .filter(([key]) => key !== target.targetKey)
      .map(([, entry]) => toMetrics(entry)),
    [(page) => page.impressions, "desc"],
  );
  const competingPages = others.filter(
    (page) =>
      !isExcluded(page.url) &&
      page.impressions >= COMPETING_MIN_IMPRESSIONS &&
      page.impressions / impressions >= COMPETING_SHARE,
  );
  const targetImpressions = targetEntry?.impressions ?? 0;
  const status: GscKeywordStatus =
    impressions === 0
      ? "no_data"
      : targetImpressions === 0
        ? "target_absent"
        : competingPages.length > 0
          ? "competing"
          : "on_target";

  return {
    keyword: target.keyword,
    target: {
      url: target.url,
      isPrimary: target.isPrimary,
      notes: target.notes,
    },
    status,
    clicks,
    impressions,
    targetPage: {
      clicks: targetEntry?.clicks ?? 0,
      impressions: targetImpressions,
      share: share(targetImpressions),
      position: targetEntry ? weightedPosition(targetEntry) : null,
    },
    competingPages,
    topOtherPage: others[0] ?? null,
  };
}

/** Evaluate these targets over one window with an already-connected query. */
async function evaluateTargets(
  query: GscQuery,
  targets: KeywordTargetView[],
  isExcluded: (url: string) => boolean,
  window: GscWindow,
): Promise<GscKeywordCheck[]> {
  const keywords = [...new Set(targets.map((target) => target.keyword))];
  const responses = await mapWithConcurrency(
    keywordRegexBatches(keywords),
    REQUEST_CONCURRENCY,
    (expression) =>
      query({
        ...window,
        dimensions: ["query", "page"],
        type: "web",
        dataState: "all",
        dimensionFilterGroups: [
          {
            groupType: "and",
            filters: [
              { dimension: "query", operator: "includingRegex", expression },
            ],
          },
        ],
      }),
  );
  const rowsByKeyword = new Map<string, { page: string; row: GscRow }[]>();
  for (const row of responses.flat()) {
    const [queryText, page] = row.keys;
    if (!queryText || !page) continue;
    const keyword = normalizeKeyword(queryText);
    const list = rowsByKeyword.get(keyword) ?? [];
    list.push({ page, row });
    rowsByKeyword.set(keyword, list);
  }
  return targets.map((target) =>
    evaluateKeyword(
      target,
      rowsByKeyword.get(target.keyword) ?? [],
      isExcluded,
    ),
  );
}

export type GscTargetCheck =
  | GscUnavailable
  | {
      ok: true;
      siteUrl: string;
      market: Market;
      startDate: string;
      endDate: string;
      thresholds: { competingShare: number; competingMinImpressions: number };
      keywords: GscKeywordCheck[];
      counts: Record<GscKeywordStatus, number>;
    };

function countStatuses(keywords: GscKeywordCheck[]) {
  const counts: Record<GscKeywordStatus, number> = {
    on_target: 0,
    competing: 0,
    target_absent: 0,
    no_data: 0,
  };
  for (const keyword of keywords) counts[keyword.status] += 1;
  return counts;
}

/**
 * Runs the check for a set of targets over several windows with one
 * connection, for the checkpoint comparison. Returns null per window when
 * there are no targets to check.
 */
async function checkTargetsOverWindows(
  projectId: string,
  targets: KeywordTargetView[],
  windows: GscWindow[],
): Promise<GscUnavailable | { ok: true; results: GscKeywordCheck[][] }> {
  const gsc = await connectGsc(projectId);
  if (!gsc) return NOT_CONNECTED;
  const isExcluded = buildExclusionMatcher(
    await ExclusionService.listExclusions(projectId),
  );
  try {
    const results = [];
    for (const window of windows) {
      results.push(
        targets.length > 0
          ? await evaluateTargets(gsc.query, targets, isExcluded, window)
          : [],
      );
    }
    return { ok: true, results };
  } catch (error) {
    return toUnavailable(error);
  }
}

/** The Search Console check for every target in a market. */
async function checkGscTargets(
  project: TargetProject,
  input: {
    locationCode?: number;
    languageCode?: string;
    dateRange?: GscDateRange;
    startDate?: string;
    endDate?: string;
  } = {},
): Promise<GscTargetCheck> {
  const market = resolveTargetMarket(project, input);
  const window = resolveGscWindow(input);
  const gsc = await connectGsc(project.id);
  if (!gsc) return NOT_CONNECTED;
  const [rows, exclusions] = await Promise.all([
    KeywordTargetRepository.listTargets(project.id, { market }),
    ExclusionService.listExclusions(project.id),
  ]);
  try {
    const keywords =
      rows.length > 0
        ? await evaluateTargets(
            gsc.query,
            rows.map(toTargetView),
            buildExclusionMatcher(exclusions),
            window,
          )
        : [];
    return {
      ok: true,
      siteUrl: gsc.siteUrl,
      market,
      ...window,
      thresholds: {
        competingShare: COMPETING_SHARE,
        competingMinImpressions: COMPETING_MIN_IMPRESSIONS,
      },
      keywords,
      counts: countStatuses(keywords),
    };
  } catch (error) {
    return toUnavailable(error);
  }
}

export const GscTargetCheckService = {
  checkGscTargets,
  checkTargetsOverWindows,
} as const;

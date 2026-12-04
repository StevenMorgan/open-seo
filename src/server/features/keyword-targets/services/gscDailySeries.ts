import { sortBy } from "remeda";
import type { GscDateRange } from "@/server/features/gsc/searchAnalytics";
import {
  KeywordTargetService,
  resolveTargetMarket,
  type KeywordTargetView,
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
  type GscRow,
  type GscUnavailable,
  type PageMetrics,
} from "@/server/features/keyword-targets/services/gscQuery";
import { normalizeKeyword } from "@/server/features/keywords/services/research/helpers";
import { AppError } from "@/server/lib/errors";

// One keyword's day-by-day position on its target page, and whether another
// page beat it that day. One Search Console request, read live.

export type KeywordDailySeries =
  | GscUnavailable
  | {
      ok: true;
      keyword: string;
      target: Pick<KeywordTargetView, "url" | "isPrimary" | "notes">;
      startDate: string;
      endDate: string;
      days: {
        date: string;
        target: Omit<PageMetrics, "url" | "share"> | null;
        bestOtherPage: Omit<PageMetrics, "share"> | null;
        /** Another (non-excluded) page ranked above the target that day, or
         *  appeared while the target didn't. */
        otherPageAhead: boolean;
      }[];
    };

/** One keyword's day-by-day position on its target page. */
async function getKeywordDailySeries(
  project: TargetProject,
  input: {
    keyword: string;
    locationCode?: number;
    languageCode?: string;
    dateRange?: GscDateRange;
    startDate?: string;
    endDate?: string;
  },
): Promise<KeywordDailySeries> {
  const market = resolveTargetMarket(project, input);
  const keyword = normalizeKeyword(input.keyword);
  const target = (
    await KeywordTargetService.targetsByKeyword(project.id, market, [keyword])
  ).get(keyword);
  if (!target) {
    throw new AppError(
      "NOT_FOUND",
      "This keyword has no target page in this market.",
    );
  }
  const window = resolveGscWindow(input);
  const gsc = await connectGsc(project.id);
  if (!gsc) return NOT_CONNECTED;
  const isExcluded = buildExclusionMatcher(
    await ExclusionService.listExclusions(project.id),
  );
  let rows: GscRow[];
  try {
    rows = await gsc.query({
      ...window,
      dimensions: ["date", "page"],
      type: "web",
      dataState: "all",
      dimensionFilterGroups: [
        {
          groupType: "and",
          filters: [
            { dimension: "query", operator: "equals", expression: keyword },
          ],
        },
      ],
    });
  } catch (error) {
    return toUnavailable(error);
  }

  const byDate = new Map<string, { page: string; row: GscRow }[]>();
  for (const row of rows) {
    const [date, page] = row.keys;
    if (!date || !page) continue;
    const list = byDate.get(date) ?? [];
    list.push({ page, row });
    byDate.set(date, list);
  }
  const days = sortBy([...byDate.keys()], (date) => date).map((date) => {
    const pages = aggregateByPage(byDate.get(date) ?? []);
    const targetEntry = pages.get(target.targetKey);
    const others = [...pages]
      .filter(
        ([key, entry]) => key !== target.targetKey && !isExcluded(entry.url),
      )
      .map(([, entry]) => ({
        url: entry.url,
        clicks: entry.clicks,
        impressions: entry.impressions,
        position: weightedPosition(entry),
      }));
    const best = sortBy(others, (page) => page.position ?? Infinity)[0];
    const targetPosition = targetEntry ? weightedPosition(targetEntry) : null;
    return {
      date,
      target: targetEntry
        ? {
            clicks: targetEntry.clicks,
            impressions: targetEntry.impressions,
            position: targetPosition,
          }
        : null,
      bestOtherPage: best ?? null,
      otherPageAhead: Boolean(
        best &&
        (targetPosition === null ||
          (best.position !== null && best.position < targetPosition)),
      ),
    };
  });

  return {
    ok: true,
    keyword,
    target: {
      url: target.targetUrl,
      isPrimary: target.isPrimary,
      notes: target.notes,
    },
    ...window,
    days,
  };
}

export const GscDailySeriesService = {
  getKeywordDailySeries,
} as const;

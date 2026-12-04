import { sort } from "remeda";
import type {
  getKeywordTargetGscCheck,
  getKeywordTargetRankCheck,
  getKeywordTargets,
} from "@/serverFunctions/keywordTargets";
import type { TargetMarket } from "./keywordTargetQueries";

export type TargetsData = Awaited<ReturnType<typeof getKeywordTargets>>;
export type TargetPage = TargetsData["pages"][number];
export type KeywordTarget = TargetPage["keywords"][number];
export type GscCheck = Awaited<ReturnType<typeof getKeywordTargetGscCheck>>;
export type GscKeywordCheck = Extract<
  GscCheck,
  { ok: true }
>["keywords"][number];
export type RankCheck = Awaited<ReturnType<typeof getKeywordTargetRankCheck>>;
export type RankCheckRow = RankCheck["trackers"][number]["rows"][number];
export type Device = "desktop" | "mobile";

export type TargetGridRow =
  | {
      kind: "page";
      id: string;
      page: TargetPage;
      /** Keywords on this page whose Search Console check needs a look. */
      issues: number;
    }
  | {
      kind: "keyword";
      id: string;
      page: TargetPage;
      target: KeywordTarget;
      gsc: GscKeywordCheck | null;
      rank: RankCheckRow | null;
    };

const ISSUE = new Set(["competing", "target_absent"]);

/** Trackers in the targets' market: their checks describe these targets. */
export function marketTrackers(
  rank: RankCheck | undefined,
  market: TargetMarket | undefined,
) {
  if (!rank || !market) return [];
  return rank.trackers.filter(
    (tracker) =>
      tracker.locationCode === market.locationCode &&
      tracker.languageCode === market.languageCode,
  );
}

/** The devices any of those trackers check, for the table's columns. */
export function trackedDevices(
  trackers: ReturnType<typeof marketTrackers>,
): Device[] {
  const devices = new Set<Device>();
  for (const tracker of trackers) {
    if (tracker.devices !== "mobile") devices.add("desktop");
    if (tracker.devices !== "desktop") devices.add("mobile");
  }
  return (["desktop", "mobile"] as const).filter((device) =>
    devices.has(device),
  );
}

/**
 * Pages, each followed by its keywords: the primary keyword first, then by
 * Search Console impressions. A keyword tracked by several trackers in the
 * market shows the first tracker's check.
 */
export function buildTargetRows(
  data: TargetsData,
  gsc: GscCheck | undefined,
  trackers: ReturnType<typeof marketTrackers>,
): TargetGridRow[] {
  const gscByKeyword = new Map(
    gsc?.ok ? gsc.keywords.map((row) => [row.keyword, row]) : [],
  );
  const rankByKeyword = new Map<string, RankCheckRow>();
  for (const tracker of trackers) {
    for (const row of tracker.rows) {
      const key = row.keyword.toLowerCase();
      if (!rankByKeyword.has(key)) rankByKeyword.set(key, row);
    }
  }
  const rows: TargetGridRow[] = [];
  for (const page of data.pages) {
    const keywords = sort(
      page.keywords.map((target) => ({
        target,
        gsc: gscByKeyword.get(target.keyword) ?? null,
        rank: rankByKeyword.get(target.keyword) ?? null,
      })),
      (a, b) =>
        Number(b.target.isPrimary) - Number(a.target.isPrimary) ||
        (b.gsc?.impressions ?? 0) - (a.gsc?.impressions ?? 0) ||
        a.target.keyword.localeCompare(b.target.keyword),
    );
    rows.push({
      kind: "page",
      id: `page:${page.targetKey}`,
      page,
      issues: keywords.filter((row) => row.gsc && ISSUE.has(row.gsc.status))
        .length,
    });
    for (const row of keywords) {
      rows.push({
        kind: "keyword",
        id: `kw:${row.target.keyword}`,
        page,
        ...row,
      });
    }
  }
  return rows;
}

export function fmtShare(share: number | null | undefined) {
  return share == null ? "–" : `${Math.round(share * 100)}%`;
}

export function fmtPosition(position: number | null | undefined) {
  return position == null ? "–" : position.toFixed(1);
}

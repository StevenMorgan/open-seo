import { RankTrackingRepository } from "@/server/features/rank-tracking/repositories/RankTrackingRepository";
import { toRankTrackingTimestamp } from "@/server/features/rank-tracking/rankTrackingTimestamps";
import { resolveDateRange } from "@/server/features/gsc/searchAnalytics";
import { KeywordTargetRepository } from "@/server/features/keyword-targets/repositories/KeywordTargetRepository";
import {
  CheckpointService,
  type Checkpoint,
} from "@/server/features/keyword-targets/services/CheckpointService";
import {
  resolveTargetMarket,
  toTargetView,
  type KeywordTargetView,
  type Market,
  type TargetProject,
} from "@/server/features/keyword-targets/services/KeywordTargetService";
import {
  GscTargetCheckService,
  type GscKeywordCheck,
} from "@/server/features/keyword-targets/services/gscTargetCheck";
import type {
  GscUnavailable,
  GscWindow,
} from "@/server/features/keyword-targets/services/gscQuery";
import {
  rankDeviceStatus,
  type RankTargetStatus,
} from "@/server/features/keyword-targets/services/rankTargetCheck";
import { bareHost } from "@/server/features/keyword-targets/targetUrls";
import { normalizeKeyword } from "@/server/features/keywords/services/research/helpers";
import type { CheckSource } from "@/types/schemas/keywordTargets";

// "Around a checkpoint": the same window length before and after the day a
// change went live, for the keywords whose targets the checkpoint covers (all
// of them when it covers the whole project).

const DAY_MS = 24 * 60 * 60 * 1000;

function shiftDate(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

function round(value: number | null) {
  return value === null ? null : Math.round(value * 10) / 10;
}

type GscSide = Pick<GscKeywordCheck, "status" | "clicks" | "impressions"> & {
  position: number | null;
  targetClicks: number;
  targetImpressions: number;
};

function gscSide(check: GscKeywordCheck | undefined): GscSide | null {
  if (!check) return null;
  return {
    status: check.status,
    clicks: check.clicks,
    impressions: check.impressions,
    position: check.targetPage.position,
    targetClicks: check.targetPage.clicks,
    targetImpressions: check.targetPage.impressions,
  };
}

type GscComparison =
  | GscUnavailable
  | {
      ok: true;
      /** Days in each window. Less than the requested window when Search
       *  Console's lag cuts the after window short: the before window is
       *  shortened to match, so both sides cover the same number of days. */
      days: number;
      /** True when Search Console's lag shortened both windows below the
       *  requested length (days < windowDays). */
      shortenedByLag: boolean;
      /** Says why the windows are shorter than requested; only when
       *  shortenedByLag is true. */
      note?: string;
      before: GscWindow;
      /** Null when Search Console has no days after the checkpoint yet. */
      after: GscWindow | null;
      keywords: {
        keyword: string;
        targetUrl: string;
        before: GscSide | null;
        after: GscSide | null;
        /** after − before on the target page (not the keyword's totals); a
         *  negative position change is an improvement. */
        change: {
          position: number | null;
          targetClicks: number | null;
          targetImpressions: number | null;
        };
      }[];
    };

function daysInWindow(window: GscWindow): number {
  return (
    Math.round(
      (Date.parse(`${window.endDate}T00:00:00Z`) -
        Date.parse(`${window.startDate}T00:00:00Z`)) /
        DAY_MS,
    ) + 1
  );
}

function lagNote(days: number, windowDays: number): string {
  return `Search Console's data lag cut the after window short, so both windows are ${days} days instead of the requested ${windowDays}.`;
}

async function compareGsc(
  projectId: string,
  checkpointDate: string,
  windowDays: number,
  targets: KeywordTargetView[],
): Promise<GscComparison> {
  const lagEnd = resolveDateRange({}).endDate;
  const afterEnd = shiftDate(checkpointDate, windowDays - 1);
  const after =
    checkpointDate <= lagEnd
      ? {
          startDate: checkpointDate,
          endDate: afterEnd < lagEnd ? afterEnd : lagEnd,
        }
      : null;
  const days = after ? daysInWindow(after) : windowDays;
  const shortenedByLag = days < windowDays;
  const before = {
    startDate: shiftDate(checkpointDate, -days),
    endDate: shiftDate(checkpointDate, -1),
  };

  const result = await GscTargetCheckService.checkTargetsOverWindows(
    projectId,
    targets,
    after ? [before, after] : [before],
  );
  if (!result.ok) return result;
  const [beforeRows, afterRows = []] = result.results;
  const beforeByKeyword = new Map(beforeRows.map((row) => [row.keyword, row]));
  const afterByKeyword = new Map(afterRows.map((row) => [row.keyword, row]));

  return {
    ok: true,
    days,
    shortenedByLag,
    ...(shortenedByLag ? { note: lagNote(days, windowDays) } : {}),
    before,
    after,
    keywords: targets.map((target) => {
      const b = gscSide(beforeByKeyword.get(target.keyword));
      const a = after ? gscSide(afterByKeyword.get(target.keyword)) : null;
      return {
        keyword: target.keyword,
        targetUrl: target.url,
        before: b,
        after: a,
        change: {
          position:
            a?.position != null && b?.position != null
              ? round(a.position - b.position)
              : null,
          targetClicks: a && b ? a.targetClicks - b.targetClicks : null,
          targetImpressions:
            a && b ? a.targetImpressions - b.targetImpressions : null,
        },
      };
    }),
  };
}

type RankSide = {
  status: RankTargetStatus;
  position: number | null;
  rankingUrl: string | null;
  checkedAt: string;
};

type Snapshot = Awaited<
  ReturnType<typeof RankTrackingRepository.getLatestSnapshotsForKeywords>
>[number];

/** Snapshots by keyword and device, keeping those checked when `keep` says. */
function indexSnapshots(
  snapshots: Snapshot[],
  keep: (checkedAt: string) => boolean,
) {
  return new Map(
    snapshots
      .filter((snapshot) => keep(snapshot.checkedAt))
      .map((snapshot) => [
        `${snapshot.trackingKeywordId}:${snapshot.device}`,
        snapshot,
      ]),
  );
}

type RankComparison = {
  trackers: {
    trackerId: string;
    domain: string;
    locationName: string | null;
    rows: {
      keyword: string;
      targetUrl: string;
      device: "desktop" | "mobile";
      before: RankSide | null;
      after: RankSide | null;
    }[];
  }[];
};

/**
 * Latest check before the checkpoint's day against the latest on or after it,
 * per own-site tracker in the market.
 */
async function compareRank(
  project: TargetProject,
  market: Market,
  checkpointDate: string,
  targets: KeywordTargetView[],
): Promise<RankComparison> {
  const dayStart = Date.parse(`${checkpointDate}T00:00:00Z`);
  // Snapshot timestamps are second-precision text on SQLite, ISO on Postgres.
  const beforeCutoff = toRankTrackingTimestamp(new Date(dayStart - 1000));
  const afterCutoff = toRankTrackingTimestamp(new Date(dayStart));
  const targetsByKeyword = new Map(targets.map((t) => [t.keyword, t]));
  const projectHost = bareHost(project.domain ?? "");

  const configs = (
    await RankTrackingRepository.getConfigsForProject(project.id)
  ).filter(
    (config) =>
      projectHost !== "" &&
      bareHost(config.domain) === projectHost &&
      config.locationCode === market.locationCode &&
      config.languageCode === market.languageCode,
  );

  const trackers = await Promise.all(
    configs.map(async (config) => {
      const [keywords, beforeSnapshots, latestSnapshots] = await Promise.all([
        RankTrackingRepository.getKeywordsForConfig(config.id),
        RankTrackingRepository.getSnapshotsBeforeDate(config.id, beforeCutoff),
        RankTrackingRepository.getLatestSnapshotsForKeywords(config.id),
      ]);
      const beforeIndex = indexSnapshots(beforeSnapshots, () => true);
      const afterIndex = indexSnapshots(
        latestSnapshots,
        (checkedAt) => checkedAt >= afterCutoff,
      );
      const devices = (["desktop", "mobile"] as const).filter(
        (device) => config.devices === "both" || config.devices === device,
      );

      const side = (
        snapshot: Snapshot | undefined,
        targetKey: string,
      ): RankSide | null =>
        snapshot
          ? {
              status: rankDeviceStatus(
                {
                  position: snapshot.position,
                  rankingUrl: snapshot.url,
                  checkedAt: snapshot.checkedAt,
                },
                targetKey,
              ),
              position: snapshot.position,
              rankingUrl: snapshot.url,
              checkedAt: snapshot.checkedAt,
            }
          : null;

      return {
        trackerId: config.id,
        domain: config.domain,
        locationName: config.locationName,
        rows: keywords.flatMap((keyword) => {
          const target = targetsByKeyword.get(
            normalizeKeyword(keyword.keyword),
          );
          if (!target) return [];
          return devices.map((device) => ({
            keyword: keyword.keyword,
            targetUrl: target.url,
            device,
            before: side(
              beforeIndex.get(`${keyword.id}:${device}`),
              target.targetKey,
            ),
            after: side(
              afterIndex.get(`${keyword.id}:${device}`),
              target.targetKey,
            ),
          }));
        }),
      };
    }),
  );
  return { trackers };
}

export type CheckpointComparison = {
  checkpoint: Checkpoint;
  market: Market;
  windowDays: number;
  keywordCount: number;
  gsc: GscComparison | null;
  rank: RankComparison | null;
};

async function compareAroundCheckpoint(
  project: TargetProject,
  input: {
    checkpointId: string;
    source: CheckSource;
    windowDays: number;
    locationCode?: number;
    languageCode?: string;
  },
): Promise<CheckpointComparison> {
  const checkpoint = await CheckpointService.getCheckpoint(
    project.id,
    input.checkpointId,
  );
  const market = resolveTargetMarket(project, input);
  const rows = await KeywordTargetRepository.listTargets(project.id, {
    market,
    ...(checkpoint.pages.length > 0
      ? { targetKeys: checkpoint.pages.map((page) => page.targetKey) }
      : {}),
  });
  const targets = rows.map(toTargetView);

  const [gsc, rank] = await Promise.all([
    input.source === "rank"
      ? null
      : compareGsc(project.id, checkpoint.date, input.windowDays, targets),
    input.source === "gsc"
      ? null
      : compareRank(project, market, checkpoint.date, targets),
  ]);
  return {
    checkpoint,
    market,
    windowDays: input.windowDays,
    keywordCount: targets.length,
    gsc,
    rank,
  };
}

export const CheckpointComparisonService = {
  compareAroundCheckpoint,
} as const;

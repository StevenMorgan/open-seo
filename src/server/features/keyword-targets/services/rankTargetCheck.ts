import { RankTrackingRepository } from "@/server/features/rank-tracking/repositories/RankTrackingRepository";
import { getLatestResults } from "@/server/features/rank-tracking/services/rankTrackingResults";
import { KeywordTargetRepository } from "@/server/features/keyword-targets/repositories/KeywordTargetRepository";
import {
  KeywordTargetService,
  type KeywordTargetSummary,
  type TargetProject,
} from "@/server/features/keyword-targets/services/KeywordTargetService";
import { bareHost, urlKey } from "@/server/features/keyword-targets/targetUrls";
import { normalizeKeyword } from "@/server/features/keywords/services/research/helpers";
import { AppError } from "@/server/lib/errors";
import type { ContextAuthor } from "@/types/schemas/projectContext";
import type {
  RankTrackingDeviceResult,
  RankTrackingRow,
} from "@/types/schemas/rank-tracking";

// The Rank Tracking check: each tracked keyword's latest result per device
// against its target in the tracker's market (local trackers share their
// country's targets). It reads stored checks only, so it spends nothing.

export type RankTargetStatus =
  | "on_target"
  | "other_page"
  | "not_ranking"
  | "not_checked"
  | "no_target";

type Device = "desktop" | "mobile";

type TrackerConfig = {
  id: string;
  domain: string;
  devices: "both" | "desktop" | "mobile";
  locationCode: number;
  languageCode: string;
  locationName: string | null;
};

export type RankDeviceCheck = {
  status: RankTargetStatus;
  position: number | null;
  rankingUrl: string | null;
  checkedAt: string | null;
};

function checksDevice(config: TrackerConfig, device: Device) {
  return config.devices === "both" || config.devices === device;
}

/** Status of one device's latest result against the target page. */
export function rankDeviceStatus(
  result: Pick<
    RankTrackingDeviceResult,
    "position" | "rankingUrl" | "checkedAt"
  >,
  targetKey: string | null,
): RankTargetStatus {
  if (!targetKey) return "no_target";
  if (!result.checkedAt) return "not_checked";
  if (result.position === null) return "not_ranking";
  return result.rankingUrl && urlKey(result.rankingUrl) === targetKey
    ? "on_target"
    : "other_page";
}

function deviceCheck(
  config: TrackerConfig,
  device: Device,
  result: RankTrackingDeviceResult,
  targetKey: string | null,
): RankDeviceCheck | null {
  if (!checksDevice(config, device)) return null;
  return {
    status: rankDeviceStatus(result, targetKey),
    position: result.position,
    rankingUrl: result.rankingUrl,
    checkedAt: result.checkedAt,
  };
}

/** A tracker whose domain is the project's own site, www-insensitive. */
function isOwnSite(config: TrackerConfig, projectDomain: string | null) {
  return (
    Boolean(projectDomain) &&
    bareHost(config.domain) === bareHost(projectDomain ?? "")
  );
}

/**
 * Adds each row's target and per-device status. A tracker for another domain
 * (a competitor) gets no targets: its ranking URL can never be the project's
 * page.
 */
async function attachRankTargets<Row extends RankTrackingRow>(
  projectId: string,
  config: TrackerConfig,
  rows: Row[],
): Promise<
  (Row & {
    target: KeywordTargetSummary | null;
    targetStatus: {
      desktop: RankTargetStatus | null;
      mobile: RankTargetStatus | null;
    };
  })[]
> {
  const projectDomain =
    await KeywordTargetRepository.getProjectDomain(projectId);
  const targets = isOwnSite(config, projectDomain)
    ? await KeywordTargetService.targetsByKeyword(
        projectId,
        config,
        rows.map((row) => row.keyword),
      )
    : new Map<string, never>();
  return rows.map((row) => {
    const target = targets.get(normalizeKeyword(row.keyword));
    const targetKey = target?.targetKey ?? null;
    return {
      ...row,
      target: target
        ? {
            url: target.targetUrl,
            isPrimary: target.isPrimary,
            notes: target.notes,
          }
        : null,
      targetStatus: {
        desktop: checksDevice(config, "desktop")
          ? rankDeviceStatus(row.desktop, targetKey)
          : null,
        mobile: checksDevice(config, "mobile")
          ? rankDeviceStatus(row.mobile, targetKey)
          : null,
      },
    };
  });
}

export type RankTargetCheck = {
  trackers: {
    trackerId: string;
    domain: string;
    locationCode: number;
    locationName: string | null;
    languageCode: string;
    devices: "both" | "desktop" | "mobile";
    rows: {
      trackingKeywordId: string;
      keyword: string;
      target: KeywordTargetSummary | null;
      desktop: RankDeviceCheck | null;
      mobile: RankDeviceCheck | null;
    }[];
  }[];
  counts: Record<RankTargetStatus, number>;
};

/**
 * The Rank Tracking check for the project's own-site trackers, or one tracker.
 * Built on the tracker's latest-results read, so it shows exactly the
 * positions the tracker page shows.
 */
async function checkRankTargets(
  project: TargetProject,
  input: { trackerId?: string } = {},
): Promise<RankTargetCheck> {
  const configs = await RankTrackingRepository.getConfigsForProject(project.id);
  let selected = configs.filter((config) => isOwnSite(config, project.domain));
  if (input.trackerId) {
    const config = configs.find((row) => row.id === input.trackerId);
    if (!config) throw new AppError("NOT_FOUND", "Rank tracker not found");
    if (!isOwnSite(config, project.domain)) {
      throw new AppError(
        "VALIDATION_ERROR",
        `This tracker follows ${config.domain}, not the project's own site, so its rankings can't be on a target page.`,
      );
    }
    selected = [config];
  }

  const counts: Record<RankTargetStatus, number> = {
    on_target: 0,
    other_page: 0,
    not_ranking: 0,
    not_checked: 0,
    no_target: 0,
  };
  const trackers = await Promise.all(
    selected.map(async (config) => {
      const { rows } = await getLatestResults(config.id, project.id);
      const targets = await KeywordTargetService.targetsByKeyword(
        project.id,
        config,
        rows.map((row) => row.keyword),
      );
      return {
        trackerId: config.id,
        domain: config.domain,
        locationCode: config.locationCode,
        locationName: config.locationName,
        languageCode: config.languageCode,
        devices: config.devices,
        rows: rows.map((row) => {
          const target = targets.get(normalizeKeyword(row.keyword));
          const targetKey = target?.targetKey ?? null;
          const desktop = deviceCheck(
            config,
            "desktop",
            row.desktop,
            targetKey,
          );
          const mobile = deviceCheck(config, "mobile", row.mobile, targetKey);
          for (const check of [desktop, mobile]) {
            if (check) counts[check.status] += 1;
          }
          return {
            trackingKeywordId: row.trackingKeywordId,
            keyword: row.keyword,
            target: target
              ? {
                  url: target.targetUrl,
                  isPrimary: target.isPrimary,
                  notes: target.notes,
                }
              : null,
            desktop,
            mobile,
          };
        }),
      };
    }),
  );
  return { trackers, counts };
}

/** The tracker page's latest results with each row's target and status. */
export async function getLatestResultsWithTargets(
  config: TrackerConfig,
  projectId: string,
) {
  const results = await getLatestResults(config.id, projectId);
  return {
    ...results,
    rows: await attachRankTargets(projectId, config, results.rows),
  };
}

/** Set one target for keywords just added to a tracker, in its market. */
async function setTargetForTrackerKeywords(
  project: TargetProject,
  trackerId: string,
  keywords: string[],
  targetUrl: string,
  author: ContextAuthor,
) {
  const config = await RankTrackingRepository.getConfigById({
    configId: trackerId,
    projectId: project.id,
  });
  if (!config) throw new AppError("NOT_FOUND", "Rank tracker not found");
  return KeywordTargetService.setTargetForKeywords(
    project,
    config,
    keywords,
    targetUrl,
    author,
  );
}

export const RankTargetCheckService = {
  attachRankTargets,
  checkRankTargets,
  setTargetForTrackerKeywords,
} as const;

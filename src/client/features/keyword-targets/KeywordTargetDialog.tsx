import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { PencilSimpleIcon, WarningIcon } from "@phosphor-icons/react";
import { fmtInt, GlassDialog } from "@/client/components/optic";
import {
  PositionChart,
  type PositionPoint,
} from "@/client/features/rank-tracking/optic/PositionChart";
import { getKeywordTargetDailySeries } from "@/serverFunctions/keywordTargets";
import type { SearchPerformanceDateRange } from "@/types/schemas/search-performance";
import { keywordTargetsKey } from "./keywordTargetQueries";
import { fmtPosition, fmtShare, type TargetGridRow } from "./targetPagesData";
import { GscStatusLabel } from "./TargetParts";
import { targetPath } from "./targetUrls";
import { useCheckpointMarkers } from "./useCheckpointMarkers";

type KeywordRow = Extract<TargetGridRow, { kind: "keyword" }>;

/**
 * One target keyword: its Search Console numbers for the period, the target
 * page's position day by day (days another page ranked higher are marked,
 * and checkpoints are drawn across), and the pages competing with it.
 */
export function KeywordTargetDialog({
  projectId,
  row,
  range,
  onEdit,
  onClose,
}: {
  projectId: string;
  row: KeywordRow;
  range: SearchPerformanceDateRange;
  onEdit: () => void;
  onClose: () => void;
}) {
  const { target, gsc } = row;
  const series = useQuery({
    queryKey: [...keywordTargetsKey(projectId), "daily", target.keyword, range],
    queryFn: () =>
      getKeywordTargetDailySeries({
        data: { projectId, keyword: target.keyword, dateRange: range },
      }),
  });
  const markers = useCheckpointMarkers(projectId, target.url);
  const days = useMemo(
    () => (series.data?.ok ? series.data.days : []),
    [series.data],
  );
  const points = useMemo<PositionPoint[]>(
    () =>
      days.map((day) => ({
        device: "desktop",
        t: Date.parse(`${day.date}T00:00:00Z`),
        position: day.target?.position ?? null,
        flag:
          day.otherPageAhead && day.bestOtherPage
            ? `Ranked higher: ${targetPath(day.bestOtherPage.url)} (${fmtPosition(day.bestOtherPage.position)})`
            : undefined,
      })),
    [days],
  );
  const aheadDays = days.filter((day) => day.otherPageAhead).length;

  return (
    <GlassDialog
      className="o-area-keyword-targets kt-detail"
      size="wide"
      closeButton
      title={target.keyword}
      description={
        <span title={target.url}>
          Target: {targetPath(target.url)}
          {target.isPrimary ? " · primary keyword" : ""}
        </span>
      }
      onClose={onClose}
    >
      <div className="o-dialog-main">
        <dl className="o-metrics kt-detail-metrics">
          <div className="o-metric">
            <dt>Search Console</dt>
            <dd>
              {gsc ? <GscStatusLabel status={gsc.status} /> : "Not checked"}
            </dd>
          </div>
          <div className="o-metric">
            <dt>Target position</dt>
            <dd>
              <span className="o-v">
                {fmtPosition(gsc?.targetPage.position)}
              </span>
            </dd>
          </div>
          <div className="o-metric">
            <dt>Target share</dt>
            <dd>
              <span className="o-v">
                {gsc && gsc.impressions > 0
                  ? fmtShare(gsc.targetPage.share)
                  : "–"}
              </span>
              <span className="o-u">
                of {fmtInt(gsc?.impressions ?? 0)} impressions
              </span>
            </dd>
          </div>
          <div className="o-metric">
            <dt>Clicks</dt>
            <dd>
              <span className="o-v">{fmtInt(gsc?.clicks)}</span>
            </dd>
          </div>
        </dl>

        <section>
          <div className="o-sub-head">
            <h3 className="o-sub-title">
              Target page position by day
              {aheadDays > 0 ? (
                <span className="o-hint">
                  Another page ranked higher on {aheadDays}{" "}
                  {aheadDays === 1 ? "day" : "days"}
                </span>
              ) : null}
            </h3>
          </div>
          <div className="o-area-rank-tracking">
            {series.isPending ? (
              <div className="rt-pc rt-pc-ghost" aria-busy>
                <span className="o-ghost" />
              </div>
            ) : series.isError || (series.data && !series.data.ok) ? (
              <div
                className="o-chart-empty rt-chart-msg rt-pc-msg"
                role="alert"
              >
                <span>
                  <WarningIcon aria-hidden />
                  {series.data && !series.data.ok
                    ? series.data.message
                    : "Couldn't load the daily numbers."}
                </span>
              </div>
            ) : points.length < 2 ? (
              <div className="o-chart-empty rt-chart-msg rt-pc-msg">
                <span>Search Console has too few days for this keyword.</span>
              </div>
            ) : (
              <PositionChart
                points={points}
                depth={100}
                devices={["desktop"]}
                label={`Target page position for ${target.keyword} by day`}
                markers={markers}
                seriesLabel={() => "Target page"}
                laneLabel="None"
              />
            )}
          </div>
        </section>

        {gsc && gsc.competingPages.length > 0 ? (
          <section>
            <div className="o-sub-head">
              <h3 className="o-sub-title">Competing pages</h3>
            </div>
            <ul className="kt-competing">
              {gsc.competingPages.map((page) => (
                <li key={page.url}>
                  <span className="kt-path" title={page.url}>
                    {targetPath(page.url)}
                  </span>
                  <span className="o-tnum">
                    {fmtShare(page.share)} of impressions · position{" "}
                    {fmtPosition(page.position)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {target.notes ? (
          <section>
            <div className="o-sub-head">
              <h3 className="o-sub-title">Notes</h3>
            </div>
            <p className="kt-notes">{target.notes}</p>
          </section>
        ) : null}

        <div className="o-dialog-actions">
          <button
            type="button"
            className="o-btn o-btn-secondary"
            onClick={onEdit}
          >
            <PencilSimpleIcon aria-hidden />
            Edit target
          </button>
        </div>
      </div>
    </GlassDialog>
  );
}

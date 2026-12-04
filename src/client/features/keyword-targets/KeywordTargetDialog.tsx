import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { PencilSimpleIcon, WarningIcon } from "@phosphor-icons/react";
import { fmtInt, GlassDialog, Seg } from "@/client/components/optic";
import {
  PositionChart,
  type ChartMarker,
  type PositionPoint,
} from "@/client/features/rank-tracking/optic/PositionChart";
import {
  formatPoint,
  GROUPINGS,
  partialNote,
} from "@/client/features/search-performance/chartMath";
import { getKeywordTargetDailySeries } from "@/serverFunctions/keywordTargets";
import {
  daysByPeriod,
  defaultGrouping,
  isPartial,
  periodIndexOf,
  periodsIn,
  sumSearchDays,
  type TimeGrouping,
} from "@/shared/time-grouping";
import type { SearchPerformanceDateRange } from "@/types/schemas/search-performance";
import { keywordTargetsKey } from "./keywordTargetQueries";
import { fmtPosition, fmtShare, type TargetGridRow } from "./targetPagesData";
import { GscStatusLabel } from "./TargetParts";
import { targetPath } from "./targetUrls";
import { useCheckpointMarkers } from "./useCheckpointMarkers";

type KeywordRow = Extract<TargetGridRow, { kind: "keyword" }>;

const NO_TARGET = { clicks: 0, impressions: 0, position: null };
const dayMs = (date: string) => Date.parse(`${date}T00:00:00Z`);
const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10);

/**
 * One target keyword: its Search Console numbers for the period, the target
 * page's position by day, week or month (points where another page ranked
 * higher are marked, and checkpoints are drawn across, in the week or month
 * they fall in), and the pages competing with it.
 */
export function KeywordTargetDialog({
  projectId,
  row,
  range,
  grouping: chosen,
  onGroupingChange,
  onEdit,
  onClose,
}: {
  projectId: string;
  row: KeywordRow;
  range: SearchPerformanceDateRange;
  /** Day, week or month per point, when someone has picked one. */
  grouping: TimeGrouping | undefined;
  onGroupingChange: (grouping: TimeGrouping) => void;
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
  const checkpoints = useCheckpointMarkers(projectId, target.url);
  const data = series.data?.ok ? series.data : null;
  const grouping =
    chosen ?? (data ? defaultGrouping(data.startDate, data.endDate) : "day");
  const periods = useMemo(
    () =>
      data && grouping !== "day"
        ? periodsIn(data.startDate, data.endDate, grouping)
        : [],
    [data, grouping],
  );
  const days = useMemo(() => data?.days ?? [], [data]);
  const points = useMemo<PositionPoint[]>(() => {
    if (grouping === "day")
      return days.map((day) => ({
        device: "desktop",
        t: dayMs(day.date),
        position: day.target?.position ?? null,
        flag:
          day.otherPageAhead && day.bestOtherPage
            ? `Ranked higher: ${targetPath(day.bestOtherPage.url)} (${fmtPosition(day.bestOtherPage.position)})`
            : undefined,
      }));
    // A week or month: the target page's position over its days, weighted
    // by impressions, and how many of its days another page ranked higher.
    const groups = daysByPeriod(periods, days);
    return periods.flatMap((period, index) => {
      const own = groups[index] ?? [];
      if (own.length === 0) return [];
      const { position } = sumSearchDays(
        own.map((day) => day.target ?? NO_TARGET),
      );
      const ahead = own.filter((day) => day.otherPageAhead).length;
      const note = partialNote(period);
      return [
        {
          device: "desktop",
          t: dayMs(period.start),
          position: position === null ? null : Math.round(position * 10) / 10,
          title: `${formatPoint({ date: period.start, period })}${note ? ` (${note})` : ""}`,
          partial: isPartial(period),
          flag:
            ahead > 0
              ? `Another page ranked higher on ${ahead} of ${own.length} ${own.length === 1 ? "day" : "days"} with data`
              : undefined,
        },
      ];
    });
  }, [days, periods, grouping]);
  // Grouped, a checkpoint sits on the week or month it falls in.
  const markers = useMemo<ChartMarker[]>(
    () =>
      checkpoints.map((marker) => {
        const index = periodIndexOf(periods, dayOf(marker.t));
        const period = periods[index];
        return period ? { ...marker, at: dayMs(period.start) } : marker;
      }),
    [checkpoints, periods],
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
              Target page position by {grouping}
              {aheadDays > 0 ? (
                <span className="o-hint">
                  Another page ranked higher on {aheadDays}{" "}
                  {aheadDays === 1 ? "day" : "days"}
                </span>
              ) : null}
            </h3>
            <Seg
              label="Group the chart by"
              size="sm"
              value={grouping}
              onChange={onGroupingChange}
              options={GROUPINGS}
            />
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
                <span>
                  Search Console has too few {grouping}s for this keyword.
                </span>
              </div>
            ) : (
              <PositionChart
                points={points}
                depth={100}
                devices={["desktop"]}
                label={`Target page position for ${target.keyword} by ${grouping}`}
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

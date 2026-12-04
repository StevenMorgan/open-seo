import { useMemo, useState } from "react";
import { cn } from "cn";
import { cssVars, Seg, Switch } from "@/client/components/optic";
import {
  defaultGrouping,
  isPartial,
  type TimeGrouping,
} from "@/shared/time-grouping";
import {
  Delta,
  hasValue,
  metricChange,
  METRICS,
  type MetricKey,
  type Totals,
} from "./metrics";
import type { Day } from "./ChartTip";
import { formatPeriod, GROUPINGS, partialNote } from "./chartMath";
import { groupTrend } from "./groupTrend";
import { PerformanceChart } from "./PerformanceChart";
import type { Report } from "./SearchPerformanceColumns";

type Trend = Report["trend"];

/**
 * The four headline numbers against the previous period. Each is also the
 * chart's toggle for its line: the lit ones are glass lozenges, keyed in
 * their line's colour.
 */
function MetricTiles({
  totals,
  prevTotals,
  showPosition,
  active,
  onToggle,
  compact,
}: {
  totals: Totals;
  prevTotals: Totals;
  showPosition: boolean;
  active: MetricKey[];
  onToggle: (key: MetricKey) => void;
  compact: boolean;
}) {
  const metrics = METRICS.filter(
    (metric) => showPosition || metric.key !== "position",
  );
  return (
    <div
      className={cn("sp-tiles", compact && "sp-compact")}
      role="group"
      aria-label="Metrics shown in the chart"
      style={cssVars({ "--n": String(metrics.length) })}
    >
      {metrics.map((metric) => {
        const on = active.includes(metric.key);
        const value = totals[metric.key];
        const change = metricChange(metric.key, totals, prevTotals);
        return (
          <button
            key={metric.key}
            type="button"
            className={cn("sp-tile", on && "o-thick o-cast")}
            aria-pressed={on}
            data-on={on ? "" : undefined}
            style={cssVars({ "--c": metric.color })}
            onClick={() => onToggle(metric.key)}
            title={
              on && active.length === 1
                ? undefined
                : on
                  ? `Hide ${metric.noun} from the chart`
                  : `Show ${metric.noun} in the chart`
            }
          >
            <span className="sp-tile-k">
              <i className="sp-key-box" aria-hidden />
              {metric.label}
            </span>
            <span className="sp-tile-v">
              {hasValue(metric.key, totals) ? metric.format(value) : "–"}
            </span>
            <span className="sp-tile-d">
              <Delta change={change} />
              {change ? (
                <span className="sp-tile-was" aria-hidden>
                  vs {metric.format(prevTotals[metric.key])}
                </span>
              ) : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function chartTitle(active: MetricKey[], grouping: TimeGrouping) {
  const nouns = METRICS.filter((metric) => active.includes(metric.key)).map(
    (metric) => metric.noun,
  );
  const list =
    nouns.length <= 1
      ? nouns[0]
      : `${nouns.slice(0, -1).join(", ")} and ${nouns.at(-1)}`;
  const label = GROUPINGS.find((option) => option.value === grouping)?.label;
  return `${label} ${list}`;
}

/** Says which end of the chart is a part week or month, and how short. */
function partialHint(trend: Day[], grouping: TimeGrouping) {
  const first = trend[0]?.period;
  const last = trend.at(-1)?.period;
  const firstPartial = first ? isPartial(first) : false;
  const lastPartial = last && trend.length > 1 ? isPartial(last) : false;
  if (firstPartial && lastPartial)
    return `First and last ${grouping}s are partial`;
  if (lastPartial) return `Last ${grouping} has ${partialNote(last)}`;
  if (firstPartial) return `First ${grouping} has ${partialNote(first)}`;
  return null;
}

/**
 * Totals and the chart for one scope: the whole report on the page, or one
 * query or page in the drawer. The chart reads by day, week or month; with no
 * choice made, daily up to about three months and weekly beyond.
 */
export function Performance({
  totals,
  prevTotals,
  trend,
  prevTrend,
  showPosition,
  initialMetrics = ["clicks"],
  compact = false,
  grouping: chosen,
  onGroupingChange,
}: {
  totals: Totals;
  prevTotals: Totals;
  trend: Trend;
  prevTrend: Trend;
  /** Discover and Google News report no position. */
  showPosition: boolean;
  initialMetrics?: MetricKey[];
  /** The drawer's narrower version. */
  compact?: boolean;
  /** Day, week or month per point, when someone has picked one. */
  grouping?: TimeGrouping;
  onGroupingChange: (grouping: TimeGrouping) => void;
}) {
  const [picked, setPicked] = useState<MetricKey[]>(initialMetrics);
  const [compare, setCompare] = useState(true);
  // A search type without position drops that line.
  const active = picked.filter((key) => showPosition || key !== "position");
  const metrics = active.length > 0 ? active : (["clicks"] as MetricKey[]);
  const toggle = (key: MetricKey) =>
    setPicked((current) => {
      if (!current.includes(key)) return [...current, key];
      // Keep one line on, or the chart would be empty.
      return metrics.length > 1
        ? current.filter((item) => item !== key)
        : current;
    });

  const first = trend[0]?.date;
  const last = trend.at(-1)?.date;
  const prevFirst = prevTrend[0]?.date;
  const prevLast = prevTrend.at(-1)?.date;
  const noData = totals.impressions === 0 && prevTotals.impressions === 0;
  const grouping =
    chosen ?? (first && last ? defaultGrouping(first, last) : "day");
  const grouped = useMemo(
    () => groupTrend(trend, prevTrend, grouping),
    [trend, prevTrend, grouping],
  );
  const hint = partialHint(grouped.trend, grouping);

  return (
    <>
      <MetricTiles
        totals={totals}
        prevTotals={prevTotals}
        showPosition={showPosition}
        active={metrics}
        onToggle={toggle}
        compact={compact}
      />
      <div className="sp-chart-wrap">
        <div className="sp-chart-head">
          <h3 className="o-sub-title">
            {chartTitle(metrics, grouping)}
            {hint && !noData ? <span className="o-hint">{hint}</span> : null}
          </h3>
          {compare && !noData && first && last && prevFirst && prevLast ? (
            <span className="sp-legend" aria-hidden>
              <span>
                <i className="sp-swatch" />
                {formatPeriod(first, last)}
              </span>
              <span>
                <i className="sp-swatch sp-dashed" />
                {formatPeriod(prevFirst, prevLast)}
              </span>
            </span>
          ) : null}
          <span className="o-grow" />
          {noData ? null : (
            <Seg
              label="Group the chart by"
              size="sm"
              value={grouping}
              onChange={onGroupingChange}
              options={GROUPINGS}
            />
          )}
          {noData ? null : (
            <label className="sp-compare">
              <span>Previous period</span>
              <Switch checked={compare} onCheckedChange={setCompare} />
            </label>
          )}
        </div>
        {noData ? (
          <div
            className="sp-chart-empty"
            style={{ height: compact ? 180 : 220 }}
          >
            <b>No search data for these dates</b>
            <span>New sites and pages can take a few days to appear.</span>
          </div>
        ) : (
          <PerformanceChart
            trend={grouped.trend}
            prevTrend={grouped.prevTrend}
            metrics={metrics}
            compare={compare}
            grouping={grouping}
            label={chartTitle(metrics, grouping)}
            height={compact ? 180 : 220}
          />
        )}
      </div>
    </>
  );
}

import { createPortal } from "react-dom";
import { cssVars } from "@/client/components/optic";
import type { Period, TimeGrouping } from "@/shared/time-grouping";
import { formatPoint, partialNote } from "./chartMath";
import type { Metric, MetricKey } from "./metrics";

/** One chart point: a day, or a week or month of days added up. */
export type Day = {
  date: string;
  /** A week's or month's days; absent for a single day. */
  period?: Period;
} & Record<MetricKey, number | null>;

/**
 * The chart's glass tooltip: the day, week or month, and each shown metric
 * for it, with the matching stretch of the previous period beside it when
 * comparing. A part week or month says how many of its days it holds.
 */
export function ChartTip({
  at,
  day,
  prevDay,
  metrics,
  compare,
  grouping,
}: {
  at: { x: number; y: number } | null;
  day: Day | undefined;
  prevDay: Day | undefined;
  metrics: Metric[];
  compare: boolean;
  grouping: TimeGrouping;
}) {
  if (typeof document === "undefined") return null;
  const partial = partialNote(day?.period);
  return createPortal(
    <div
      className="o-tip o-lens o-thick o-cast o-area-search-performance sp-tip"
      data-glass="tip"
      data-on={day && at ? "" : undefined}
      aria-hidden
      style={at ? { transform: `translate(${at.x}px, ${at.y}px)` } : undefined}
    >
      {day ? (
        <>
          {compare ? (
            <div className="sp-tip-row sp-tip-head">
              <span />
              <span />
              <span>{formatPoint(day, true)}</span>
              <span>{prevDay ? formatPoint(prevDay, true) : ""}</span>
            </div>
          ) : (
            <div className="sp-tip-date">{formatPoint(day)}</div>
          )}
          {metrics.map((metric) => {
            const value = day[metric.key];
            const prevValue = prevDay?.[metric.key];
            return (
              <div
                key={metric.key}
                className="sp-tip-row"
                style={cssVars({ "--c": metric.color })}
              >
                <i className="o-dot" />
                <span className="sp-tip-k">{metric.short}</span>
                <b>{value == null ? "–" : metric.format(value)}</b>
                {compare ? (
                  <span className="sp-tip-prev">
                    {prevValue == null ? "–" : metric.format(prevValue)}
                  </span>
                ) : null}
              </div>
            );
          })}
          {partial ? (
            <div className="sp-tip-part">
              Part {grouping}: {partial}
            </div>
          ) : null}
        </>
      ) : null}
    </div>,
    document.body,
  );
}

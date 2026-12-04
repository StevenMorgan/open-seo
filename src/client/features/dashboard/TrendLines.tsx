import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cssVars, fmtInt } from "@/client/components/optic";
import {
  formatPoint,
  partialNote,
  splitPartialEnds,
} from "@/client/features/search-performance/chartMath";
import {
  isPartial,
  type Period,
  type TimeGrouping,
} from "@/shared/time-grouping";

type Series = {
  key: string;
  label: string;
  /** A colour token, e.g. "var(--o-bar-on)". */
  color: string;
  format?: (value: number) => string;
};

/** A day, or a week or month of days with its `period`. */
type Point = { date: string; period?: Period } & Record<string, unknown>;

const H = 100;

function day(date: string, withYear = false) {
  // Local time: "2026-08-01" parsed as a date-only string is UTC midnight,
  // which would print as the previous day west of Greenwich.
  const [year, month, dayOfMonth] = date.split("-").map(Number);
  return new Date(year, month - 1, dayOfMonth).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: withYear ? "numeric" : undefined,
  });
}

function value(point: Point | undefined, key: string) {
  const raw = point?.[key];
  return typeof raw === "number" && Number.isFinite(raw) ? raw : 0;
}

/**
 * Lines by day, week or month, one per series, each on its own scale so a
 * small series stays readable beside a large one. A part week or month at
 * either end is drawn faint with a ringed point. Hover or arrow keys show the
 * point's exact values in a glass tooltip; a hairline marks it.
 */
export function TrendLines({
  series,
  data,
  label,
  grouping = "day",
}: {
  series: Series[];
  data: Point[];
  label: string;
  /** What each point is, for the tooltip's note on a part week or month. */
  grouping?: TimeGrouping;
}) {
  const [active, setActive] = useState(-1);
  const [tipAt, setTipAt] = useState<{ x: number; y: number } | null>(null);
  const plotRef = useRef<HTMLDivElement>(null);
  const count = data.length;
  const max = Object.fromEntries(
    series.map((s) => [
      s.key,
      Math.max(1, ...data.map((point) => value(point, s.key))),
    ]),
  );
  const x = (index: number) => (count <= 1 ? 50 : (index / (count - 1)) * 100);
  // Lines use the top 88%, so a peak never touches the panel's edge.
  const y = (key: string, index: number) =>
    H - (value(data[index], key) / max[key]) * H * 0.88;

  const place = (index: number) => {
    const plot = plotRef.current?.getBoundingClientRect();
    if (!plot || index < 0) return;
    setActive(index);
    const width = 172;
    const left = plot.left + (x(index) / 100) * plot.width;
    // Beside the hairline, flipping to the left near the right edge.
    const tipX =
      left + 12 + width > plot.right + 12 ? left - 12 - width : left + 12;
    setTipAt({ x: tipX, y: plot.top + 4 });
  };
  const clear = () => {
    setActive(-1);
    setTipAt(null);
  };

  if (count === 0) return null;
  const point = active >= 0 ? data[active] : undefined;
  const first = data[0];
  const last = data[count - 1];
  const lastDay = last.period?.end ?? last.date;
  const partial = data.map((p) => (p.period ? isPartial(p.period) : false));
  const note = partialNote(point?.period);

  return (
    <div
      className="o-dash-chart"
      tabIndex={0}
      role="img"
      aria-label={`${label}, ${day(first.date)} to ${day(lastDay)}.`}
      onKeyDown={(event) => {
        const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
        if (!step) return;
        event.preventDefault();
        const next = active < 0 ? (step > 0 ? 0 : count - 1) : active + step;
        place(Math.max(0, Math.min(count - 1, next)));
      }}
      onBlur={clear}
    >
      <div
        ref={plotRef}
        className="o-dash-plot"
        onMouseMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const fraction = (event.clientX - box.left) / box.width;
          place(Math.round(Math.max(0, Math.min(1, fraction)) * (count - 1)));
        }}
        onMouseLeave={clear}
      >
        <svg viewBox={`0 0 100 ${H}`} preserveAspectRatio="none" aria-hidden>
          <defs>
            {series.map((s) => (
              <linearGradient
                key={s.key}
                id={`dash-fill-${s.key}`}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop offset="0" stopColor={s.color} stopOpacity="0.22" />
                <stop offset="1" stopColor={s.color} stopOpacity="0" />
              </linearGradient>
            ))}
          </defs>
          {/* Only the first series gets a fill, so two lines never muddy. */}
          <path
            d={`M0 ${H} ${data.map((_, i) => `L${x(i)} ${y(series[0].key, i)}`).join(" ")} L100 ${H} Z`}
            fill={`url(#dash-fill-${series[0].key})`}
          />
          {series.flatMap((s) => {
            const line = splitPartialEnds(
              data.map((_, i) => ({ x: x(i), y: y(s.key, i) })),
              partial,
            );
            return [line.whole, line.ends].map((d, part) => (
              <path
                key={`${s.key}-${part}`}
                d={d}
                fill="none"
                stroke={s.color}
                strokeWidth={1.75}
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
                opacity={part === 1 ? 0.4 : undefined}
              />
            ));
          })}
        </svg>
        {series.flatMap((s) =>
          data.map((_, i) =>
            partial[i] && i !== active ? (
              <i
                key={`part-${s.key}-${i}`}
                className="o-dash-dot o-dash-part"
                style={{
                  left: `${x(i)}%`,
                  top: `${y(s.key, i)}%`,
                  ...cssVars({ "--c": s.color }),
                }}
              />
            ) : null,
          ),
        )}
        {point ? (
          <>
            <i className="o-dash-hair" style={{ left: `${x(active)}%` }} />
            {series.map((s) => (
              <i
                key={s.key}
                className="o-dash-dot"
                style={{
                  left: `${x(active)}%`,
                  top: `${y(s.key, active)}%`,
                  ...cssVars({ "--c": s.color }),
                }}
              />
            ))}
          </>
        ) : null}
      </div>
      <div className="o-dash-xaxis" aria-hidden>
        <span>{day(first.date)}</span>
        <span>{day(lastDay)}</span>
      </div>
      {typeof document !== "undefined"
        ? createPortal(
            <div
              className="o-tip o-lens o-thick o-cast o-dash-tip"
              data-glass="tip"
              data-on={point && tipAt ? "" : undefined}
              aria-hidden
              style={
                tipAt
                  ? { transform: `translate(${tipAt.x}px, ${tipAt.y}px)` }
                  : undefined
              }
            >
              {point ? (
                <>
                  <span className="o-t-m">
                    {point.period ? formatPoint(point) : day(point.date, true)}
                  </span>
                  {series.map((s) => (
                    <span key={s.key} className="o-dash-tip-row">
                      <i
                        className="o-dot"
                        style={cssVars({ "--c": s.color })}
                      />
                      <span>{s.label}</span>
                      <b>{(s.format ?? fmtInt)(value(point, s.key))}</b>
                    </span>
                  ))}
                  {note ? (
                    <span className="o-t-m o-dash-tip-note">
                      Part {grouping}: {note}
                    </span>
                  ) : null}
                </>
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

/** The legend over a chart: a dot per series, in the series' colour. */
export function Legend({ series }: { series: Series[] }) {
  return (
    <span className="o-dash-legend">
      {series.map((s) => (
        <span key={s.key}>
          <i className="o-dot" style={cssVars({ "--c": s.color })} />
          {s.label}
        </span>
      ))}
    </span>
  );
}

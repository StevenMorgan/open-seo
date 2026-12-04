import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { WarningIcon } from "@phosphor-icons/react";
import { Seg } from "@/client/components/optic";
import { percentChange } from "@/client/components/MetricsTable";
import { GoogleAnalyticsLogo } from "@/client/features/integrations/GoogleProductLogos";
import {
  formatPeriod,
  GROUPINGS,
  partialHint,
} from "@/client/features/search-performance/chartMath";
import { formatCount } from "@/client/features/search-performance/SearchPerformanceColumns";
import { getGa4DashboardReport } from "@/serverFunctions/ga4";
import type {
  DashboardSearch,
  Ga4TrafficRange,
} from "@/types/schemas/dashboard";
import { Ga4ConnectCard } from "./Ga4ConnectCard";
import {
  DashPanel,
  Delta,
  Ghost,
  MetaParts,
  PanelError,
  PanelLink,
  Stat,
} from "./parts";
import { Legend, TrendLines } from "./TrendLines";

/** The card's range, custom dates and grouping, kept in the page's URL. */
export type TrafficView = Pick<
  DashboardSearch,
  "gaRange" | "gaStart" | "gaEnd" | "gaGroup"
>;

const RANGES: { value: Ga4TrafficRange; label: string }[] = [
  { value: "last_28_days", label: "28 days" },
  { value: "last_3_months", label: "3 months" },
  { value: "last_6_months", label: "6 months" },
  { value: "last_12_months", label: "12 months" },
  { value: "custom", label: "Custom" },
];

const SERIES = [
  {
    key: "sessions",
    label: "Sessions",
    color: "var(--o-dash-c1)",
    format: formatCount,
  },
  {
    key: "users",
    label: "Users",
    color: "var(--o-dash-c2)",
    format: formatCount,
  },
];

/** A day `offset` days from today, in the viewer's own calendar. */
function localDay(offset: number) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

/** Yesterday and the 27 days before it. */
const last28Days = () => ({ gaStart: localDay(-28), gaEnd: localDay(-1) });

/**
 * Organic traffic from Google Analytics: sessions and users against the
 * previous period of the same length, and their trend by day, week or month,
 * over 28 days to 12 months or two dates of the user's.
 */
export function Ga4Card({
  projectId,
  connected,
  view,
  onViewChange,
}: {
  projectId: string;
  connected: boolean;
  view: TrafficView;
  onViewChange: (update: TrafficView) => void;
}) {
  const range = view.gaRange ?? "last_28_days";
  const custom = range === "custom";
  const datesValid = Boolean(
    view.gaStart && view.gaEnd && view.gaStart <= view.gaEnd,
  );
  const reportQuery = useQuery({
    queryKey: [
      "dashboardGa4Report",
      projectId,
      range,
      custom ? view.gaStart : null,
      custom ? view.gaEnd : null,
      view.gaGroup,
    ],
    queryFn: () =>
      getGa4DashboardReport({
        data: {
          projectId,
          range,
          grouping: view.gaGroup,
          ...(custom ? { startDate: view.gaStart, endDate: view.gaEnd } : {}),
        },
      }),
    enabled: connected && (!custom || datesValid),
    // The last numbers stay on screen while a new range or grouping loads.
    placeholderData: keepPreviousData,
  });
  const report = reportQuery.data;

  // Not connected (or a dead grant discovered by the report call): the
  // connection card sells and runs the whole flow itself.
  if (!connected || (report && !report.connected)) {
    return <Ga4ConnectCard projectId={projectId} connected={connected} />;
  }

  const period = report
    ? formatPeriod(report.range.startDate, report.range.endDate)
    : null;
  const label = RANGES.find((option) => option.value === range)?.label;
  const vs = report
    ? `vs ${formatPeriod(report.range.prevStartDate, report.range.prevEndDate)}`
    : "";
  const grouping = view.gaGroup ?? report?.grouping ?? "day";
  const hint = report ? partialHint(report.trend, report.grouping) : null;
  const pickRange = (next: Ga4TrafficRange) => {
    if (next !== "custom") return onViewChange({ gaRange: next });
    // Custom starts from the dates on screen, for the user to adjust.
    const dates =
      view.gaStart && view.gaEnd
        ? {}
        : report
          ? { gaStart: report.range.startDate, gaEnd: report.range.endDate }
          : last28Days();
    onViewChange({ gaRange: next, ...dates });
  };

  return (
    <DashPanel
      id="traffic"
      wide
      title="Organic traffic"
      icon={<GoogleAnalyticsLogo className="size-4" />}
      meta={
        <MetaParts
          parts={["Google Analytics", custom ? period : `last ${label}`]}
        />
      }
      action={
        <>
          <Seg
            size="sm"
            label="Date range"
            value={range}
            onChange={pickRange}
            options={RANGES}
          />
          <PanelLink
            to="/p/$projectId/settings"
            params={{ projectId }}
            hash="google-analytics"
          >
            Manage
          </PanelLink>
        </>
      }
    >
      <div className="o-dash-body">
        <div className="o-dash-controls">
          {custom ? (
            <span className="o-dash-dates">
              <label className="o-field o-dash-date">
                <input
                  type="date"
                  aria-label="Start date"
                  value={view.gaStart ?? ""}
                  max={view.gaEnd}
                  aria-invalid={!datesValid || undefined}
                  onChange={(event) =>
                    onViewChange({ gaStart: event.target.value || undefined })
                  }
                />
              </label>
              <span className="o-dash-dates-to">to</span>
              <label className="o-field o-dash-date">
                <input
                  type="date"
                  aria-label="End date"
                  value={view.gaEnd ?? ""}
                  min={view.gaStart}
                  aria-invalid={!datesValid || undefined}
                  onChange={(event) =>
                    onViewChange({ gaEnd: event.target.value || undefined })
                  }
                />
              </label>
            </span>
          ) : null}
          <Legend series={SERIES} />
          {hint ? <span className="o-hint">{hint}</span> : null}
          <span className="o-grow" />
          <Seg
            size="sm"
            label="Group the chart by"
            value={grouping}
            onChange={(gaGroup) => onViewChange({ gaGroup })}
            options={GROUPINGS}
          />
        </div>
        {custom && !datesValid ? (
          <div className="o-dash-chart-empty o-dash-fill">
            Pick a start date on or before the end date.
          </div>
        ) : reportQuery.isError ? (
          <PanelError
            title="Couldn't load Google Analytics data"
            error={reportQuery.error}
            icon={WarningIcon}
            retrying={reportQuery.isFetching}
            onRetry={() => void reportQuery.refetch()}
          />
        ) : !report ? (
          <div aria-hidden>
            <div className="o-dash-stats">
              {[56, 48].map((width, index) => (
                <div key={index} className="o-stat">
                  <Ghost width={72} height={6} />
                  <Ghost width={width} height={14} className="o-dash-ghost-v" />
                </div>
              ))}
            </div>
            <div className="o-dash-ghost-chart o-short" />
          </div>
        ) : !report.totals.sessions ? (
          // A zero-session period would otherwise draw a flat line in an
          // empty box.
          <div className="o-dash-chart-empty o-dash-fill">
            No organic search traffic recorded in {period}.
          </div>
        ) : (
          <>
            <dl className="o-dash-stats">
              <Stat
                label="Sessions"
                value={formatCount(report.totals.sessions)}
              >
                <Delta
                  change={percentChange(
                    report.totals.sessions,
                    report.prevTotals.sessions,
                  )}
                  label={vs}
                />
              </Stat>
              <Stat label="Users" value={formatCount(report.totals.users)}>
                <Delta
                  change={percentChange(
                    report.totals.users,
                    report.prevTotals.users,
                  )}
                  label={vs}
                />
              </Stat>
            </dl>
            <TrendLines
              series={SERIES}
              data={report.trend}
              grouping={report.grouping}
              label={`Organic sessions and users by ${report.grouping}`}
            />
          </>
        )}
      </div>
    </DashPanel>
  );
}

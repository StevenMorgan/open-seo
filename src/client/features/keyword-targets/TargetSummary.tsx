import { fmtInt, Panel } from "@/client/components/optic";
import { GoogleConnectionCard } from "@/client/features/integrations/GoogleConnectionCard";
import type { GscCheck, RankCheck } from "./targetPagesData";
import { GSC_STATUS, RANK_STATUS, StatusLabel } from "./TargetParts";

function Metric({
  label,
  value,
  tone,
  title,
}: {
  label: string;
  value: number | undefined;
  tone: "good" | "warn" | "bad" | "none";
  title?: string;
}) {
  return (
    <div className="o-metric" title={title}>
      <dt>
        <StatusLabel tone={tone} label={label} />
      </dt>
      <dd>
        <span className={value === undefined ? "o-v o-nil" : "o-v"}>
          {value === undefined ? "–" : fmtInt(value)}
        </span>
      </dd>
    </div>
  );
}

/**
 * The two checks in numbers: how many target keywords Search Console finds
 * on target, competing, absent or silent, and how the tracked ones rank. Not
 * connected (or a lapsed connection) shows the connection card instead.
 */
export function TargetSummary({
  projectId,
  gsc,
  rank,
  range,
}: {
  projectId: string;
  gsc: GscCheck | undefined;
  rank: RankCheck | undefined;
  range: string;
}) {
  const gscCounts = gsc?.ok ? gsc.counts : undefined;
  const rankCounts = rank?.counts;
  const tracked = rankCounts
    ? rankCounts.on_target + rankCounts.other_page + rankCounts.not_ranking
    : 0;
  return (
    <Panel className="kt-summary">
      <div className="kt-summary-grid">
        <section aria-labelledby="kt-gsc-title">
          <h2 className="o-panel-title" id="kt-gsc-title">
            Search Console
            {gsc?.ok ? (
              <span className="o-count">
                {gsc.startDate} to {gsc.endDate}
              </span>
            ) : (
              <span className="o-count">{range}</span>
            )}
          </h2>
          {gsc && !gsc.ok && gsc.reason !== "api_error" ? (
            <div className="kt-connect">
              <GoogleConnectionCard provider="gsc" projectId={projectId} />
            </div>
          ) : gsc && !gsc.ok ? (
            <p className="o-notice">{gsc.message}</p>
          ) : (
            <dl className="o-metrics">
              {(
                ["on_target", "competing", "target_absent", "no_data"] as const
              ).map((status) => (
                <Metric
                  key={status}
                  label={GSC_STATUS[status].label}
                  tone={GSC_STATUS[status].tone}
                  title={GSC_STATUS[status].help}
                  value={gscCounts?.[status]}
                />
              ))}
            </dl>
          )}
        </section>
        <section aria-labelledby="kt-rank-title">
          <h2 className="o-panel-title" id="kt-rank-title">
            Rank Tracking
            <span className="o-count">latest checks, every device</span>
          </h2>
          {rankCounts && tracked === 0 ? (
            <p className="kt-quiet">
              No tracked keyword has a target yet. Add targets on a tracker, or
              track keywords that have one.
            </p>
          ) : (
            <dl className="o-metrics">
              {(["on_target", "other_page", "not_ranking"] as const).map(
                (status) => (
                  <Metric
                    key={status}
                    label={RANK_STATUS[status].label}
                    tone={RANK_STATUS[status].tone}
                    value={rankCounts?.[status]}
                  />
                ),
              )}
            </dl>
          )}
        </section>
      </div>
    </Panel>
  );
}

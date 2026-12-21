import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { WarningIcon } from "@phosphor-icons/react";
import {
  DataGrid,
  fmtInt,
  GlassDialog,
  Seg,
  SectionMessage,
  Spinner,
  type GridColumn,
} from "@/client/components/optic";
import { getCheckpointComparison } from "@/serverFunctions/keywordTargets";
import { keywordTargetsKey, type Checkpoint } from "./keywordTargetQueries";
import { fmtPosition } from "./targetPagesData";
import { GSC_STATUS, RANK_STATUS, StatusLabel } from "./TargetParts";
import { targetPath } from "./targetUrls";

type Comparison = Awaited<ReturnType<typeof getCheckpointComparison>>;
type GscRow = Extract<
  NonNullable<Comparison["gsc"]>,
  { ok: true }
>["keywords"][number];
type RankRow = NonNullable<
  Comparison["rank"]
>["trackers"][number]["rows"][number] & { id: string; tracker: string };

const WINDOWS = [
  { value: 14, label: "14 days" },
  { value: 28, label: "28 days" },
  { value: 56, label: "56 days" },
];

const nil = <span className="o-nil">–</span>;

/** A position change: fewer places is better, so a fall reads as good. */
function PositionChange({ change }: { change: number | null }) {
  if (change == null) return nil;
  if (Math.abs(change) < 0.05) return <span className="o-hint">0.0</span>;
  const better = change < 0;
  return (
    <span className="kt-change" data-tone={better ? "good" : "bad"}>
      {better ? "↑" : "↓"} {Math.abs(change).toFixed(1)}
    </span>
  );
}

function Arrow({
  before,
  after,
}: {
  before: string | number | null;
  after: string | number | null;
}) {
  return (
    <span className="kt-arrow o-tnum">
      {before ?? "–"} <span aria-label="to">→</span> {after ?? "–"}
    </span>
  );
}

const gscColumns: GridColumn<GscRow>[] = [
  {
    id: "keyword",
    header: "Keyword",
    width: "minmax(160px, 1.2fr)",
    cell: (row) => (
      <span className="kt-kw-text" title={row.targetUrl}>
        {row.keyword}
      </span>
    ),
  },
  {
    id: "position",
    header: "Position",
    width: "120px",
    align: "end",
    help: "The target page's average position before and after",
    cell: (row) => (
      <Arrow
        before={fmtPosition(row.before?.position)}
        after={fmtPosition(row.after?.position)}
      />
    ),
  },
  {
    id: "change",
    header: "Change",
    width: "80px",
    align: "end",
    cell: (row) => <PositionChange change={row.change.position} />,
  },
  {
    id: "clicks",
    header: "Target clicks",
    width: "120px",
    align: "end",
    hideBelow: 640,
    cell: (row) => (
      <Arrow
        before={row.before ? fmtInt(row.before.targetClicks) : null}
        after={row.after ? fmtInt(row.after.targetClicks) : null}
      />
    ),
  },
  {
    id: "status",
    header: "Status after",
    width: "128px",
    hideBelow: 760,
    cell: (row) => {
      if (!row.after) return nil;
      const meta = GSC_STATUS[row.after.status];
      return (
        <StatusLabel
          tone={meta.tone}
          label={meta.label}
          title={
            row.before
              ? `Before: ${GSC_STATUS[row.before.status].label}`
              : undefined
          }
        />
      );
    },
  },
];

const rankColumns: GridColumn<RankRow>[] = [
  {
    id: "keyword",
    header: "Keyword",
    width: "minmax(160px, 1.2fr)",
    cell: (row) => (
      <span className="kt-kw-text" title={row.targetUrl}>
        {row.keyword}
      </span>
    ),
  },
  {
    id: "device",
    header: "Device",
    width: "84px",
    cell: (row) => (row.device === "desktop" ? "Desktop" : "Mobile"),
  },
  {
    id: "position",
    header: "Position",
    width: "120px",
    align: "end",
    help: "The latest check before the checkpoint's day, and the latest since",
    cell: (row) => (
      <Arrow
        before={row.before?.position ?? null}
        after={row.after?.position ?? null}
      />
    ),
  },
  {
    id: "status",
    header: "Status after",
    width: "128px",
    hideBelow: 640,
    cell: (row) => {
      if (!row.after) return nil;
      const meta = RANK_STATUS[row.after.status];
      return (
        <StatusLabel
          tone={meta.tone}
          label={meta.label}
          title={
            row.after.rankingUrl
              ? `Ranking page: ${targetPath(row.after.rankingUrl)}`
              : undefined
          }
        />
      );
    },
  },
];

/**
 * "Around a checkpoint": the same number of days before and after its date,
 * for the keywords whose targets it covers, from Search Console and from the
 * last rank check on each side.
 */
export function CheckpointCompareDialog({
  projectId,
  checkpoint,
  onClose,
}: {
  projectId: string;
  checkpoint: Checkpoint;
  onClose: () => void;
}) {
  const [windowDays, setWindowDays] = useState(28);
  const query = useQuery({
    queryKey: [
      ...keywordTargetsKey(projectId),
      "compare",
      checkpoint.id,
      windowDays,
    ],
    queryFn: () =>
      getCheckpointComparison({
        data: { projectId, checkpointId: checkpoint.id, windowDays },
      }),
    placeholderData: keepPreviousData,
  });
  const data = query.data;
  const gsc = data?.gsc;
  const rankRows: RankRow[] = (data?.rank?.trackers ?? []).flatMap((tracker) =>
    tracker.rows.map((row) => ({
      ...row,
      id: `${tracker.trackerId}:${row.keyword}:${row.device}`,
      tracker: tracker.domain,
    })),
  );

  return (
    <GlassDialog
      className="o-area-keyword-targets kt-compare"
      size="wide"
      closeButton
      title={`Before and after: ${checkpoint.label}`}
      description={`${checkpoint.date} · ${
        checkpoint.pages.length === 0
          ? "the whole site"
          : `${checkpoint.pages.length} ${checkpoint.pages.length === 1 ? "page" : "pages"}`
      }${data ? ` · ${fmtInt(data.keywordCount)} target keywords` : ""}`}
      onClose={onClose}
    >
      <div className="o-dialog-main">
        <div className="o-sub-head">
          <span className="o-hint">
            {gsc?.ok
              ? `Search Console: ${gsc.before.startDate} to ${gsc.before.endDate}, then ${
                  gsc.after
                    ? `${gsc.after.startDate} to ${gsc.after.endDate}`
                    : "no days after yet"
                }${gsc.note ? ` · ${gsc.note}` : ""}`
              : "The same number of days on each side of the checkpoint"}
          </span>
          <Seg
            size="sm"
            label="Days on each side"
            value={windowDays}
            onChange={setWindowDays}
            options={WINDOWS}
          />
        </div>
        {query.isPending ? (
          <div className="kt-wait">
            <Spinner size="xs" /> Comparing
          </div>
        ) : query.isError ? (
          <SectionMessage
            icon={WarningIcon}
            tone="bad"
            title="Couldn't compare"
          >
            Try again in a moment.
          </SectionMessage>
        ) : (
          <>
            <section>
              <div className="o-sub-head">
                <h3 className="o-sub-title">Search Console</h3>
              </div>
              {gsc && !gsc.ok ? (
                <p className="o-notice">{gsc.message}</p>
              ) : gsc && gsc.keywords.length > 0 ? (
                <DataGrid
                  label="Search Console before and after"
                  columns={gscColumns}
                  rows={gsc.keywords}
                  getRowId={(row) => row.keyword}
                />
              ) : (
                <p className="kt-quiet">No target keywords to compare.</p>
              )}
            </section>
            <section>
              <div className="o-sub-head">
                <h3 className="o-sub-title">Rank Tracking</h3>
              </div>
              {rankRows.length > 0 ? (
                <DataGrid
                  label="Rank Tracking before and after"
                  columns={rankColumns}
                  rows={rankRows}
                  getRowId={(row) => row.id}
                />
              ) : (
                <p className="kt-quiet">
                  No tracked keyword with a target here was checked on both
                  sides of the checkpoint.
                </p>
              )}
            </section>
          </>
        )}
      </div>
    </GlassDialog>
  );
}

import type { ReactNode } from "react";
import {
  ArrowSquareOutIcon,
  ArrowsLeftRightIcon,
  PencilSimpleIcon,
  StarIcon,
} from "@phosphor-icons/react";
import { DataGrid, fmtInt, type GridColumn } from "@/client/components/optic";
import { safeHttpUrl } from "@/shared/safe-url";
import {
  fmtPosition,
  fmtShare,
  type Device,
  type TargetGridRow,
} from "./targetPagesData";
import {
  GscStatusLabel,
  RANK_STATUS,
  rankStatusText,
  StatusLabel,
} from "./TargetParts";
import { targetPath } from "./targetUrls";

const nil = <span className="o-nil">–</span>;

function keywordCell(
  row: TargetGridRow,
  fn: (row: Extract<TargetGridRow, { kind: "keyword" }>) => ReactNode,
) {
  return row.kind === "keyword" ? fn(row) : null;
}

function PageName({ row }: { row: Extract<TargetGridRow, { kind: "page" }> }) {
  const { page } = row;
  const count = page.keywords.length;
  return (
    <span className="kt-page-name">
      <span className="kt-page-path" title={page.url}>
        {targetPath(page.url)}
      </span>
      <span className="o-hint o-tnum">
        {fmtInt(count)} {count === 1 ? "keyword" : "keywords"}
        {row.issues > 0 ? ` · ${fmtInt(row.issues)} to check` : ""}
      </span>
    </span>
  );
}

function RankCell({
  row,
  device,
}: {
  row: Extract<TargetGridRow, { kind: "keyword" }>;
  device: Device;
}) {
  const check = row.rank?.[device];
  if (!check) return nil;
  const meta = RANK_STATUS[check.status];
  return (
    <StatusLabel
      tone={meta.tone}
      label={check.position == null ? meta.label : String(check.position)}
      title={rankStatusText(check)}
    />
  );
}

/**
 * Keywords grouped by target page: each page, then its keywords with their
 * Search Console and Rank Tracking checks. Clicking a keyword opens its daily
 * chart.
 */
export function TargetPagesTable({
  rows,
  devices,
  gscConnected,
  currentId,
  onOpen,
  onEdit,
  onMove,
}: {
  rows: TargetGridRow[];
  devices: Device[];
  /** Without Search Console, its columns would only hold dashes. */
  gscConnected: boolean;
  currentId: string | null;
  onOpen: (row: Extract<TargetGridRow, { kind: "keyword" }>) => void;
  onEdit: (row: Extract<TargetGridRow, { kind: "keyword" }>) => void;
  onMove: (url: string) => void;
}) {
  const columns: GridColumn<TargetGridRow>[] = [
    {
      id: "keyword",
      header: "Page / keyword",
      width: "minmax(220px, 1.4fr)",
      cell: (row) =>
        row.kind === "page" ? (
          <PageName row={row} />
        ) : (
          <span className="kt-kw" title={row.target.notes ?? undefined}>
            {row.target.isPrimary ? (
              <StarIcon
                weight="fill"
                className="kt-primary"
                aria-label="Primary keyword"
              />
            ) : null}
            <span className="kt-kw-text">{row.target.keyword}</span>
          </span>
        ),
    },
    ...(gscConnected
      ? [
          {
            id: "gsc",
            header: "Search Console",
            width: "136px",
            help: "Which of the site's pages earned the keyword's impressions in the period",
            cell: (row: TargetGridRow) =>
              keywordCell(row, (kw) =>
                kw.gsc ? <GscStatusLabel status={kw.gsc.status} /> : nil,
              ),
          },
          {
            id: "position",
            header: "Position",
            width: "84px",
            align: "end" as const,
            help: "The target page's average position for the keyword",
            cell: (row: TargetGridRow) =>
              keywordCell(row, (kw) =>
                fmtPosition(kw.gsc?.targetPage.position),
              ),
          },
          {
            id: "share",
            header: "Share",
            width: "72px",
            align: "end" as const,
            hideBelow: 640,
            help: "The target page's share of the keyword's impressions",
            cell: (row: TargetGridRow) =>
              keywordCell(row, (kw) =>
                kw.gsc && kw.gsc.impressions > 0
                  ? fmtShare(kw.gsc.targetPage.share)
                  : nil,
              ),
          },
          {
            id: "other",
            header: "Top other page",
            width: "minmax(140px, 1fr)",
            hideBelow: 900,
            help: "The page with the most impressions for the keyword when it isn't the target",
            cell: (row: TargetGridRow) =>
              keywordCell(row, (kw) => {
                const other = kw.gsc?.topOtherPage;
                if (!other) return nil;
                return (
                  <span
                    className="kt-other"
                    title={`${other.url}\n${fmtShare(other.share)} of impressions, position ${fmtPosition(other.position)}`}
                  >
                    <span className="kt-path">{targetPath(other.url)}</span>
                    <span className="o-hint o-tnum">
                      {fmtShare(other.share)}
                    </span>
                  </span>
                );
              }),
          },
        ]
      : []),
    ...devices.map((device) => ({
      id: device,
      header: device === "desktop" ? "Desktop rank" : "Mobile rank",
      width: "116px",
      hideBelow: 760,
      help: "The latest Rank Tracking check: the position when the target page ranks, or what ranked instead",
      cell: (row: TargetGridRow) =>
        keywordCell(row, (kw) => <RankCell row={kw} device={device} />),
    })),
  ];

  return (
    <DataGrid
      label="Target pages and their keywords"
      columns={columns}
      rows={rows}
      getRowId={(row) => row.id}
      isChildRow={(row) => row.kind === "keyword"}
      currentRowId={currentId}
      onRowOpen={(row) => {
        if (row.kind === "keyword") onOpen(row);
      }}
      actionsWidth="72px"
      rowActions={(row) =>
        row.kind === "page" ? (
          <>
            <button
              type="button"
              className="o-btn o-btn-quiet o-sm o-icon-btn"
              aria-label={`Move the keywords on ${row.page.url}`}
              title="Move these keywords to another page"
              tabIndex={-1}
              onClick={() => onMove(row.page.url)}
            >
              <ArrowsLeftRightIcon aria-hidden />
            </button>
            {safeHttpUrl(row.page.url) ? (
              <a
                className="o-btn o-btn-quiet o-sm o-icon-btn"
                href={safeHttpUrl(row.page.url) ?? undefined}
                target="_blank"
                rel="noreferrer"
                aria-label={`Open ${row.page.url}`}
                title="Open the page"
                tabIndex={-1}
              >
                <ArrowSquareOutIcon aria-hidden />
              </a>
            ) : null}
          </>
        ) : (
          <button
            type="button"
            className="o-btn o-btn-quiet o-sm o-icon-btn"
            aria-label={`Edit the target of ${row.target.keyword}`}
            title="Edit target"
            tabIndex={-1}
            onClick={() => onEdit(row)}
          >
            <PencilSimpleIcon aria-hidden />
          </button>
        )
      }
    />
  );
}

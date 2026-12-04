import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { CrosshairIcon, PlusIcon, WarningIcon } from "@phosphor-icons/react";
import {
  fmtInt,
  PageFrame,
  PageHead,
  Panel,
  PanelHead,
  SectionMessage,
  Seg,
} from "@/client/components/optic";
import { RANGE_LABELS } from "@/client/features/search-performance/ScopeBar";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import type { TimeGrouping } from "@/shared/time-grouping";
import {
  getKeywordTargetGscCheck,
  getKeywordTargetRankCheck,
} from "@/serverFunctions/keywordTargets";
import {
  SEARCH_PERFORMANCE_RANGES,
  type SearchPerformanceDateRange,
} from "@/types/schemas/search-performance";
import { AddTargetsDialog } from "./AddTargetsDialog";
import { CheckpointsPanel } from "./CheckpointsPanel";
import { ExclusionsPanel } from "./ExclusionsPanel";
import { KeywordTargetDialog } from "./KeywordTargetDialog";
import {
  keywordTargetsKey,
  keywordTargetsQueryOptions,
} from "./keywordTargetQueries";
import { MovePageDialog } from "./MovePageDialog";
import { TargetEditorDialog } from "./TargetEditorDialog";
import {
  buildTargetRows,
  marketTrackers,
  trackedDevices,
  type TargetGridRow,
} from "./targetPagesData";
import { TargetPagesTable } from "./TargetPagesTable";
import { TargetSummary } from "./TargetSummary";

type KeywordRow = Extract<TargetGridRow, { kind: "keyword" }>;

const RANGE_OPTIONS = SEARCH_PERFORMANCE_RANGES.map((value) => ({
  value,
  label: RANGE_LABELS[value],
}));

/**
 * Target pages: every keyword grouped under the page that should rank for
 * it, checked against Search Console (which pages earned its impressions)
 * and Rank Tracking (which page ranked on the latest check), with the
 * project's checkpoints and excluded URLs beside them.
 */
export function TargetPagesPage({
  projectId,
  range,
  onRangeChange,
  grouping,
  onGroupingChange,
}: {
  projectId: string;
  range: SearchPerformanceDateRange;
  onRangeChange: (range: SearchPerformanceDateRange) => void;
  /** A keyword chart's day, week or month, when someone has picked one. */
  grouping: TimeGrouping | undefined;
  onGroupingChange: (grouping: TimeGrouping) => void;
}) {
  const targets = useQuery(keywordTargetsQueryOptions(projectId));
  const hasTargets = (targets.data?.targets.length ?? 0) > 0;
  const gsc = useQuery({
    queryKey: [...keywordTargetsKey(projectId), "gsc", range],
    queryFn: () =>
      getKeywordTargetGscCheck({ data: { projectId, dateRange: range } }),
    enabled: hasTargets,
    placeholderData: keepPreviousData,
  });
  const rank = useQuery({
    queryKey: [...keywordTargetsKey(projectId), "rank"],
    queryFn: () => getKeywordTargetRankCheck({ data: { projectId } }),
    enabled: hasTargets,
  });

  const [opened, setOpened] = useState<KeywordRow | null>(null);
  const [editing, setEditing] = useState<KeywordRow | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const trackers = useMemo(
    () => marketTrackers(rank.data, targets.data?.market),
    [rank.data, targets.data?.market],
  );
  const rows = useMemo(
    () =>
      targets.data ? buildTargetRows(targets.data, gsc.data, trackers) : [],
    [targets.data, gsc.data, trackers],
  );
  const pages = targets.data?.pages ?? [];

  return (
    <div className="o-area-keyword-targets kt-page">
      <PageFrame
        head={
          <PageHead
            title="Target Pages"
            description="The page each keyword should rank with, checked against Search Console and Rank Tracking."
            actions={
              <>
                <Seg
                  size="sm"
                  label="Search Console period"
                  value={range}
                  onChange={onRangeChange}
                  options={RANGE_OPTIONS}
                />
                <button
                  type="button"
                  className="o-btn o-btn-primary o-sm"
                  onClick={() => setAdding(true)}
                >
                  <PlusIcon aria-hidden />
                  Add targets
                </button>
              </>
            }
          />
        }
      >
        {hasTargets ? (
          <TargetSummary
            projectId={projectId}
            gsc={gsc.data}
            rank={rank.data}
            range={RANGE_LABELS[range]}
          />
        ) : null}

        <Panel className="o-results" labelledBy="kt-pages-title">
          <PanelHead
            id="kt-pages-title"
            title="Target pages"
            count={
              hasTargets && targets.data
                ? `${fmtInt(pages.length)} ${pages.length === 1 ? "page" : "pages"} · ${fmtInt(targets.data.targets.length)} keywords`
                : undefined
            }
          />
          {targets.isPending ? (
            <div className="o-tbl o-skeleton" aria-hidden>
              {[60, 44, 52, 38].map((width) => (
                <div key={width} className="o-row">
                  <span className="o-cell">
                    <span className="o-ghost" style={{ width: `${width}%` }} />
                  </span>
                </div>
              ))}
            </div>
          ) : targets.isError ? (
            <SectionMessage
              icon={WarningIcon}
              tone="bad"
              title="Target pages didn't load"
              divider
            >
              {getStandardErrorMessage(targets.error, "Try again in a moment.")}
            </SectionMessage>
          ) : !hasTargets ? (
            <SectionMessage
              icon={CrosshairIcon}
              title="No target pages yet"
              divider
              actions={
                <>
                  <button
                    type="button"
                    className="o-btn o-btn-primary o-sm"
                    onClick={() => setAdding(true)}
                  >
                    Add targets
                  </button>
                  <Link
                    to="/p/$projectId/saved"
                    params={{ projectId }}
                    className="o-btn o-btn-secondary o-sm"
                  >
                    Open Saved Keywords
                  </Link>
                </>
              }
            >
              Give each keyword the page that should rank for it. Then this page
              shows whether Google ranks that page, or another one.
            </SectionMessage>
          ) : (
            <TargetPagesTable
              rows={rows}
              devices={trackedDevices(trackers)}
              gscConnected={gsc.data?.ok !== false}
              currentId={opened?.id ?? null}
              onOpen={setOpened}
              onEdit={setEditing}
              onMove={setMoving}
            />
          )}
        </Panel>

        <div className="kt-side">
          <CheckpointsPanel projectId={projectId} pages={pages} />
          <ExclusionsPanel projectId={projectId} />
        </div>
      </PageFrame>

      {opened ? (
        <KeywordTargetDialog
          projectId={projectId}
          row={opened}
          range={range}
          grouping={grouping}
          onGroupingChange={onGroupingChange}
          onEdit={() => {
            setEditing(opened);
            setOpened(null);
          }}
          onClose={() => setOpened(null)}
        />
      ) : null}
      {editing ? (
        <TargetEditorDialog
          projectId={projectId}
          rows={[{ keyword: editing.target.keyword }]}
          target={editing.target}
          onClose={() => setEditing(null)}
        />
      ) : null}
      {moving ? (
        <MovePageDialog
          projectId={projectId}
          fromUrl={moving}
          keywordCount={
            pages.find((page) => page.url === moving)?.keywords.length ?? 0
          }
          onClose={() => setMoving(null)}
        />
      ) : null}
      {adding ? (
        <AddTargetsDialog
          projectId={projectId}
          onClose={() => setAdding(false)}
        />
      ) : null}
    </div>
  );
}

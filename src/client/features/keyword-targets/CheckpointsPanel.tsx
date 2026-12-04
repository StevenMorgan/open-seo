import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowsHorizontalIcon,
  FlagIcon,
  PlusIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import {
  ConfirmAction,
  DataGrid,
  Panel,
  PanelHead,
  SectionMessage,
  type GridColumn,
} from "@/client/components/optic";
import { deleteCheckpoint } from "@/serverFunctions/keywordTargets";
import { CheckpointCompareDialog } from "./CheckpointCompareDialog";
import { CheckpointDialog } from "./CheckpointDialog";
import {
  checkpointsQueryOptions,
  keywordTargetsKey,
  type Checkpoint,
} from "./keywordTargetQueries";
import type { TargetPage } from "./targetPagesData";
import { targetPath } from "./targetUrls";

const columns: GridColumn<Checkpoint>[] = [
  {
    id: "date",
    header: "Date",
    width: "104px",
    cell: (row) => <span className="o-tnum">{row.date}</span>,
  },
  {
    id: "label",
    header: "Change",
    width: "minmax(160px, 1fr)",
    cell: (row) => (
      <span className="kt-cp" title={row.notes ?? undefined}>
        <span className="kt-kw-text">{row.label}</span>
        {row.notes ? <span className="o-hint">{row.notes}</span> : null}
      </span>
    ),
  },
  {
    id: "covers",
    header: "Covers",
    width: "minmax(120px, 0.6fr)",
    hideBelow: 560,
    cell: (row) =>
      row.pages.length === 0 ? (
        <span className="o-hint">Whole site</span>
      ) : (
        <span
          className="kt-path"
          title={row.pages.map((page) => page.url).join("\n")}
        >
          {row.pages.length === 1
            ? targetPath(row.pages[0].url)
            : `${row.pages.length} pages`}
        </span>
      ),
  },
];

/** Dated site changes: drawn on charts, and compared before and after. */
export function CheckpointsPanel({
  projectId,
  pages,
}: {
  projectId: string;
  pages: TargetPage[];
}) {
  const queryClient = useQueryClient();
  const checkpoints = useQuery(checkpointsQueryOptions(projectId));
  const [adding, setAdding] = useState(false);
  const [comparing, setComparing] = useState<Checkpoint | null>(null);
  const [deleting, setDeleting] = useState<Checkpoint | null>(null);
  const remove = useMutation({
    mutationFn: (checkpointId: string) =>
      deleteCheckpoint({ data: { projectId, checkpointId } }),
    onSuccess: () => {
      setDeleting(null);
      void queryClient.invalidateQueries({
        queryKey: keywordTargetsKey(projectId),
      });
    },
  });
  const rows = checkpoints.data ?? [];

  return (
    <Panel className="o-results kt-side-panel" labelledBy="kt-cp-title">
      <PanelHead
        id="kt-cp-title"
        title="Checkpoints"
        count={checkpoints.data ? rows.length : undefined}
        actions={
          <button
            type="button"
            className="o-btn o-btn-secondary o-sm"
            onClick={() => setAdding(true)}
          >
            <PlusIcon aria-hidden />
            Add checkpoint
          </button>
        }
      />
      {checkpoints.data && rows.length === 0 ? (
        <SectionMessage
          icon={FlagIcon}
          title="No checkpoints yet"
          compact
          divider
        >
          Note the day a change went live, such as a relaunch or a set of
          redirects, to see it on charts and compare before and after.
        </SectionMessage>
      ) : rows.length > 0 ? (
        <DataGrid
          label="Checkpoints"
          columns={columns}
          rows={rows}
          getRowId={(row) => row.id}
          onRowOpen={setComparing}
          actionsWidth="72px"
          rowActions={(row) => (
            <>
              <button
                type="button"
                className="o-btn o-btn-quiet o-sm o-icon-btn"
                aria-label={`Compare before and after ${row.label}`}
                title="Compare before and after"
                tabIndex={-1}
                onClick={() => setComparing(row)}
              >
                <ArrowsHorizontalIcon aria-hidden />
              </button>
              <button
                type="button"
                className="o-btn o-btn-quiet o-sm o-icon-btn"
                aria-label={`Delete ${row.label}`}
                title="Delete checkpoint"
                tabIndex={-1}
                onClick={() => setDeleting(row)}
              >
                <TrashIcon aria-hidden />
              </button>
            </>
          )}
        />
      ) : null}
      {adding ? (
        <CheckpointDialog
          projectId={projectId}
          pages={pages}
          onClose={() => setAdding(false)}
        />
      ) : null}
      {comparing ? (
        <CheckpointCompareDialog
          projectId={projectId}
          checkpoint={comparing}
          onClose={() => setComparing(null)}
        />
      ) : null}
      {deleting ? (
        <ConfirmAction
          title={`Delete “${deleting.label}”?`}
          confirmLabel="Delete checkpoint"
          pending={remove.isPending}
          onConfirm={() => remove.mutate(deleting.id)}
          onClose={() => setDeleting(null)}
        >
          It disappears from charts and comparisons. Targets and rankings stay
          as they are.
        </ConfirmAction>
      ) : null}
    </Panel>
  );
}

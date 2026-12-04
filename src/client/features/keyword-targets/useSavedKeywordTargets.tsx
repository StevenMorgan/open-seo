import { useState } from "react";
import type { SavedKeywordRow } from "@/types/keywords";
import {
  toastTargetResult,
  useSetKeywordTargets,
} from "./keywordTargetQueries";
import { setTargetsByMarket, TargetEditorDialog } from "./TargetEditorDialog";
import {
  matchesTargetFilter,
  TargetFilterMenu,
  targetFilterInput,
  type TargetFilter,
} from "./TargetFilterMenu";

function editRows(rows: SavedKeywordRow[]) {
  return rows.map((row) => ({
    keyword: row.keyword,
    market: { locationCode: row.locationCode, languageCode: row.languageCode },
  }));
}

/**
 * Target pages on the Saved Keywords page: the filter (kept in the URL by the
 * page), the editor for one row or a selection, and clearing a selection.
 */
export function useSavedKeywordTargets(
  projectId: string,
  filter: TargetFilter,
  setSearch: (update: { target?: string; page?: number }) => void,
) {
  const [editing, setEditing] = useState<SavedKeywordRow[] | null>(null);
  const setTargets = useSetKeywordTargets(projectId);

  const clear = (rows: SavedKeywordRow[], onCleared: () => void) =>
    void setTargetsByMarket(
      editRows(rows.filter((row) => row.target)),
      (market, keywords) =>
        setTargets.mutateAsync({ ...market, clear: keywords }),
    )
      .then((result) => {
        onCleared();
        toastTargetResult(result);
      })
      .catch(() => undefined);

  return {
    /** The saved keywords query's target filter. */
    input: targetFilterInput(filter),
    matches: (row: SavedKeywordRow) => matchesTargetFilter(row, filter),
    edit: setEditing,
    clear,
    filterMenu: (
      <TargetFilterMenu
        projectId={projectId}
        value={filter}
        onChange={(target) => setSearch({ target, page: undefined })}
      />
    ),
    dialog: editing ? (
      <TargetEditorDialog
        projectId={projectId}
        rows={editRows(editing)}
        target={editing.length === 1 ? editing[0].target : null}
        onClose={() => setEditing(null)}
      />
    ) : null,
  };
}

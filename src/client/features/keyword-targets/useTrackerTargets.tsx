import { useState } from "react";
import type {
  RankTrackingConfig,
  RankTrackingRow,
} from "@/types/schemas/rank-tracking";
import { useProjectDomain } from "./keywordTargetQueries";
import { TargetEditorDialog } from "./TargetEditorDialog";
import { bareHost } from "./targetUrls";

/**
 * Target pages on a rank tracker. Only a tracker for the project's own site
 * has them: a competitor's ranking page can never be the project's page.
 */
export function useTrackerTargets(
  projectId: string,
  config: RankTrackingConfig,
) {
  const domain = useProjectDomain(projectId);
  const [editing, setEditing] = useState<RankTrackingRow | null>(null);
  const ownSite =
    Boolean(domain) && bareHost(domain ?? "") === bareHost(config.domain);
  return {
    ownSite,
    edit: ownSite ? setEditing : undefined,
    dialog: editing ? (
      <TargetEditorDialog
        projectId={projectId}
        rows={[
          {
            keyword: editing.keyword,
            market: {
              locationCode: config.locationCode,
              languageCode: config.languageCode,
            },
          },
        ]}
        target={editing.target ?? null}
        onClose={() => setEditing(null)}
      />
    ) : null,
  };
}

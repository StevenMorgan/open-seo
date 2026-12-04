import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ChartMarker } from "@/client/features/rank-tracking/optic/PositionChart";
import { checkpointsQueryOptions } from "./keywordTargetQueries";
import { targetPath } from "./targetUrls";

/**
 * Checkpoints to draw on a keyword's chart: those for the whole project, and
 * those that list the keyword's target page.
 */
export function useCheckpointMarkers(
  projectId: string,
  targetUrl: string | null | undefined,
): ChartMarker[] {
  const { data } = useQuery(checkpointsQueryOptions(projectId));
  return useMemo(() => {
    const path = targetUrl ? targetPath(targetUrl) : null;
    return (data ?? [])
      .filter(
        (checkpoint) =>
          checkpoint.pages.length === 0 ||
          checkpoint.pages.some((page) => targetPath(page.url) === path),
      )
      .map((checkpoint) => ({
        t: Date.parse(`${checkpoint.date}T00:00:00Z`),
        label: checkpoint.label,
      }));
  }, [data, targetUrl]);
}

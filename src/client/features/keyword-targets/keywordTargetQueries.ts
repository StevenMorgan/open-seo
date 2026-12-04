import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { toast } from "sonner";
import { projectsQueryOptions } from "@/client/features/projects/projectQueries";
import {
  getKeywordTargets,
  listCheckpoints,
  setKeywordTargets,
} from "@/serverFunctions/keywordTargets";

export type TargetMarket = { locationCode: number; languageCode: string };
export type SetTargetsInput = Omit<
  Parameters<typeof setKeywordTargets>[0]["data"],
  "projectId"
>;
export type SetTargetsResult = Awaited<ReturnType<typeof setKeywordTargets>>;
export type TargetRejection = SetTargetsResult["rejected"][number];
export type Checkpoint = Awaited<ReturnType<typeof listCheckpoints>>[number];

/** Every keyword-target query of a project sits under this key. */
export const keywordTargetsKey = (projectId: string) =>
  ["keywordTargets", projectId] as const;

/** The project's targets in its own market, grouped by page. */
export const keywordTargetsQueryOptions = (projectId: string) =>
  queryOptions({
    queryKey: [...keywordTargetsKey(projectId), "targets"],
    queryFn: () => getKeywordTargets({ data: { projectId } }),
  });

export const checkpointsQueryOptions = (projectId: string) =>
  queryOptions({
    queryKey: [...keywordTargetsKey(projectId), "checkpoints"],
    queryFn: () => listCheckpoints({ data: { projectId } }),
  });

/** The project's domain: targets must be on it. */
export function useProjectDomain(projectId: string) {
  const projects = useQuery(projectsQueryOptions());
  return projects.data?.find((project) => project.id === projectId)?.domain;
}

/** Targets show on saved keywords, trackers and the Target pages page. */
export function invalidateTargetViews(
  queryClient: QueryClient,
  projectId: string,
) {
  for (const key of [
    "keywordTargets",
    "savedKeywords",
    "rankTrackingResults",
  ]) {
    void queryClient.invalidateQueries({ queryKey: [key, projectId] });
  }
}

function plural(count: number, one: string, many = `${one}s`) {
  return `${count} ${count === 1 ? one : many}`;
}

/** "Set 3 targets, cleared 1" for a toast. */
export function describeTargetChanges(result: SetTargetsResult): string {
  const parts = [
    result.set > 0 ? `Set ${plural(result.set, "target")}` : null,
    result.cleared > 0 ? `cleared ${plural(result.cleared, "target")}` : null,
    result.moved > 0 ? `moved ${plural(result.moved, "keyword")}` : null,
  ].filter(Boolean);
  const text = parts.join(", ");
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "No changes";
}

/**
 * Writes targets and refreshes every view that shows them. Rejected rows
 * (off the project's domain, a second primary) come back in the result for
 * the caller to show; the rest are already saved.
 */
export function useSetKeywordTargets(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: SetTargetsInput) =>
      setKeywordTargets({ data: { projectId, ...input } }),
    onSuccess: () => invalidateTargetViews(queryClient, projectId),
  });
}

/** A toast for a write that has no dialog to show its rejections in. */
export function toastTargetResult(result: SetTargetsResult) {
  if (result.rejected.length === 0) {
    toast.success(describeTargetChanges(result));
    return;
  }
  const first = result.rejected[0];
  toast.warning(
    `${describeTargetChanges(result)}. ${plural(result.rejected.length, "row")} not applied: ${first.keyword ?? first.url ?? ""} ${first.reason}`.trim(),
  );
}

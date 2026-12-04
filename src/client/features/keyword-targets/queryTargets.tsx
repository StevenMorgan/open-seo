import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import { WarningIcon } from "@phosphor-icons/react";
import type { GridColumn } from "@/client/components/optic";
import { keywordTargetsQueryOptions } from "./keywordTargetQueries";
import type { KeywordTarget } from "./targetPagesData";
import { bareHost, targetPath } from "./targetUrls";

type TargetOf = (query: string) => KeywordTarget | undefined;

/**
 * The project's target pages by keyword, for Search Console rows: one
 * request for every target, matched by the lowercased query. Null until
 * loaded, or when the project has no targets, so callers add no column.
 */
export function useQueryTargets(): TargetOf | null {
  const { projectId } = useParams({ strict: false });
  const { data } = useQuery({
    ...keywordTargetsQueryOptions(projectId ?? ""),
    enabled: Boolean(projectId),
  });
  return useMemo(() => {
    if (!data || data.targets.length === 0) return null;
    const byKeyword = new Map(data.targets.map((row) => [row.keyword, row]));
    return (query) => byKeyword.get(query.trim().toLowerCase());
  }, [data]);
}

function samePage(a: string, b: string) {
  return bareHost(a) === bareHost(b) && targetPath(a) === targetPath(b);
}

/**
 * A Target page column for Search Console rows. With `pageOf`, the row shows
 * a page for the query, and a target that isn't that page is flagged.
 */
export function queryTargetColumn<T>(
  targetOf: TargetOf,
  queryOf: (row: T) => string,
  pageOf?: (row: T) => string,
): GridColumn<T> {
  return {
    id: "target",
    header: "Target page",
    width: "minmax(120px, 0.7fr)",
    hideBelow: 820,
    help: "The page that should rank for the query, from Target Pages",
    cell: (row) => {
      const target = targetOf(queryOf(row));
      if (!target) return <span className="o-nil">–</span>;
      const shown = pageOf?.(row);
      const competing = shown ? !samePage(shown, target.url) : false;
      return (
        <span
          className="kt-query-target"
          data-competing={competing ? "" : undefined}
          title={
            competing
              ? `Google shows ${targetPath(shown ?? "")} for this query, not the target ${targetPath(target.url)}`
              : target.url
          }
        >
          {competing ? <WarningIcon aria-label="Not the target page" /> : null}
          <span className="kt-path">{targetPath(target.url)}</span>
        </span>
      );
    },
  };
}

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CrosshairIcon } from "@phosphor-icons/react";
import { FilterChip } from "@/client/components/optic";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/client/components/ui/dropdown-menu";
import { keywordTargetsQueryOptions } from "./keywordTargetQueries";
import { targetPath } from "./targetUrls";

/** "any": has a target, "none": has none, anything else: that page's URL. */
export type TargetFilter = string | undefined;

export function targetFilterInput(filter: TargetFilter): {
  hasTarget?: boolean;
  targetUrl?: string;
} {
  if (!filter) return {};
  if (filter === "any") return { hasTarget: true };
  if (filter === "none") return { hasTarget: false };
  return { targetUrl: filter };
}

function filterLabel(filter: string) {
  if (filter === "any") return "Has a target";
  if (filter === "none") return "No target";
  return targetPath(filter);
}

/** Narrows saved keywords to those with a target, without, or on one page. */
export function TargetFilterMenu({
  projectId,
  value,
  onChange,
}: {
  projectId: string;
  value: TargetFilter;
  onChange: (value: TargetFilter) => void;
}) {
  const [open, setOpen] = useState(false);
  const targetsQuery = useQuery({
    ...keywordTargetsQueryOptions(projectId),
    enabled: open || Boolean(value),
  });
  const pages = targetsQuery.data?.pages ?? [];

  return (
    <>
      {value ? (
        <FilterChip
          name="Target"
          value={filterLabel(value)}
          onEdit={() => setOpen(true)}
          onRemove={() => onChange(undefined)}
        />
      ) : null}
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger
          render={<button type="button" className="o-btn o-btn-quiet o-sm" />}
        >
          <CrosshairIcon aria-hidden />
          Target page
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          sideOffset={8}
          className="max-h-96 w-72 overflow-y-auto p-1.5"
        >
          <DropdownMenuRadioGroup
            value={value ?? ""}
            onValueChange={(next: string) => onChange(next || undefined)}
          >
            <DropdownMenuRadioItem closeOnClick value="">
              Any keyword
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem closeOnClick value="any">
              Has a target
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem closeOnClick value="none">
              No target
            </DropdownMenuRadioItem>
            {pages.length > 0 ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Targets this page</DropdownMenuLabel>
                  {pages.map((page) => (
                    <DropdownMenuRadioItem
                      key={page.targetKey}
                      value={page.url}
                      title={page.url}
                    >
                      <span className="truncate">{targetPath(page.url)}</span>
                      <span className="ml-auto text-(--o-ink-3) tabular-nums">
                        {page.keywords.length}
                      </span>
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuGroup>
              </>
            ) : null}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

/** The same filter on rows already loaded, for the filter sheet's counts. */
export function matchesTargetFilter(
  row: { target?: { url: string } | null },
  filter: TargetFilter,
) {
  if (!filter) return true;
  if (filter === "any") return Boolean(row.target);
  if (filter === "none") return !row.target;
  // The server compares URL keys; the URLs it stores are already cleaned,
  // so the same string is close enough for a count.
  return row.target?.url === filter;
}

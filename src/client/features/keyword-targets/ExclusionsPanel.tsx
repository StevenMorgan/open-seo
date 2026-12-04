import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ProhibitIcon, XIcon } from "@phosphor-icons/react";
import {
  Btn,
  Panel,
  PanelHead,
  Seg,
  SectionMessage,
} from "@/client/components/optic";
import {
  getKeywordTargetExclusions,
  updateKeywordTargetExclusions,
} from "@/serverFunctions/keywordTargets";
import { keywordTargetsKey } from "./keywordTargetQueries";

type Mode = "contains" | "regex";
type Exclusion = { pattern: string; mode: Mode };

const MODES = [
  { value: "contains" as const, label: "Contains" },
  { value: "regex" as const, label: "Regex" },
];

/**
 * URL patterns that never count as a competing page in the Search Console
 * check: pagination, internal search, a blog the site is happy to rank.
 */
export function ExclusionsPanel({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const exclusions = useQuery({
    queryKey: [...keywordTargetsKey(projectId), "exclusions"],
    queryFn: () => getKeywordTargetExclusions({ data: { projectId } }),
  });
  const [pattern, setPattern] = useState("");
  const [mode, setMode] = useState<Mode>("contains");
  const update = useMutation({
    mutationFn: (change: { add?: Exclusion[]; remove?: Exclusion[] }) =>
      updateKeywordTargetExclusions({ data: { projectId, ...change } }),
    onSuccess: () => {
      // The Search Console check reads exclusions, so it reruns too.
      void queryClient.invalidateQueries({
        queryKey: keywordTargetsKey(projectId),
      });
    },
  });
  const rows = exclusions.data ?? [];
  const add = () => {
    const value = pattern.trim();
    if (!value) return;
    update.mutate(
      { add: [{ pattern: value, mode }] },
      { onSuccess: () => setPattern("") },
    );
  };

  return (
    <Panel className="o-results kt-side-panel" labelledBy="kt-ex-title">
      <PanelHead
        id="kt-ex-title"
        title="Excluded URLs"
        count={exclusions.data ? rows.length : undefined}
      />
      <form
        className="kt-ex-form"
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
      >
        <span className="o-field">
          <input
            value={pattern}
            placeholder={mode === "regex" ? "/page/\\d+" : "?page="}
            aria-label="URL pattern to exclude"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setPattern(event.target.value)}
          />
        </span>
        <Seg
          size="sm"
          label="How the pattern matches"
          value={mode}
          onChange={setMode}
          options={MODES}
        />
        <Btn
          type="submit"
          size="sm"
          pending={update.isPending}
          disabled={!pattern.trim()}
        >
          Exclude
        </Btn>
      </form>
      {exclusions.data && rows.length === 0 ? (
        <SectionMessage icon={ProhibitIcon} title="Nothing excluded" compact>
          Pages whose URL matches a pattern here never count as competing with a
          target page.
        </SectionMessage>
      ) : (
        <ul className="kt-ex-list">
          {rows.map((row) => (
            <li key={row.id}>
              <code>{row.pattern}</code>
              <span className="o-hint">
                {row.mode === "regex" ? "Regex" : "Contains"}
              </span>
              <button
                type="button"
                className="o-btn o-btn-quiet o-sm o-icon-btn"
                aria-label={`Stop excluding ${row.pattern}`}
                title="Remove"
                disabled={update.isPending}
                onClick={() =>
                  update.mutate({
                    remove: [{ pattern: row.pattern, mode: row.mode }],
                  })
                }
              >
                <XIcon aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

import { useState } from "react";
import { revalidateLogic } from "@tanstack/react-form";
import { toast } from "sonner";
import { z } from "zod";
import { useAppForm } from "@/client/components/form/useAppForm";
import { GlassDialog, Spinner } from "@/client/components/optic";
import {
  describeTargetChanges,
  useProjectDomain,
  useSetKeywordTargets,
  type SetTargetsResult,
  type TargetMarket,
} from "./keywordTargetQueries";
import { RejectedList } from "./TargetParts";

/**
 * A path typed on its own ("/valves/ball") is a page on the project's site;
 * anything else is sent as typed and checked by the server.
 */
export function toTargetUrl(input: string, domain: string | null | undefined) {
  const value = input.trim();
  if (!value.startsWith("/") || !domain) return value;
  const host = domain.replace(/^https?:\/\//, "").replace(/\/+$/, "");
  return `https://${host}${value}`;
}

const formSchema = z.object({
  url: z.string().trim().min(1, "Enter the page that should rank.").max(2048),
  isPrimary: z.boolean(),
  notes: z.string().max(1000),
});

export type TargetEditRow = { keyword: string; market?: TargetMarket };

/** One write per market: a keyword's target belongs to its market. */
export async function setTargetsByMarket(
  rows: TargetEditRow[],
  write: (
    market: TargetMarket | undefined,
    keywords: string[],
  ) => Promise<SetTargetsResult>,
): Promise<SetTargetsResult> {
  const groups = new Map<string, TargetEditRow[]>();
  for (const row of rows) {
    const key = row.market
      ? `${row.market.locationCode}|${row.market.languageCode}`
      : "";
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const total: SetTargetsResult = {
    market: rows[0]?.market ?? { locationCode: 0, languageCode: "" },
    set: 0,
    cleared: 0,
    moved: 0,
    rejected: [],
  };
  for (const group of groups.values()) {
    const result = await write(
      group[0].market,
      group.map((row) => row.keyword),
    );
    total.set += result.set;
    total.cleared += result.cleared;
    total.moved += result.moved;
    total.rejected.push(...result.rejected);
  }
  return total;
}

/**
 * Sets the target page for one keyword (with its primary flag and notes) or
 * for several at once. Rows the server rejects stay listed here, so the
 * dialog only closes on a clean save.
 */
export function TargetEditorDialog({
  projectId,
  rows,
  target,
  onClose,
}: {
  projectId: string;
  /** Each keyword with its market; the project's own when omitted. */
  rows: TargetEditRow[];
  /** The current target, when editing one keyword. */
  target?: { url: string; isPrimary: boolean; notes: string | null } | null;
  onClose: () => void;
}) {
  const domain = useProjectDomain(projectId);
  const single = rows.length === 1;
  const mutation = useSetKeywordTargets(projectId);
  const [result, setResult] = useState<SetTargetsResult | null>(null);

  const finish = (next: SetTargetsResult) => {
    if (next.rejected.length > 0) {
      setResult(next);
      return;
    }
    toast.success(describeTargetChanges(next));
    onClose();
  };

  const form = useAppForm({
    defaultValues: {
      url: target?.url ?? "",
      isPrimary: target?.isPrimary ?? false,
      notes: target?.notes ?? "",
    },
    validationLogic: revalidateLogic(),
    validators: { onDynamic: formSchema },
    onSubmit: async ({ value }) => {
      const targetUrl = toTargetUrl(value.url, domain);
      const next = await setTargetsByMarket(rows, (market, keywords) =>
        mutation.mutateAsync({
          ...market,
          set: keywords.map((keyword) =>
            single
              ? {
                  keyword,
                  targetUrl,
                  isPrimary: value.isPrimary,
                  notes: value.notes.trim(),
                }
              : { keyword, targetUrl },
          ),
        }),
      );
      finish(next);
    },
  });

  const clear = () =>
    void setTargetsByMarket(rows, (market, keywords) =>
      mutation.mutateAsync({ ...market, clear: keywords }),
    )
      .then(finish)
      .catch(() => undefined);

  const hasTarget = Boolean(target);
  return (
    <GlassDialog
      className="o-area-keyword-targets"
      size="md"
      title={
        single
          ? "Target page"
          : `Set the target page for ${rows.length} keywords`
      }
      description={
        single ? (
          <>
            The page that should rank for <b>{rows[0]?.keyword}</b>.
          </>
        ) : (
          "Each keyword gets this page as its target. Primary flags and notes stay as they are."
        )
      }
      onClose={onClose}
      busy={mutation.isPending}
      note={
        single && hasTarget ? (
          <button
            type="button"
            className="o-btn o-btn-quiet o-btn-danger o-sm"
            disabled={mutation.isPending}
            onClick={clear}
          >
            Clear target
          </button>
        ) : null
      }
      actions={
        <>
          <button
            type="button"
            className="o-btn o-btn-quiet"
            disabled={mutation.isPending}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="submit"
            form="kt-target-form"
            className="o-btn o-btn-primary"
            disabled={mutation.isPending}
          >
            {mutation.isPending ? <Spinner size="xs" /> : null}
            Save target
          </button>
        </>
      }
    >
      <form.AppForm>
        <form.Form id="kt-target-form">
          <form.AppField name="url">
            {(field) => (
              <field.TextField
                label="Page URL"
                placeholder={domain ? `https://${domain}/page` : "https://"}
                description="A full URL on the project's site, or a path like /pricing."
                autoFocus
                autoComplete="off"
                spellCheck={false}
              />
            )}
          </form.AppField>
          {single ? (
            <>
              <form.AppField name="isPrimary">
                {(field) => (
                  <field.SwitchField
                    label="Primary keyword for this page"
                    description="A page has one primary keyword. Marking this one unmarks the last."
                  />
                )}
              </form.AppField>
              <form.AppField name="notes">
                {(field) => (
                  <field.TextareaField
                    label="Notes"
                    rows={3}
                    placeholder="Why this page, what was tried"
                  />
                )}
              </form.AppField>
            </>
          ) : null}
        </form.Form>
      </form.AppForm>
      {result ? <RejectedList rejected={result.rejected} /> : null}
    </GlassDialog>
  );
}

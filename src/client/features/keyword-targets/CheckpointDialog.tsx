import { useState } from "react";
import { revalidateLogic } from "@tanstack/react-form";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { z } from "zod";
import { useAppForm } from "@/client/components/form/useAppForm";
import { Checkbox, GlassDialog, Spinner } from "@/client/components/optic";
import { saveCheckpoint } from "@/serverFunctions/keywordTargets";
import {
  keywordTargetsKey,
  type TargetRejection,
} from "./keywordTargetQueries";
import type { TargetPage } from "./targetPagesData";
import { RejectedList } from "./TargetParts";
import { targetPath } from "./targetUrls";

const formSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick the day it went live."),
  label: z.string().trim().min(1, "Name the change.").max(120),
  notes: z.string().max(2000),
  pages: z.array(z.string()),
});

function today() {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Records a site change: the day it went live, a name, and the target pages
 * it touched (none means the whole site).
 */
export function CheckpointDialog({
  projectId,
  pages,
  onClose,
}: {
  projectId: string;
  /** Target pages to choose from. */
  pages: TargetPage[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [rejected, setRejected] = useState<TargetRejection[]>([]);
  const save = useMutation({
    mutationFn: (value: z.infer<typeof formSchema>) =>
      saveCheckpoint({
        data: {
          projectId,
          date: value.date,
          label: value.label.trim(),
          notes: value.notes.trim() || undefined,
          pages: value.pages,
        },
      }),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({
        queryKey: keywordTargetsKey(projectId),
      });
      if (result.rejectedPages.length > 0) {
        setRejected(result.rejectedPages);
        return;
      }
      toast.success(`Checkpoint “${result.checkpoint.label}” saved`);
      onClose();
    },
  });
  const form = useAppForm({
    defaultValues: {
      date: today(),
      label: "",
      notes: "",
      pages: [] as string[],
    },
    validationLogic: revalidateLogic(),
    validators: { onDynamic: formSchema },
    onSubmit: async ({ value }) => {
      await save.mutateAsync(value);
    },
  });

  return (
    <GlassDialog
      className="o-area-keyword-targets"
      title="Add a checkpoint"
      description="The day a change went live: a relaunch, a set of redirects, a rewritten page. It shows on charts and can be compared before and after."
      onClose={onClose}
      busy={save.isPending}
      actions={
        <>
          <button
            type="button"
            className="o-btn o-btn-quiet"
            disabled={save.isPending}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="submit"
            form="kt-checkpoint-form"
            className="o-btn o-btn-primary"
            disabled={save.isPending}
          >
            {save.isPending ? <Spinner size="xs" /> : null}
            Save checkpoint
          </button>
        </>
      }
    >
      <form.AppForm>
        <form.Form id="kt-checkpoint-form">
          <form.AppField name="date">
            {(field) => <field.TextField label="Went live on" type="date" />}
          </form.AppField>
          <form.AppField name="label">
            {(field) => (
              <field.TextField
                label="Name"
                placeholder="Navigation relaunch"
                autoFocus
              />
            )}
          </form.AppField>
          <form.AppField name="notes">
            {(field) => (
              <field.TextareaField
                label="Notes"
                rows={2}
                placeholder="What changed"
              />
            )}
          </form.AppField>
          {pages.length > 0 ? (
            <form.Field name="pages">
              {(field) => (
                <fieldset className="kt-pick">
                  <legend>
                    Pages it changed{" "}
                    <span className="o-hint">
                      {field.state.value.length === 0
                        ? "None picked: the whole site"
                        : `${field.state.value.length} picked`}
                    </span>
                  </legend>
                  <ul>
                    {pages.map((page) => {
                      const checked = field.state.value.includes(page.url);
                      const toggle = (next: boolean) =>
                        field.handleChange(
                          next
                            ? [...field.state.value, page.url]
                            : field.state.value.filter(
                                (url) => url !== page.url,
                              ),
                        );
                      // The checkbox stops its own clicks, so the row
                      // toggles only once.
                      return (
                        <li
                          key={page.targetKey}
                          title={page.url}
                          onClick={() => toggle(!checked)}
                        >
                          <Checkbox
                            label={page.url}
                            checked={checked}
                            onChange={toggle}
                          />
                          <span className="kt-path">
                            {targetPath(page.url)}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </fieldset>
              )}
            </form.Field>
          ) : null}
        </form.Form>
      </form.AppForm>
      <RejectedList rejected={rejected} />
    </GlassDialog>
  );
}

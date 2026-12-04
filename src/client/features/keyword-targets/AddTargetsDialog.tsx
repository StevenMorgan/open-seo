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
  type TargetRejection,
} from "./keywordTargetQueries";
import { RejectedList } from "./TargetParts";
import { toTargetUrl } from "./targetUrls";

function keywordLines(text: string) {
  return [
    ...new Set(
      text
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean),
    ),
  ];
}

const formSchema = z.object({
  keywords: z
    .string()
    .refine((text) => keywordLines(text).length > 0, "Enter a keyword.")
    .refine(
      (text) => keywordLines(text).length <= 500,
      "Add up to 500 keywords at a time.",
    ),
  url: z.string().trim().min(1, "Enter the page that should rank.").max(2048),
});

/**
 * Gives keywords a target page in the project's market. They don't need to
 * be saved or tracked first.
 */
export function AddTargetsDialog({
  projectId,
  onClose,
}: {
  projectId: string;
  onClose: () => void;
}) {
  const domain = useProjectDomain(projectId);
  const mutation = useSetKeywordTargets(projectId);
  const [rejected, setRejected] = useState<TargetRejection[]>([]);
  const form = useAppForm({
    defaultValues: { keywords: "", url: "" },
    validationLogic: revalidateLogic(),
    validators: { onDynamic: formSchema },
    onSubmit: async ({ value }) => {
      const targetUrl = toTargetUrl(value.url, domain);
      const result = await mutation.mutateAsync({
        set: keywordLines(value.keywords).map((keyword) => ({
          keyword,
          targetUrl,
        })),
      });
      if (result.rejected.length > 0) {
        setRejected(result.rejected);
        return;
      }
      toast.success(describeTargetChanges(result));
      onClose();
    },
  });

  return (
    <GlassDialog
      className="o-area-keyword-targets"
      title="Add target pages"
      description="Keywords that should rank with one page. A keyword that already has a target moves to this page."
      onClose={onClose}
      busy={mutation.isPending}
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
            form="kt-add-form"
            className="o-btn o-btn-primary"
            disabled={mutation.isPending}
          >
            {mutation.isPending ? <Spinner size="xs" /> : null}
            Save targets
          </button>
        </>
      }
    >
      <form.AppForm>
        <form.Form id="kt-add-form">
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
          <form.AppField name="keywords">
            {(field) => (
              <field.TextareaField
                label="Keywords"
                rows={6}
                placeholder={"ball valves\nbrass ball valves"}
                description="One per line."
              />
            )}
          </form.AppField>
        </form.Form>
      </form.AppForm>
      <RejectedList rejected={rejected} />
    </GlassDialog>
  );
}

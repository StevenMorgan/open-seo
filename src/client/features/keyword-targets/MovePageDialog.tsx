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
import { targetPath, toTargetUrl } from "./targetUrls";

const formSchema = z.object({
  toUrl: z.string().trim().min(1, "Enter the page they move to.").max(2048),
});

/**
 * Moves every keyword targeting one page to another, as when the page is
 * redirected. The destination's primary keyword, if it has one, stays
 * primary.
 */
export function MovePageDialog({
  projectId,
  fromUrl,
  keywordCount,
  onClose,
}: {
  projectId: string;
  fromUrl: string;
  keywordCount: number;
  onClose: () => void;
}) {
  const domain = useProjectDomain(projectId);
  const mutation = useSetKeywordTargets(projectId);
  const [rejected, setRejected] = useState<TargetRejection[]>([]);
  const form = useAppForm({
    defaultValues: { toUrl: "" },
    validationLogic: revalidateLogic(),
    validators: { onDynamic: formSchema },
    onSubmit: async ({ value }) => {
      const result = await mutation.mutateAsync({
        move: { fromUrl, toUrl: toTargetUrl(value.toUrl, domain) },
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
      title="Move to another page"
      description={
        <>
          The {keywordCount} {keywordCount === 1 ? "keyword" : "keywords"}{" "}
          targeting <b title={fromUrl}>{targetPath(fromUrl)}</b> move to the new
          page, for example after a redirect.
        </>
      }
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
            form="kt-move-form"
            className="o-btn o-btn-primary"
            disabled={mutation.isPending}
          >
            {mutation.isPending ? <Spinner size="xs" /> : null}
            Move keywords
          </button>
        </>
      }
    >
      <form.AppForm>
        <form.Form id="kt-move-form">
          <form.AppField name="toUrl">
            {(field) => (
              <field.TextField
                label="New page"
                placeholder={domain ? `https://${domain}/new-page` : "https://"}
                description="A full URL on the project's site, or a path."
                autoFocus
                autoComplete="off"
                spellCheck={false}
              />
            )}
          </form.AppField>
        </form.Form>
      </form.AppForm>
      <RejectedList rejected={rejected} />
    </GlassDialog>
  );
}

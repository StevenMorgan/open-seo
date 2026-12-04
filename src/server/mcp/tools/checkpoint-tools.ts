import { z } from "zod";
import { CheckpointService } from "@/server/features/keyword-targets/services/CheckpointService";
import { ExclusionService } from "@/server/features/keyword-targets/services/ExclusionService";
import { buildProjectMeta } from "@/server/mcp/context";
import { mcpResponse } from "@/server/mcp/formatters";
import {
  looseObjectOutputSchema,
  optionalMetaOutputSchema,
} from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import { projectIdSchema } from "@/server/mcp/schemas";
import {
  rejectionLines,
  targetPagesPath,
} from "@/server/mcp/tools/keyword-target-tools";
import {
  checkpointInputShape,
  exclusionChangesShape,
} from "@/types/schemas/keywordTargets";
import type { ContextAuthor } from "@/types/schemas/projectContext";

// Checkpoints (dated site changes) and competing-page exclusions for keyword
// target pages. SAM writes through these same tools with its own author.

const projectOnlyInput = { projectId: projectIdSchema } as const;

function checkpointLine(checkpoint: {
  id: string;
  date: string;
  label: string;
  notes: string | null;
  pages: { url: string }[];
}) {
  const scope =
    checkpoint.pages.length === 0
      ? "whole project"
      : `${checkpoint.pages.length} page(s): ${checkpoint.pages
          .slice(0, 5)
          .map((page) => page.url)
          .join(", ")}${checkpoint.pages.length > 5 ? ", …" : ""}`;
  return `- ${checkpoint.date} ${checkpoint.label} (id:${checkpoint.id}; ${scope})${checkpoint.notes ? ` — ${checkpoint.notes}` : ""}`;
}

export const listCheckpointsTool = {
  name: "list_checkpoints",
  config: {
    title: "List checkpoints",
    description:
      "List a project's checkpoints: dated notes of site changes (a relaunch, redirects, a rewritten page), for the whole project or a list of pages, newest first. Uses no credits. To compare rankings around one, pass its id to check_keyword_targets; to add one, use save_checkpoint.",
    inputSchema: projectOnlyInput,
    outputSchema: z.looseObject({
      checkpoints: z.array(looseObjectOutputSchema),
      ...optionalMetaOutputSchema,
    }),
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof projectOnlyInput>>, context) => {
      const checkpoints = await CheckpointService.listCheckpoints(
        args.projectId,
      );
      return mcpResponse({
        text:
          checkpoints.length === 0
            ? "No checkpoints yet. Record a site change with save_checkpoint."
            : [
                `Checkpoints (${checkpoints.length}):`,
                ...checkpoints.map(checkpointLine),
              ].join("\n"),
        meta: buildProjectMeta(
          context,
          args.projectId,
          targetPagesPath(args.projectId),
        ),
        structuredContent: { checkpoints },
      });
    },
  ),
};

const saveCheckpointInput = {
  projectId: projectIdSchema,
  ...checkpointInputShape,
} as const;

export function buildSaveCheckpointTool(author: ContextAuthor) {
  return {
    name: "save_checkpoint",
    config: {
      title: "Save checkpoint",
      description:
        "Record or edit a checkpoint: the date a site change went live, a short label, optional notes, and optionally the pages it covered (omit for the whole project). Pages must be on the project's domain; others come back as rejected. Uses no credits.",
      inputSchema: saveCheckpointInput,
      outputSchema: z.looseObject({
        checkpoint: looseObjectOutputSchema,
        rejectedPages: z.array(looseObjectOutputSchema),
        ...optionalMetaOutputSchema,
      }),
      annotations: {
        readOnlyHint: false,
        openWorldHint: false,
        destructiveHint: false,
      },
    },
    handler: withMcpProjectAuth(
      async (
        args: z.infer<z.ZodObject<typeof saveCheckpointInput>>,
        context,
      ) => {
        const result = await CheckpointService.saveCheckpoint(
          context.project,
          args,
          author,
        );
        return mcpResponse({
          text: [
            `Saved checkpoint:`,
            checkpointLine(result.checkpoint),
            ...(result.rejectedPages.length > 0
              ? [
                  `Rejected ${result.rejectedPages.length} page(s):`,
                  ...rejectionLines(result.rejectedPages),
                ]
              : []),
          ].join("\n"),
          meta: buildProjectMeta(
            context,
            args.projectId,
            targetPagesPath(args.projectId),
          ),
          structuredContent: result,
        });
      },
    ),
  };
}

export const saveCheckpointTool = buildSaveCheckpointTool("mcp");

const deleteCheckpointInput = {
  projectId: projectIdSchema,
  checkpointId: z
    .string()
    .min(1)
    .describe("Checkpoint ID from list_checkpoints."),
} as const;

export const deleteCheckpointTool = {
  name: "delete_checkpoint",
  config: {
    title: "Delete checkpoint",
    description:
      "Delete a checkpoint and its page list. Confirm with the user first. Uses no credits.",
    inputSchema: deleteCheckpointInput,
    outputSchema: z.looseObject({
      deleted: z.boolean(),
      ...optionalMetaOutputSchema,
    }),
    annotations: {
      readOnlyHint: false,
      openWorldHint: false,
      destructiveHint: true,
    },
  },
  handler: withMcpProjectAuth(
    async (
      args: z.infer<z.ZodObject<typeof deleteCheckpointInput>>,
      context,
    ) => {
      const result = await CheckpointService.deleteCheckpoint(
        args.projectId,
        args.checkpointId,
      );
      return mcpResponse({
        text: result.deleted
          ? `Deleted checkpoint ${args.checkpointId}.`
          : `No checkpoint ${args.checkpointId} in this project; nothing was deleted.`,
        meta: buildProjectMeta(
          context,
          args.projectId,
          targetPagesPath(args.projectId),
        ),
        structuredContent: result,
      });
    },
  ),
};

// ---------------------------------------------------------------------------
// set_keyword_target_exclusions
// ---------------------------------------------------------------------------

const exclusionsInput = {
  projectId: projectIdSchema,
  add: exclusionChangesShape.add.describe(
    "URL patterns that never count as a competing page in the Search Console check. mode contains (default) matches a substring; regex a regular expression. Both ignore case.",
  ),
  remove: exclusionChangesShape.remove.describe(
    "Patterns to remove, with the same pattern and mode they were added with.",
  ),
} as const;

export function buildSetKeywordTargetExclusionsTool(author: ContextAuthor) {
  return {
    name: "set_keyword_target_exclusions",
    config: {
      title: "Set keyword target exclusions",
      description:
        "Add or remove URL patterns that never count as a competing page in check_keyword_targets (for example pagination, search results or a blog the user doesn't mind ranking). Call with neither add nor remove to list them. Returns the full list. Uses no credits.",
      inputSchema: exclusionsInput,
      outputSchema: z.looseObject({
        exclusions: z.array(looseObjectOutputSchema),
        ...optionalMetaOutputSchema,
      }),
      annotations: {
        readOnlyHint: false,
        openWorldHint: false,
        destructiveHint: true,
      },
    },
    handler: withMcpProjectAuth(
      async (args: z.infer<z.ZodObject<typeof exclusionsInput>>, context) => {
        const exclusions = await ExclusionService.updateExclusions(
          args.projectId,
          args,
          author,
        );
        return mcpResponse({
          text:
            exclusions.length === 0
              ? "No exclusions: every other page counts as a competing page."
              : [
                  `Exclusions (${exclusions.length}):`,
                  ...exclusions.map((row) => `- ${row.mode}: ${row.pattern}`),
                ].join("\n"),
          meta: buildProjectMeta(
            context,
            args.projectId,
            targetPagesPath(args.projectId),
          ),
          structuredContent: { exclusions },
        });
      },
    ),
  };
}

export const setKeywordTargetExclusionsTool =
  buildSetKeywordTargetExclusionsTool("mcp");

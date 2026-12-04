import { z } from "zod";
import {
  KeywordTargetService,
  type Market,
  type TargetRejection,
} from "@/server/features/keyword-targets/services/KeywordTargetService";
import { urlKey } from "@/server/features/keyword-targets/targetUrls";
import { AppError } from "@/server/lib/errors";
import { buildProjectMeta } from "@/server/mcp/context";
import { mcpResponse } from "@/server/mcp/formatters";
import {
  looseObjectOutputSchema,
  optionalMetaOutputSchema,
} from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import {
  languageCodeSchema,
  locationCodeSchema,
  projectIdSchema,
} from "@/server/mcp/schemas";
import {
  keywordTargetMoveSchema,
  keywordTargetRowSchema,
} from "@/types/schemas/keywordTargets";
import type { ContextAuthor } from "@/types/schemas/projectContext";

// Keyword target pages: which page should rank for each keyword, checked
// against Rank Tracking's ranking URLs and Search Console's pages. SAM writes
// through these same tools (adapted in samChatTools) with its own author.

export const targetPagesPath = (projectId: string) =>
  `/p/${projectId}/target-pages`;

export const marketInput = {
  locationCode: locationCodeSchema.optional(),
  languageCode: languageCodeSchema.optional(),
} as const;

export const marketText = (market: Market) =>
  `market ${market.locationCode}/${market.languageCode}`;

export function rejectionLines(rejected: TargetRejection[]): string[] {
  return rejected.map(
    (row) =>
      `- ${[row.keyword, row.url].filter(Boolean).join(" → ")}: ${row.reason}`,
  );
}

// ---------------------------------------------------------------------------
// Shared with save_keywords and add_rank_tracking_keywords
// ---------------------------------------------------------------------------

export const targetWriteOutputSchema = z.looseObject({
  market: looseObjectOutputSchema,
  set: z.number(),
  cleared: z.number(),
  moved: z.number(),
  rejected: z.array(looseObjectOutputSchema),
});

/** One line for a target write, plus any rejected rows. */
export function formatTargetWriteResult(result: {
  set: number;
  cleared: number;
  moved: number;
  rejected: TargetRejection[];
}): string {
  const parts = [
    result.set > 0 ? `set ${result.set}` : null,
    result.cleared > 0 ? `cleared ${result.cleared}` : null,
    result.moved > 0 ? `moved ${result.moved}` : null,
  ].filter(Boolean);
  return [
    `Target pages: ${parts.length > 0 ? parts.join(", ") : "nothing changed"}.`,
    ...(result.rejected.length > 0
      ? [
          `Rejected ${result.rejected.length}:`,
          ...rejectionLines(result.rejected),
        ]
      : []),
  ].join("\n");
}

// ---------------------------------------------------------------------------
// list_keyword_targets
// ---------------------------------------------------------------------------

const listInputSchema = {
  projectId: projectIdSchema,
  ...marketInput,
  targetUrl: z
    .string()
    .trim()
    .min(1)
    .max(2048)
    .optional()
    .describe("Only the keywords targeting this page."),
} as const;

export const listKeywordTargetsTool = {
  name: "list_keyword_targets",
  config: {
    title: "List keyword targets",
    description:
      "List a project's keyword target pages for one market (default the project's market), grouped by page: which page should rank for each keyword, the page's primary keyword, and notes. A keyword has at most one target per market. Uses no credits. To change targets, use set_keyword_targets; to compare targets with real rankings, use check_keyword_targets.",
    inputSchema: listInputSchema,
    outputSchema: z.looseObject({
      market: looseObjectOutputSchema,
      targetCount: z.number(),
      pages: z.array(looseObjectOutputSchema),
      ...optionalMetaOutputSchema,
    }),
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof listInputSchema>>, context) => {
      const { market, pages } = await KeywordTargetService.listTargets(
        context.project,
        args,
      );
      const key = args.targetUrl ? urlKey(args.targetUrl) : null;
      const shown = key
        ? pages.filter((page) => page.targetKey === key)
        : pages;
      const targetCount = shown.reduce(
        (sum, page) => sum + page.keywords.length,
        0,
      );
      const text =
        shown.length === 0
          ? key
            ? `No keyword targets ${args.targetUrl} in ${marketText(market)}.`
            : `No keyword target pages set in ${marketText(market)}. Set them with set_keyword_targets.`
          : [
              `Keyword target pages (${targetCount} keywords on ${shown.length} pages, ${marketText(market)}):`,
              ...shown.flatMap((page) => [
                page.url,
                ...page.keywords.map(
                  (target) =>
                    `  - ${target.keyword}${target.isPrimary ? " (primary)" : ""}${target.notes ? ` — ${target.notes}` : ""}`,
                ),
              ]),
            ].join("\n");
      return mcpResponse({
        text,
        meta: buildProjectMeta(
          context,
          args.projectId,
          targetPagesPath(args.projectId),
        ),
        structuredContent: { market, targetCount, pages: shown },
      });
    },
  ),
};

// ---------------------------------------------------------------------------
// set_keyword_targets
// ---------------------------------------------------------------------------

const setInputSchema = {
  projectId: projectIdSchema,
  ...marketInput,
  set: z
    .array(keywordTargetRowSchema)
    .min(1)
    .max(500)
    .optional()
    .describe(
      "Targets to set: each keyword gets this page, replacing its current target in the market.",
    ),
  clear: z
    .array(z.string().trim().min(1).max(200))
    .min(1)
    .max(500)
    .optional()
    .describe("Keywords whose target to remove."),
  move: keywordTargetMoveSchema
    .optional()
    .describe(
      "Move every keyword targeting fromUrl to toUrl in one step, e.g. when a page is replaced or redirected.",
    ),
} as const;

export function buildSetKeywordTargetsTool(author: ContextAuthor) {
  return {
    name: "set_keyword_targets",
    config: {
      title: "Set keyword targets",
      description:
        "Set, clear or move keyword target pages in one market (default the project's market). Targets must be on the project's domain; rows that can't be applied come back as rejected with a reason while the rest are saved. Clear runs first, then set, then move. One keyword per page can be primary. Confirm target changes with the user before applying them broadly. Uses no credits. To read targets first, use list_keyword_targets.",
      inputSchema: setInputSchema,
      outputSchema: z.looseObject({
        ...targetWriteOutputSchema.shape,
        ...optionalMetaOutputSchema,
      }),
      annotations: {
        readOnlyHint: false,
        openWorldHint: false,
        destructiveHint: true,
      },
    },
    handler: withMcpProjectAuth(
      async (args: z.infer<z.ZodObject<typeof setInputSchema>>, context) => {
        if (!args.set && !args.clear && !args.move) {
          throw new AppError("VALIDATION_ERROR", "Pass set, clear or move.");
        }
        const result = await KeywordTargetService.setTargets(
          context.project,
          args,
          author,
        );
        return mcpResponse({
          text: `${formatTargetWriteResult(result)}\n(${marketText(result.market)})`,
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

export const setKeywordTargetsTool = buildSetKeywordTargetsTool("mcp");

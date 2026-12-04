import { z } from "zod";
import { KeywordResearchService } from "@/server/features/keywords/services/KeywordResearchService";
import { mcpResponse } from "@/server/mcp/formatters";
import { buildProjectMeta } from "@/server/mcp/context";
import { optionalMetaOutputSchema } from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import { projectIdSchema } from "@/server/mcp/schemas";
import type { SavedKeywordRow, SavedKeywordTagSummary } from "@/types/keywords";

// The app reads the full SavedKeywordRow through its own server functions. The
// MCP row includes the saved row ID for removal, while omitting timestamps,
// tag colors, and the monthly trend array to keep the response small.
const savedKeywordOutputSchema = z.looseObject({
  id: z.string(),
  keyword: z.string(),
  searchVolume: z.number().nullable(),
  keywordDifficulty: z.number().nullable(),
  cpc: z.number().nullable(),
  competition: z.number().nullable(),
  intent: z.string().nullable(),
  tags: z.array(z.string()),
  target: z
    .looseObject({
      url: z.string(),
      isPrimary: z.boolean(),
      notes: z.string().nullable(),
    })
    .nullable()
    .optional(),
});

function toMcpRow(
  row: SavedKeywordRow,
): z.infer<typeof savedKeywordOutputSchema> {
  return {
    id: row.id,
    keyword: row.keyword,
    searchVolume: row.searchVolume,
    keywordDifficulty: row.keywordDifficulty,
    cpc: row.cpc,
    competition: row.competition,
    intent: row.intent,
    tags: row.tags.map((tag) => tag.name),
    target: row.target ?? null,
  };
}

function toMcpTag(tag: SavedKeywordTagSummary) {
  return { name: tag.name, keywordCount: tag.keywordCount };
}

const inputSchema = {
  projectId: projectIdSchema,
  search: z
    .string()
    .min(1)
    .max(200)
    .optional()
    .describe("Optional keyword text filter."),
  tags: z
    .array(z.string().min(1).max(64))
    .max(20)
    .optional()
    .describe("Optional tag-name filters. Multiple tags match ANY tag."),
  limit: z
    .union([z.literal(50), z.literal(100), z.literal(250)])
    .optional()
    .describe("Maximum rows to return. Defaults to 100."),
  targetUrl: z
    .string()
    .trim()
    .min(1)
    .max(2048)
    .optional()
    .describe(
      "Only keywords whose target page is this URL (trailing slash, www and tracking parameters don't matter).",
    ),
  hasTarget: z
    .boolean()
    .optional()
    .describe(
      "true: only keywords with a target page; false: only keywords without one.",
    ),
} as const;

export const listSavedKeywordsTool = {
  name: "list_saved_keywords",
  config: {
    title: "List saved keywords",
    description:
      "List the keywords saved to a project, with cached search volume, difficulty, CPC, tags and target page when available. Filter by tag when the user asks for a saved segment (multiple tags match any of them), or by target page with targetUrl or hasTarget. Uses no credits. To delete rows, pass their saved-keyword IDs to remove_saved_keywords; for fresh metrics, use get_keyword_metrics.",
    inputSchema,
    outputSchema: z.looseObject({
      rows: z.array(savedKeywordOutputSchema),
      totalCount: z.number(),
      tags: z.array(
        z.looseObject({ name: z.string(), keywordCount: z.number() }),
      ),
      ...optionalMetaOutputSchema,
    }),
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof inputSchema>>, context) => {
      const { rows, totalCount, tags } =
        await KeywordResearchService.getSavedKeywords({
          projectId: args.projectId,
          search: args.search,
          tagNames: args.tags,
          ...(args.targetUrl ? { targetUrl: args.targetUrl } : {}),
          ...(args.hasTarget !== undefined
            ? { hasTarget: args.hasTarget }
            : {}),
          page: 1,
          pageSize: args.limit ?? 100,
          sort: "createdAt",
          order: "desc",
        });
      const text =
        rows.length === 0
          ? args.search ||
            args.tags?.length ||
            args.targetUrl ||
            args.hasTarget !== undefined
            ? "No saved keywords match this search or tag filter. Call again without it to see every saved keyword."
            : "No saved keywords yet."
          : `Saved keywords (${rows.length} of ${totalCount}):\n` +
            rows
              .map((row) => {
                const tagText =
                  row.tags.length > 0
                    ? `  tags:${row.tags.map((tag) => tag.name).join(",")}`
                    : "";
                const targetText = row.target
                  ? `  target:${row.target.url}${row.target.isPrimary ? " (primary)" : ""}`
                  : "";
                return `- ${row.keyword}  id:${row.id}  vol:${row.searchVolume ?? "?"}  kd:${row.keywordDifficulty ?? "?"}  cpc:${row.cpc != null ? `$${row.cpc.toFixed(2)}` : "?"}${tagText}${targetText}`;
              })
              .join("\n");
      return mcpResponse({
        text,
        meta: buildProjectMeta(
          context,
          args.projectId,
          `/p/${args.projectId}/saved`,
        ),
        structuredContent: {
          rows: rows.map(toMcpRow),
          totalCount,
          tags: tags.map(toMcpTag),
        },
      });
    },
  ),
};

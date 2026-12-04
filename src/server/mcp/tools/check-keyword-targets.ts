import { sortBy } from "remeda";
import { z } from "zod";
import type { TargetProject } from "@/server/features/keyword-targets/services/KeywordTargetService";
import { RankTargetCheckService } from "@/server/features/keyword-targets/services/rankTargetCheck";
import { GscTargetCheckService } from "@/server/features/keyword-targets/services/gscTargetCheck";
import { CheckpointComparisonService } from "@/server/features/keyword-targets/services/checkpointComparison";
import { GSC_DATE_RANGES } from "@/server/features/gsc/searchAnalytics";
import { buildProjectMeta } from "@/server/mcp/context";
import { mcpResponse } from "@/server/mcp/formatters";
import {
  looseObjectOutputSchema,
  optionalMetaOutputSchema,
} from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import { projectIdSchema } from "@/server/mcp/schemas";
import {
  formatMcpTable,
  positionCell,
  percentCell,
  readPath,
  type McpTableColumn,
} from "@/server/mcp/table";
import {
  marketInput,
  marketText,
  targetPagesPath,
} from "@/server/mcp/tools/keyword-target-tools";
import { CHECK_SOURCES } from "@/types/schemas/keywordTargets";

const CHECK_ROW_LIMIT = 100;

const RANK_COLUMNS: McpTableColumn<unknown>[] = [
  { header: "keyword", value: (row) => readPath(row, "keyword") },
  { header: "device", value: (row) => readPath(row, "device") },
  { header: "status", value: (row) => readPath(row, "status") },
  {
    header: "position",
    value: (row) => readPath(row, "position"),
  },
  { header: "ranking url", value: (row) => readPath(row, "rankingUrl") },
  { header: "target", value: (row) => readPath(row, "target") },
];

const GSC_COLUMNS: McpTableColumn<unknown>[] = [
  { header: "keyword", value: (row) => readPath(row, "keyword") },
  { header: "status", value: (row) => readPath(row, "status") },
  {
    header: "target pos",
    value: (row) => readPath(row, "targetPage", "position"),
    format: positionCell,
  },
  {
    header: "target share",
    value: (row) => readPath(row, "targetPage", "share"),
    format: percentCell,
  },
  { header: "impressions", value: (row) => readPath(row, "impressions") },
  {
    header: "competing / top other page",
    value: (row) =>
      readPath(row, "competingPages", "0", "url") ??
      readPath(row, "topOtherPage", "url"),
  },
  { header: "target", value: (row) => readPath(row, "target", "url") },
];

const checkInputSchema = {
  projectId: projectIdSchema,
  source: z
    .enum(CHECK_SOURCES)
    .optional()
    .describe(
      "rank: Rank Tracking's latest checks; gsc: Search Console pages; both (default).",
    ),
  dateRange: z
    .enum(GSC_DATE_RANGES)
    .optional()
    .describe(
      "Search Console window (default last_28_days, ending ~3 days back for Google's data lag). Ignored if startDate+endDate are given.",
    ),
  startDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .describe("Explicit Search Console start (YYYY-MM-DD). Use with endDate."),
  endDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .describe("Explicit Search Console end (YYYY-MM-DD). Use with startDate."),
  checkpointId: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Compare around this checkpoint instead: windowDays before its date against windowDays from it, for the keywords whose target pages it covers. From list_checkpoints.",
    ),
  windowDays: z
    .number()
    .int()
    .min(1)
    .max(180)
    .optional()
    .describe("Window length either side of a checkpoint. Defaults to 28."),
  trackerId: z
    .string()
    .uuid()
    .optional()
    .describe(
      "Only this rank tracker (from get_rank_tracker). Defaults to every tracker for the project's own site.",
    ),
  ...marketInput,
} as const;

type CheckArgs = z.infer<z.ZodObject<typeof checkInputSchema>>;

async function runComparison(
  args: CheckArgs & { checkpointId: string },
  project: TargetProject,
) {
  const comparison = await CheckpointComparisonService.compareAroundCheckpoint(
    project,
    {
      checkpointId: args.checkpointId,
      source: args.source ?? "both",
      windowDays: args.windowDays ?? 28,
      locationCode: args.locationCode,
      languageCode: args.languageCode,
    },
  );
  const lines = [
    `Around checkpoint "${comparison.checkpoint.label}" (${comparison.checkpoint.date}), ${comparison.windowDays} days either side, ${comparison.keywordCount} keyword(s), ${marketText(comparison.market)}.`,
  ];
  if (comparison.gsc) {
    if (!comparison.gsc.ok) {
      lines.push(`Search Console: ${comparison.gsc.message}`);
    } else {
      const { before, after, days } = comparison.gsc;
      const shortened =
        days < comparison.windowDays
          ? ` Both windows are ${days} days: Search Console's data lag cut the after window short, so the before window was shortened to match.`
          : "";
      lines.push(
        `Search Console: before ${before.startDate}→${before.endDate}; after ${after ? `${after.startDate}→${after.endDate}` : "no data yet"}.${shortened}`,
        formatMcpTable(comparison.gsc.keywords.slice(0, CHECK_ROW_LIMIT), [
          { header: "keyword", value: (row) => row.keyword },
          {
            header: "pos before",
            value: (row) => row.before?.position,
            format: positionCell,
          },
          {
            header: "pos after",
            value: (row) => row.after?.position,
            format: positionCell,
          },
          {
            header: "target clicks Δ",
            value: (row) => row.change.targetClicks,
          },
          {
            header: "target impr. Δ",
            value: (row) => row.change.targetImpressions,
          },
          {
            header: "status before/after",
            value: (row) =>
              `${row.before?.status ?? "—"}/${row.after?.status ?? "—"}`,
          },
        ]),
      );
    }
  }
  if (comparison.rank) {
    const rows = comparison.rank.trackers.flatMap((tracker) => tracker.rows);
    lines.push(
      rows.length === 0
        ? "Rank Tracking: no tracked keyword in scope."
        : formatMcpTable(rows.slice(0, CHECK_ROW_LIMIT), [
            { header: "keyword", value: (row) => row.keyword },
            { header: "device", value: (row) => row.device },
            { header: "pos before", value: (row) => row.before?.position },
            { header: "pos after", value: (row) => row.after?.position },
            {
              header: "status before/after",
              value: (row) =>
                `${row.before?.status ?? "—"}/${row.after?.status ?? "—"}`,
            },
          ]),
    );
  }
  return { text: lines.join("\n"), structuredContent: { comparison } };
}

export const checkKeywordTargetsTool = {
  name: "check_keyword_targets",
  config: {
    title: "Check keyword targets",
    description:
      "Check whether keywords rank with their target page. Rank Tracking: each tracked keyword's latest check per device is on_target, other_page (with the ranking URL), not_ranking or not_checked; no_target when the keyword has none. Search Console: per target keyword, the target page's impression-weighted position, clicks, impressions and share, plus status on_target, competing (another non-excluded page earns ≥10% of the keyword's impressions and ≥10 impressions), target_absent or no_data. With checkpointId, compares the windows either side of a checkpoint instead. Reads stored checks and Search Console, so it uses no credits. Search Console needs a connected property; the Rank Tracking check works without one.",
    inputSchema: checkInputSchema,
    outputSchema: z.looseObject({
      rank: looseObjectOutputSchema.nullable().optional(),
      gsc: looseObjectOutputSchema.nullable().optional(),
      comparison: looseObjectOutputSchema.optional(),
      ...optionalMetaOutputSchema,
    }),
    annotations: {
      readOnlyHint: true,
      openWorldHint: true,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(async (args: CheckArgs, context) => {
    const meta = buildProjectMeta(
      context,
      args.projectId,
      targetPagesPath(args.projectId),
    );
    if (args.checkpointId) {
      const { text, structuredContent } = await runComparison(
        { ...args, checkpointId: args.checkpointId },
        context.project,
      );
      return mcpResponse({ text, meta, structuredContent });
    }

    const source = args.source ?? "both";
    const [rank, gsc] = await Promise.all([
      source === "gsc"
        ? null
        : RankTargetCheckService.checkRankTargets(context.project, {
            trackerId: args.trackerId,
          }),
      source === "rank"
        ? null
        : GscTargetCheckService.checkGscTargets(context.project, args),
    ]);

    const lines: string[] = [];
    if (rank) {
      const rows = rank.trackers.flatMap((tracker) =>
        tracker.rows.flatMap((row) =>
          (["desktop", "mobile"] as const).flatMap((device) => {
            const check = row[device];
            return check && check.status !== "no_target"
              ? [
                  {
                    keyword: row.keyword,
                    device,
                    target: row.target?.url,
                    ...check,
                  },
                ]
              : [];
          }),
        ),
      );
      const counts = Object.entries(rank.counts)
        .map(([status, count]) => `${status} ${count}`)
        .join(", ");
      lines.push(
        rank.trackers.length === 0
          ? "Rank Tracking: no tracker for the project's own site."
          : `Rank Tracking (${rank.trackers.length} tracker(s)): ${counts}.`,
      );
      // Problems first; on-target rows only fill what room is left.
      const ordered = [
        ...rows.filter((row) => row.status !== "on_target"),
        ...rows.filter((row) => row.status === "on_target"),
      ];
      if (ordered.length > 0) {
        lines.push(
          formatMcpTable(ordered.slice(0, CHECK_ROW_LIMIT), RANK_COLUMNS),
        );
      }
    }
    if (gsc) {
      if (!gsc.ok) {
        lines.push(`Search Console: ${gsc.message}`);
      } else {
        const counts = Object.entries(gsc.counts)
          .map(([status, count]) => `${status} ${count}`)
          .join(", ");
        lines.push(
          `Search Console ${gsc.startDate}→${gsc.endDate} (${gsc.siteUrl}, ${marketText(gsc.market)}): ${counts}.`,
        );
        const order = ["competing", "target_absent", "on_target", "no_data"];
        const ordered = sortBy(gsc.keywords, (row) =>
          order.indexOf(row.status),
        );
        if (ordered.length > 0) {
          lines.push(
            formatMcpTable(ordered.slice(0, CHECK_ROW_LIMIT), GSC_COLUMNS),
          );
        }
      }
    }
    return mcpResponse({
      text: lines.join("\n"),
      meta,
      structuredContent: { rank, gsc },
    });
  }),
};

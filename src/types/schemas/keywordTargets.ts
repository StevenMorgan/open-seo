import { z } from "zod";
import { GSC_DATE_RANGES } from "@/server/features/gsc/searchAnalytics";

// Shared vocabulary for keyword target pages. The server functions and the MCP
// tools validate against these, so each wire shape is defined once.

const keywordSchema = z.string().trim().min(1).max(200);
const urlSchema = z.string().trim().min(1).max(2048);
const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

export const keywordTargetRowSchema = z.object({
  keyword: keywordSchema,
  targetUrl: urlSchema.describe(
    "The page that should rank, on the project's domain (with or without www).",
  ),
  isPrimary: z
    .boolean()
    .optional()
    .describe(
      "Mark this keyword as the page's main keyword. Omitted keeps the stored flag while the page is unchanged.",
    ),
  notes: z
    .string()
    .trim()
    .max(1000)
    .optional()
    .describe(
      "Why the page is targeted or what was tried. Omitted keeps stored notes; an empty string clears them.",
    ),
});

export const keywordTargetMoveSchema = z.object({
  fromUrl: urlSchema.describe("The page whose keywords move."),
  toUrl: urlSchema.describe(
    "The page they move to, e.g. a redirect's destination.",
  ),
});

export const keywordTargetMarketShape = {
  locationCode: z.number().int().positive().optional(),
  languageCode: z.string().min(2).max(8).optional(),
};

const keywordTargetChangesShape = {
  set: z.array(keywordTargetRowSchema).min(1).max(500).optional(),
  clear: z.array(keywordSchema).min(1).max(500).optional(),
  move: keywordTargetMoveSchema.optional(),
};

export type KeywordTargetChanges = {
  set?: z.infer<typeof keywordTargetRowSchema>[];
  clear?: string[];
  move?: z.infer<typeof keywordTargetMoveSchema>;
};

const hasAnyChange = (value: KeywordTargetChanges) =>
  Boolean(value.set?.length || value.clear?.length || value.move);

export const getKeywordTargetsSchema = z.object({
  projectId: z.string().min(1),
  ...keywordTargetMarketShape,
});

export const setKeywordTargetsSchema = z
  .object({
    projectId: z.string().min(1),
    ...keywordTargetMarketShape,
    ...keywordTargetChangesShape,
  })
  .refine(hasAnyChange, "Pass set, clear or move.");

/** A Search Console window: a convenience range or explicit dates. */
export const gscWindowShape = {
  dateRange: z.enum(GSC_DATE_RANGES).optional(),
  startDate: isoDateSchema.optional(),
  endDate: isoDateSchema.optional(),
};

export const getKeywordTargetGscCheckSchema = z.object({
  projectId: z.string().min(1),
  ...keywordTargetMarketShape,
  ...gscWindowShape,
});

export const getKeywordTargetRankCheckSchema = z.object({
  projectId: z.string().min(1),
  trackerId: z.string().uuid().optional(),
});

export const getKeywordTargetDailySeriesSchema = z.object({
  projectId: z.string().min(1),
  keyword: keywordSchema,
  ...keywordTargetMarketShape,
  ...gscWindowShape,
});

export const CHECK_SOURCES = ["rank", "gsc", "both"] as const;
export type CheckSource = (typeof CHECK_SOURCES)[number];

export const getCheckpointComparisonSchema = z.object({
  projectId: z.string().min(1),
  checkpointId: z.string().min(1),
  source: z.enum(CHECK_SOURCES).default("both"),
  windowDays: z.number().int().min(1).max(180).default(28),
  ...keywordTargetMarketShape,
});

export const checkpointInputShape = {
  checkpointId: z
    .string()
    .min(1)
    .optional()
    .describe("Omit to create a checkpoint; pass an ID to edit one."),
  date: isoDateSchema.describe("YYYY-MM-DD, the day the change went live."),
  label: z.string().trim().min(1).max(120),
  notes: z.string().trim().max(2000).optional(),
  pages: z
    .array(urlSchema)
    .max(500)
    .optional()
    .describe(
      "Pages the change covered. Omit or pass [] for the whole project; when editing, omitted keeps the stored pages.",
    ),
};

export const listCheckpointsSchema = z.object({
  projectId: z.string().min(1),
});

export const saveCheckpointSchema = z.object({
  projectId: z.string().min(1),
  ...checkpointInputShape,
});

export const deleteCheckpointSchema = z.object({
  projectId: z.string().min(1),
  checkpointId: z.string().min(1),
});

export const EXCLUSION_MODES = ["contains", "regex"] as const;
export type ExclusionMode = (typeof EXCLUSION_MODES)[number];

const exclusionSchema = z.object({
  pattern: z.string().trim().min(1).max(500),
  mode: z.enum(EXCLUSION_MODES).default("contains"),
});

export const exclusionChangesShape = {
  add: z.array(exclusionSchema).max(100).optional(),
  remove: z.array(exclusionSchema).max(100).optional(),
};

export const getKeywordTargetExclusionsSchema = z.object({
  projectId: z.string().min(1),
});

export const updateKeywordTargetExclusionsSchema = z.object({
  projectId: z.string().min(1),
  ...exclusionChangesShape,
});

export type ExclusionInput = z.infer<typeof exclusionSchema>;

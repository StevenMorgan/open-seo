import { z } from "zod";
import { TIME_GROUPINGS } from "@/shared/time-grouping";

export const dashboardProjectInputSchema = z.object({
  projectId: z.string().min(1),
});

export const dashboardSetupStepSchema = z.enum([
  "competitor",
  "keywords",
  "audit",
  "mcp",
  "skills",
  "team",
  "project",
]);
export type DashboardSetupStep = z.infer<typeof dashboardSetupStepSchema>;
// Steps that complete when the workspace first runs that research, from the
// app or an agent.
export type DashboardResearchStep = Extract<
  DashboardSetupStep,
  "competitor" | "keywords"
>;
export const dashboardStepDismissalSchema = dashboardProjectInputSchema.extend({
  step: dashboardSetupStepSchema,
  dismissed: z.boolean(),
});

export const dashboardSiteTabSchema = z.enum([
  "overview",
  "keywords",
  "backlinks",
]);
/** The Organic traffic card's ranges: presets, or two dates of the user's. */
export const GA4_TRAFFIC_RANGES = [
  "last_28_days",
  "last_3_months",
  "last_6_months",
  "last_12_months",
  "custom",
] as const;
export type Ga4TrafficRange = (typeof GA4_TRAFFIC_RANGES)[number];

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const dashboardSearchSchema = z.object({
  tab: dashboardSiteTabSchema.optional().catch(undefined),
  // The Organic traffic card's range, custom dates and grouping. Unset
  // grouping follows the range.
  gaRange: z.enum(GA4_TRAFFIC_RANGES).optional().catch(undefined),
  gaStart: isoDate.optional().catch(undefined),
  gaEnd: isoDate.optional().catch(undefined),
  gaGroup: z.enum(TIME_GROUPINGS).optional().catch(undefined),
});
export type DashboardSearch = z.infer<typeof dashboardSearchSchema>;

export const ga4TrafficInputSchema = dashboardProjectInputSchema
  .extend({
    range: z.enum(GA4_TRAFFIC_RANGES).default("last_28_days"),
    startDate: isoDate.optional(),
    endDate: isoDate.optional(),
    grouping: z.enum(TIME_GROUPINGS).optional(),
  })
  .refine(
    (input) =>
      input.range !== "custom" ||
      (input.startDate !== undefined &&
        input.endDate !== undefined &&
        input.startDate <= input.endDate),
    { message: "A custom range needs a start date on or before its end." },
  );
export type Ga4TrafficInput = z.infer<typeof ga4TrafficInputSchema>;
export const dashboardBacklinksInputSchema = dashboardProjectInputSchema.extend(
  { kind: z.enum(["new", "lost", "all"]).default("new") },
);

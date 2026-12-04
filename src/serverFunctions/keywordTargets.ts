import { createServerFn } from "@tanstack/react-start";
import { KeywordTargetService } from "@/server/features/keyword-targets/services/KeywordTargetService";
import { RankTargetCheckService } from "@/server/features/keyword-targets/services/rankTargetCheck";
import { GscTargetCheckService } from "@/server/features/keyword-targets/services/gscTargetCheck";
import { GscDailySeriesService } from "@/server/features/keyword-targets/services/gscDailySeries";
import { CheckpointService } from "@/server/features/keyword-targets/services/CheckpointService";
import { ExclusionService } from "@/server/features/keyword-targets/services/ExclusionService";
import { CheckpointComparisonService } from "@/server/features/keyword-targets/services/checkpointComparison";
import { requireProjectContext } from "@/serverFunctions/middleware";
import {
  deleteCheckpointSchema,
  getCheckpointComparisonSchema,
  getKeywordTargetDailySeriesSchema,
  getKeywordTargetExclusionsSchema,
  getKeywordTargetGscCheckSchema,
  getKeywordTargetRankCheckSchema,
  getKeywordTargetsSchema,
  listCheckpointsSchema,
  saveCheckpointSchema,
  setKeywordTargetsSchema,
  updateKeywordTargetExclusionsSchema,
} from "@/types/schemas/keywordTargets";

// Everything reaching these entry points is a person working in their own
// project; SAM and MCP writes go through the same service with their own
// author.

export const getKeywordTargets = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(getKeywordTargetsSchema)
  .handler(async ({ data, context }) =>
    KeywordTargetService.listTargets(context.project, data),
  );

export const setKeywordTargets = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(setKeywordTargetsSchema)
  .handler(async ({ data, context }) =>
    KeywordTargetService.setTargets(context.project, data, "user"),
  );

export const getKeywordTargetGscCheck = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(getKeywordTargetGscCheckSchema)
  .handler(async ({ data, context }) =>
    GscTargetCheckService.checkGscTargets(context.project, data),
  );

export const getKeywordTargetRankCheck = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(getKeywordTargetRankCheckSchema)
  .handler(async ({ data, context }) =>
    RankTargetCheckService.checkRankTargets(context.project, data),
  );

export const getKeywordTargetDailySeries = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(getKeywordTargetDailySeriesSchema)
  .handler(async ({ data, context }) =>
    GscDailySeriesService.getKeywordDailySeries(context.project, data),
  );

export const getCheckpointComparison = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(getCheckpointComparisonSchema)
  .handler(async ({ data, context }) =>
    CheckpointComparisonService.compareAroundCheckpoint(context.project, data),
  );

export const listCheckpoints = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(listCheckpointsSchema)
  .handler(async ({ context }) =>
    CheckpointService.listCheckpoints(context.projectId),
  );

export const saveCheckpoint = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(saveCheckpointSchema)
  .handler(async ({ data, context }) =>
    CheckpointService.saveCheckpoint(context.project, data, "user"),
  );

export const deleteCheckpoint = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(deleteCheckpointSchema)
  .handler(async ({ data, context }) =>
    CheckpointService.deleteCheckpoint(context.projectId, data.checkpointId),
  );

export const getKeywordTargetExclusions = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(getKeywordTargetExclusionsSchema)
  .handler(async ({ context }) =>
    ExclusionService.listExclusions(context.projectId),
  );

export const updateKeywordTargetExclusions = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(updateKeywordTargetExclusionsSchema)
  .handler(async ({ data, context }) =>
    ExclusionService.updateExclusions(context.projectId, data, "user"),
  );

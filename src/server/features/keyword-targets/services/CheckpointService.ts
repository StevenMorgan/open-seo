import { runBatch } from "@/db/runBatch";
import { KeywordTargetRepository } from "@/server/features/keyword-targets/repositories/KeywordTargetRepository";
import {
  checkTargetUrl,
  type TargetProject,
  type TargetRejection,
} from "@/server/features/keyword-targets/services/KeywordTargetService";
import { AppError } from "@/server/lib/errors";
import type { ContextAuthor } from "@/types/schemas/projectContext";

// Checkpoints: dated notes of site changes, for the whole project or a list of
// pages, drawn on charts and used for the "around a checkpoint" comparison.

function isCalendarDate(value: string): boolean {
  const date = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

async function listCheckpoints(projectId: string) {
  const checkpoints = await KeywordTargetRepository.listCheckpoints(projectId);
  return checkpoints.map((checkpoint) => ({
    id: checkpoint.id,
    date: checkpoint.date,
    label: checkpoint.label,
    notes: checkpoint.notes,
    createdAt: checkpoint.createdAt,
    createdBy: checkpoint.createdBy,
    pages: checkpoint.pages,
  }));
}

export type Checkpoint = Awaited<ReturnType<typeof listCheckpoints>>[number];

async function getCheckpoint(
  projectId: string,
  checkpointId: string,
): Promise<Checkpoint> {
  const checkpoint = (await listCheckpoints(projectId)).find(
    (row) => row.id === checkpointId,
  );
  if (!checkpoint) throw new AppError("NOT_FOUND", "Checkpoint not found");
  return checkpoint;
}

async function saveCheckpoint(
  project: TargetProject,
  input: {
    checkpointId?: string;
    date: string;
    label: string;
    notes?: string;
    pages?: string[];
  },
  author: ContextAuthor,
) {
  if (!isCalendarDate(input.date)) {
    throw new AppError("VALIDATION_ERROR", "Use a real date as YYYY-MM-DD.");
  }
  if (input.checkpointId) await getCheckpoint(project.id, input.checkpointId);

  const rejectedPages: TargetRejection[] = [];
  const pages = new Map<string, { targetKey: string; url: string }>();
  for (const page of input.pages ?? []) {
    const checked = checkTargetUrl(project.domain, page);
    if (checked.ok) {
      pages.set(checked.key, { targetKey: checked.key, url: checked.url });
    } else {
      rejectedPages.push({ url: page, reason: checked.reason });
    }
  }

  const id = input.checkpointId ?? crypto.randomUUID();
  const fields = {
    date: input.date,
    label: input.label,
    notes: input.notes || null,
  };
  await runBatch((tx) => [
    input.checkpointId
      ? KeywordTargetRepository.updateCheckpoint(tx, project.id, id, fields)
      : KeywordTargetRepository.insertCheckpoint(tx, {
          id,
          projectId: project.id,
          ...fields,
          createdBy: author,
        }),
    ...(input.pages !== undefined || !input.checkpointId
      ? KeywordTargetRepository.replaceCheckpointPages(tx, id, [
          ...pages.values(),
        ])
      : []),
  ]);

  return {
    checkpoint: await getCheckpoint(project.id, id),
    rejectedPages,
  };
}

async function deleteCheckpoint(projectId: string, checkpointId: string) {
  return {
    deleted: await KeywordTargetRepository.deleteCheckpoint(
      projectId,
      checkpointId,
    ),
  };
}

export const CheckpointService = {
  listCheckpoints,
  getCheckpoint,
  saveCheckpoint,
  deleteCheckpoint,
} as const;

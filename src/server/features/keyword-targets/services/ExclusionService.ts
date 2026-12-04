import { runBatch } from "@/db/runBatch";
import { KeywordTargetRepository } from "@/server/features/keyword-targets/repositories/KeywordTargetRepository";
import { AppError } from "@/server/lib/errors";
import type { ExclusionInput } from "@/types/schemas/keywordTargets";
import type { ContextAuthor } from "@/types/schemas/projectContext";

// URL patterns that never count as a competing page in the Search Console
// check (pagination, internal search, a blog the site is happy to rank).

function isValidRegex(pattern: string): boolean {
  try {
    return new RegExp(pattern).source.length > 0;
  } catch {
    return false;
  }
}

async function listExclusions(projectId: string) {
  const rows = await KeywordTargetRepository.listExclusions(projectId);
  return rows.map((row) => ({
    id: row.id,
    pattern: row.pattern,
    mode: row.mode,
    createdAt: row.createdAt,
    createdBy: row.createdBy,
  }));
}

export type Exclusion = Awaited<ReturnType<typeof listExclusions>>[number];

/** Whether a page URL matches any exclusion (case-insensitive). */
export function buildExclusionMatcher(
  exclusions: Pick<Exclusion, "pattern" | "mode">[],
): (url: string) => boolean {
  const contains = exclusions
    .filter((row) => row.mode === "contains")
    .map((row) => row.pattern.toLowerCase());
  const regexes = exclusions.flatMap((row) => {
    if (row.mode !== "regex") return [];
    try {
      return [new RegExp(row.pattern, "i")];
    } catch {
      return [];
    }
  });
  return (url) => {
    const lower = url.toLowerCase();
    return (
      contains.some((pattern) => lower.includes(pattern)) ||
      regexes.some((regex) => regex.test(url))
    );
  };
}

async function updateExclusions(
  projectId: string,
  input: { add?: ExclusionInput[]; remove?: ExclusionInput[] },
  author: ContextAuthor,
) {
  const invalid = (input.add ?? []).find(
    (row) => row.mode === "regex" && !isValidRegex(row.pattern),
  );
  if (invalid) {
    throw new AppError(
      "VALIDATION_ERROR",
      `Not a valid regular expression: ${invalid.pattern}`,
    );
  }
  await runBatch((tx) => [
    ...(input.remove ?? []).map((row) =>
      KeywordTargetRepository.deleteExclusion(tx, projectId, row),
    ),
    ...KeywordTargetRepository.insertExclusions(
      tx,
      projectId,
      input.add ?? [],
      author,
    ),
  ]);
  return listExclusions(projectId);
}

export const ExclusionService = {
  listExclusions,
  updateExclusions,
} as const;

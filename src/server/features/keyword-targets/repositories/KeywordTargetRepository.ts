import { and, asc, desc, eq, inArray, ne, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import type { runBatch } from "@/db/runBatch";
import {
  keywordTargetExclusions,
  keywordTargets,
  projectCheckpointPages,
  projectCheckpoints,
  projects,
  savedKeywords,
} from "@/db/schema";
import type { ContextAuthor } from "@/types/schemas/projectContext";
import type { ExclusionMode } from "@/types/schemas/keywordTargets";

// Backing store for keyword target pages. Reads execute directly; writes are
// statement builders the service runs atomically inside one `runBatch`, so a
// failing change can't leave the project half-updated. Every statement is
// scoped by project.

type Tx = Parameters<Parameters<typeof runBatch>[0]>[0];

type Market = { locationCode: number; languageCode: string };

export type TargetWriteRow = {
  keyword: string;
  targetUrl: string;
  targetKey: string;
  // null = the caller omitted it: keep the stored value (isPrimary only while
  // the target page is unchanged).
  isPrimary: boolean | null;
  notes: string | null | undefined;
};

// D1 caps bound parameters per statement (~100), so multi-row writes and
// IN-lists are chunked into several statements within the same atomic batch.
const ROWS_PER_INSERT = 8;
const VALUES_PER_LIST = 80;

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

async function getProjectDomain(projectId: string) {
  const [row] = await db
    .select({ domain: projects.domain })
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);
  return row?.domain ?? null;
}

async function listTargets(
  projectId: string,
  filter: { market?: Market; targetKeys?: string[] } = {},
) {
  const conditions: SQL[] = [eq(keywordTargets.projectId, projectId)];
  if (filter.market) {
    conditions.push(
      eq(keywordTargets.locationCode, filter.market.locationCode),
      eq(keywordTargets.languageCode, filter.market.languageCode),
    );
  }
  if (filter.targetKeys) {
    if (filter.targetKeys.length === 0) return [];
    const rows = [];
    for (const keys of chunk(filter.targetKeys, VALUES_PER_LIST)) {
      rows.push(
        ...(await db
          .select()
          .from(keywordTargets)
          .where(and(...conditions, inArray(keywordTargets.targetKey, keys)))
          .orderBy(asc(keywordTargets.targetKey), asc(keywordTargets.keyword))),
      );
    }
    return rows;
  }
  return db
    .select()
    .from(keywordTargets)
    .where(and(...conditions))
    .orderBy(asc(keywordTargets.targetKey), asc(keywordTargets.keyword));
}

/** Targets for these keywords in any market; callers match the market. */
async function listTargetsForKeywords(projectId: string, keywords: string[]) {
  const unique = [...new Set(keywords)];
  const rows = [];
  for (const keywordChunk of chunk(unique, VALUES_PER_LIST)) {
    rows.push(
      ...(await db
        .select()
        .from(keywordTargets)
        .where(
          and(
            eq(keywordTargets.projectId, projectId),
            inArray(keywordTargets.keyword, keywordChunk),
          ),
        )),
    );
  }
  return rows;
}

/**
 * Upsert by (project, keyword, market). Omitted notes keep the stored notes;
 * an omitted primary flag survives only while the target page is unchanged,
 * so a keyword moved to a new page never claims to be that page's primary.
 */
function upsertTargets(
  tx: Tx,
  projectId: string,
  market: Market,
  rows: TargetWriteRow[],
  updatedBy: ContextAuthor,
) {
  const updatedAt = new Date().toISOString();
  const build = (
    rowChunk: TargetWriteRow[],
    opts: { setPrimary: boolean; setNotes: boolean },
  ) =>
    tx
      .insert(keywordTargets)
      .values(
        rowChunk.map((row) => ({
          id: crypto.randomUUID(),
          projectId,
          keyword: row.keyword,
          locationCode: market.locationCode,
          languageCode: market.languageCode,
          targetUrl: row.targetUrl,
          targetKey: row.targetKey,
          isPrimary: row.isPrimary ?? false,
          notes: row.notes || null,
          updatedAt,
          updatedBy,
        })),
      )
      .onConflictDoUpdate({
        target: [
          keywordTargets.projectId,
          keywordTargets.keyword,
          keywordTargets.locationCode,
          keywordTargets.languageCode,
        ],
        set: {
          targetUrl: sql`excluded.target_url`,
          targetKey: sql`excluded.target_key`,
          isPrimary: opts.setPrimary
            ? sql`excluded.is_primary`
            : sql`case when ${keywordTargets.targetKey} = excluded.target_key then ${keywordTargets.isPrimary} else excluded.is_primary end`,
          ...(opts.setNotes ? { notes: sql`excluded.notes` } : {}),
          updatedAt,
          updatedBy,
        },
      });

  const statements: Promise<unknown>[] = [];
  for (const setPrimary of [true, false]) {
    for (const setNotes of [true, false]) {
      const group = rows.filter(
        (row) =>
          (row.isPrimary !== null) === setPrimary &&
          (row.notes !== undefined) === setNotes,
      );
      for (const rowChunk of chunk(group, ROWS_PER_INSERT)) {
        statements.push(build(rowChunk, { setPrimary, setNotes }));
      }
    }
  }
  return statements;
}

/** Clear the primary flag from every other keyword targeting this page. */
function clearOtherPrimaries(
  tx: Tx,
  projectId: string,
  market: Market,
  targetKey: string,
  keepKeyword: string,
) {
  return tx
    .update(keywordTargets)
    .set({ isPrimary: false })
    .where(
      and(
        eq(keywordTargets.projectId, projectId),
        eq(keywordTargets.locationCode, market.locationCode),
        eq(keywordTargets.languageCode, market.languageCode),
        eq(keywordTargets.targetKey, targetKey),
        ne(keywordTargets.keyword, keepKeyword),
      ),
    );
}

function deleteTargets(
  tx: Tx,
  projectId: string,
  market: Market,
  keywords: string[],
) {
  return chunk(keywords, VALUES_PER_LIST).map((keywordChunk) =>
    tx
      .delete(keywordTargets)
      .where(
        and(
          eq(keywordTargets.projectId, projectId),
          eq(keywordTargets.locationCode, market.locationCode),
          eq(keywordTargets.languageCode, market.languageCode),
          inArray(keywordTargets.keyword, keywordChunk),
        ),
      ),
  );
}

/** Every keyword in the market whose target is fromKey gets the new page. */
function moveTargets(
  tx: Tx,
  projectId: string,
  market: Market,
  move: {
    fromKey: string;
    toUrl: string;
    toKey: string;
    clearPrimary: boolean;
  },
  updatedBy: ContextAuthor,
) {
  return tx
    .update(keywordTargets)
    .set({
      targetUrl: move.toUrl,
      targetKey: move.toKey,
      ...(move.clearPrimary ? { isPrimary: false } : {}),
      updatedAt: new Date().toISOString(),
      updatedBy,
    })
    .where(
      and(
        eq(keywordTargets.projectId, projectId),
        eq(keywordTargets.locationCode, market.locationCode),
        eq(keywordTargets.languageCode, market.languageCode),
        eq(keywordTargets.targetKey, move.fromKey),
      ),
    );
}

/**
 * A saved-keywords list condition on the keyword's target in its own market:
 * any target, none, or a target on this page.
 */
function savedKeywordTargetCondition(filter: {
  hasTarget?: boolean;
  targetKey?: string;
}): SQL | undefined {
  if (filter.hasTarget === undefined && filter.targetKey === undefined) {
    return undefined;
  }
  const match = sql`select 1 from ${keywordTargets}
    where ${keywordTargets.projectId} = ${savedKeywords.projectId}
    and ${keywordTargets.keyword} = ${savedKeywords.keyword}
    and ${keywordTargets.locationCode} = ${savedKeywords.locationCode}
    and ${keywordTargets.languageCode} = ${savedKeywords.languageCode}`;
  if (filter.targetKey !== undefined) {
    return sql`exists (${match} and ${keywordTargets.targetKey} = ${filter.targetKey})`;
  }
  return filter.hasTarget ? sql`exists (${match})` : sql`not exists (${match})`;
}

async function listCheckpoints(projectId: string) {
  const [checkpoints, pages] = await Promise.all([
    db
      .select()
      .from(projectCheckpoints)
      .where(eq(projectCheckpoints.projectId, projectId))
      .orderBy(
        desc(projectCheckpoints.date),
        desc(projectCheckpoints.createdAt),
      ),
    db
      .select({
        checkpointId: projectCheckpointPages.checkpointId,
        targetKey: projectCheckpointPages.targetKey,
        url: projectCheckpointPages.url,
      })
      .from(projectCheckpointPages)
      .innerJoin(
        projectCheckpoints,
        eq(projectCheckpoints.id, projectCheckpointPages.checkpointId),
      )
      .where(eq(projectCheckpoints.projectId, projectId))
      .orderBy(asc(projectCheckpointPages.url)),
  ]);
  return checkpoints.map((checkpoint) => ({
    ...checkpoint,
    pages: pages
      .filter((page) => page.checkpointId === checkpoint.id)
      .map(({ targetKey, url }) => ({ targetKey, url })),
  }));
}

function insertCheckpoint(
  tx: Tx,
  row: {
    id: string;
    projectId: string;
    date: string;
    label: string;
    notes: string | null;
    createdBy: ContextAuthor;
  },
) {
  return tx
    .insert(projectCheckpoints)
    .values({ ...row, createdAt: new Date().toISOString() });
}

function updateCheckpoint(
  tx: Tx,
  projectId: string,
  checkpointId: string,
  fields: { date: string; label: string; notes: string | null },
) {
  return tx
    .update(projectCheckpoints)
    .set(fields)
    .where(
      and(
        eq(projectCheckpoints.id, checkpointId),
        eq(projectCheckpoints.projectId, projectId),
      ),
    );
}

// Page writes are keyed by checkpoint id alone; the service only reaches them
// after loading the checkpoint through its project.
function replaceCheckpointPages(
  tx: Tx,
  checkpointId: string,
  pages: { targetKey: string; url: string }[],
) {
  return [
    tx
      .delete(projectCheckpointPages)
      .where(eq(projectCheckpointPages.checkpointId, checkpointId)),
    ...chunk(pages, 30).map((pageChunk) =>
      tx
        .insert(projectCheckpointPages)
        .values(pageChunk.map((page) => ({ checkpointId, ...page }))),
    ),
  ];
}

async function deleteCheckpoint(projectId: string, checkpointId: string) {
  const deleted = await db
    .delete(projectCheckpoints)
    .where(
      and(
        eq(projectCheckpoints.id, checkpointId),
        eq(projectCheckpoints.projectId, projectId),
      ),
    )
    .returning({ id: projectCheckpoints.id });
  return deleted.length > 0;
}

async function listExclusions(projectId: string) {
  return db
    .select()
    .from(keywordTargetExclusions)
    .where(eq(keywordTargetExclusions.projectId, projectId))
    .orderBy(
      asc(keywordTargetExclusions.mode),
      asc(keywordTargetExclusions.pattern),
    );
}

function insertExclusions(
  tx: Tx,
  projectId: string,
  rows: { pattern: string; mode: ExclusionMode }[],
  createdBy: ContextAuthor,
) {
  const createdAt = new Date().toISOString();
  return chunk(rows, 15).map((rowChunk) =>
    tx
      .insert(keywordTargetExclusions)
      .values(
        rowChunk.map((row) => ({
          id: crypto.randomUUID(),
          projectId,
          ...row,
          createdAt,
          createdBy,
        })),
      )
      .onConflictDoNothing(),
  );
}

function deleteExclusion(
  tx: Tx,
  projectId: string,
  row: { pattern: string; mode: ExclusionMode },
) {
  return tx
    .delete(keywordTargetExclusions)
    .where(
      and(
        eq(keywordTargetExclusions.projectId, projectId),
        eq(keywordTargetExclusions.mode, row.mode),
        eq(keywordTargetExclusions.pattern, row.pattern),
      ),
    );
}

export const KeywordTargetRepository = {
  getProjectDomain,
  listTargets,
  listTargetsForKeywords,
  upsertTargets,
  clearOtherPrimaries,
  deleteTargets,
  moveTargets,
  savedKeywordTargetCondition,
  listCheckpoints,
  insertCheckpoint,
  updateCheckpoint,
  replaceCheckpointPages,
  deleteCheckpoint,
  listExclusions,
  insertExclusions,
  deleteExclusion,
} as const;

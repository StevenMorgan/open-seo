import { runBatch } from "@/db/runBatch";
import {
  KeywordTargetRepository,
  type TargetWriteRow,
} from "@/server/features/keyword-targets/repositories/KeywordTargetRepository";
import {
  bareHost,
  cleanTargetUrl,
  urlKey,
} from "@/server/features/keyword-targets/targetUrls";
import { normalizeKeyword } from "@/server/features/keywords/services/research/helpers";
import { resolveMarket } from "@/shared/keyword-locations";
import type { KeywordTargetChanges } from "@/types/schemas/keywordTargets";
import type { ContextAuthor } from "@/types/schemas/projectContext";

// Keyword target pages: one current target page per keyword per market, dated
// checkpoints and competing-page exclusions. Every surface (app, MCP, SAM)
// writes through here, so domain checks and keyword normalisation can't drift.

export type TargetProject = {
  id: string;
  domain: string | null;
  locationCode: number;
  languageCode: string;
};

export type Market = { locationCode: number; languageCode: string };

export type KeywordTargetSummary = {
  url: string;
  isPrimary: boolean;
  notes: string | null;
};

export type KeywordTargetView = KeywordTargetSummary & {
  keyword: string;
  targetKey: string;
  updatedAt: string;
  updatedBy: ContextAuthor;
};

export type TargetRejection = {
  keyword?: string;
  url?: string;
  reason: string;
};

type TargetRow = Awaited<
  ReturnType<typeof KeywordTargetRepository.listTargets>
>[number];

export function resolveTargetMarket(
  project: TargetProject,
  input: { locationCode?: number; languageCode?: string } = {},
): Market {
  return resolveMarket(input, project);
}

export function toTargetView(row: TargetRow): KeywordTargetView {
  return {
    keyword: row.keyword,
    url: row.targetUrl,
    targetKey: row.targetKey,
    isPrimary: row.isPrimary,
    notes: row.notes,
    updatedAt: row.updatedAt,
    updatedBy: row.updatedBy,
  };
}

/** Clean a URL and check it is on the project's domain, www-insensitive. */
export function checkTargetUrl(
  domain: string | null,
  input: string,
): { ok: true; url: string; key: string } | { ok: false; reason: string } {
  const url = cleanTargetUrl(input);
  if (!url) return { ok: false, reason: "Not a valid http(s) URL." };
  const projectHost = domain ? bareHost(domain) : "";
  if (!projectHost) {
    return {
      ok: false,
      reason: "The project has no domain set, so it can't have target pages.",
    };
  }
  if (bareHost(url) !== projectHost) {
    return {
      ok: false,
      reason: `Not on the project's domain (${projectHost}).`,
    };
  }
  return { ok: true, url, key: urlKey(url) };
}

type TargetPageGroup = {
  url: string;
  targetKey: string;
  primaryKeyword: string | null;
  keywords: KeywordTargetView[];
};

function groupByPage(targets: KeywordTargetView[]): TargetPageGroup[] {
  const pages = new Map<string, TargetPageGroup>();
  for (const target of targets) {
    let page = pages.get(target.targetKey);
    if (!page) {
      page = {
        url: target.url,
        targetKey: target.targetKey,
        primaryKeyword: null,
        keywords: [],
      };
      pages.set(target.targetKey, page);
    }
    page.keywords.push(target);
    if (target.isPrimary) page.primaryKeyword = target.keyword;
  }
  return [...pages.values()];
}

async function listTargets(
  project: TargetProject,
  input: { locationCode?: number; languageCode?: string } = {},
) {
  const market = resolveTargetMarket(project, input);
  const rows = await KeywordTargetRepository.listTargets(project.id, {
    market,
  });
  const targets = rows.map(toTargetView);
  return { market, targets, pages: groupByPage(targets) };
}

type SetTargetsResult = {
  market: Market;
  set: number;
  cleared: number;
  moved: number;
  rejected: TargetRejection[];
};

/**
 * Applies clear, then set, then move, in one atomic batch. Rows that can't be
 * applied (off the project's domain, a second primary for one page, a move
 * from a page nothing targets) come back in `rejected` instead of failing the
 * whole batch.
 */
async function setTargets(
  project: TargetProject,
  input: KeywordTargetChanges & {
    locationCode?: number;
    languageCode?: string;
  },
  author: ContextAuthor,
): Promise<SetTargetsResult> {
  const market = resolveTargetMarket(project, input);
  const rejected: TargetRejection[] = [];

  const clearKeywords = [
    ...new Set(
      (input.clear ?? []).map(normalizeKeyword).filter((k) => k.length > 0),
    ),
  ];

  // Last row wins for a repeated keyword.
  const byKeyword = new Map<string, TargetWriteRow>();
  for (const row of input.set ?? []) {
    const keyword = normalizeKeyword(row.keyword);
    if (!keyword) {
      rejected.push({ keyword: row.keyword, reason: "Empty keyword." });
      continue;
    }
    const checked = checkTargetUrl(project.domain, row.targetUrl);
    if (!checked.ok) {
      rejected.push({ keyword, url: row.targetUrl, reason: checked.reason });
      byKeyword.delete(keyword);
      continue;
    }
    byKeyword.set(keyword, {
      keyword,
      targetUrl: checked.url,
      targetKey: checked.key,
      isPrimary: row.isPrimary ?? null,
      notes: row.notes,
    });
  }

  // One primary per page: the first row in the request that claims it keeps it.
  const primaryByKey = new Map<string, string>();
  const setRows: TargetWriteRow[] = [];
  for (const row of byKeyword.values()) {
    if (row.isPrimary) {
      const holder = primaryByKey.get(row.targetKey);
      if (holder) {
        rejected.push({
          keyword: row.keyword,
          url: row.targetUrl,
          reason: `"${holder}" is already marked primary for this page in this request.`,
        });
        continue;
      }
      primaryByKey.set(row.targetKey, row.keyword);
    }
    setRows.push(row);
  }

  let move: {
    fromKey: string;
    toUrl: string;
    toKey: string;
    clearPrimary: boolean;
    count: number;
  } | null = null;
  if (input.move) {
    const destination = checkTargetUrl(project.domain, input.move.toUrl);
    const fromKey = urlKey(input.move.fromUrl);
    if (!destination.ok) {
      rejected.push({ url: input.move.toUrl, reason: destination.reason });
    } else if (fromKey === destination.key) {
      rejected.push({
        url: input.move.toUrl,
        reason: "The two URLs are the same page.",
      });
    } else {
      const existing = await KeywordTargetRepository.listTargets(project.id, {
        market,
        targetKeys: [fromKey, destination.key],
      });
      const count = existing.filter((row) => row.targetKey === fromKey).length;
      if (count === 0) {
        rejected.push({
          url: input.move.fromUrl,
          reason: "No keyword in this market targets that page.",
        });
      } else {
        move = {
          fromKey,
          toUrl: destination.url,
          toKey: destination.key,
          // The destination already has a main keyword: moved keywords join
          // it as ordinary ones.
          clearPrimary: existing.some(
            (row) => row.targetKey === destination.key && row.isPrimary,
          ),
          count,
        };
      }
    }
  }

  const cleared =
    clearKeywords.length > 0
      ? (
          await KeywordTargetRepository.listTargetsForKeywords(
            project.id,
            clearKeywords,
          )
        ).filter(
          (row) =>
            row.locationCode === market.locationCode &&
            row.languageCode === market.languageCode,
        ).length
      : 0;

  await runBatch((tx) => [
    ...KeywordTargetRepository.deleteTargets(
      tx,
      project.id,
      market,
      clearKeywords,
    ),
    ...[...primaryByKey].map(([targetKey, keyword]) =>
      KeywordTargetRepository.clearOtherPrimaries(
        tx,
        project.id,
        market,
        targetKey,
        keyword,
      ),
    ),
    ...KeywordTargetRepository.upsertTargets(
      tx,
      project.id,
      market,
      setRows,
      author,
    ),
    ...(move
      ? [
          KeywordTargetRepository.moveTargets(
            tx,
            project.id,
            market,
            move,
            author,
          ),
        ]
      : []),
  ]);

  return {
    market,
    set: setRows.length,
    cleared,
    moved: move?.count ?? 0,
    rejected,
  };
}

/** Targets keyed by keyword for one market, for joining onto other rows. */
async function targetsByKeyword(
  projectId: string,
  market: Market,
  keywords: string[],
): Promise<Map<string, TargetRow>> {
  const rows = await KeywordTargetRepository.listTargetsForKeywords(
    projectId,
    keywords.map(normalizeKeyword),
  );
  return new Map(
    rows
      .filter(
        (row) =>
          row.locationCode === market.locationCode &&
          row.languageCode === market.languageCode,
      )
      .map((row) => [row.keyword, row]),
  );
}

function toSummary(row: TargetRow | undefined): KeywordTargetSummary | null {
  return row
    ? { url: row.targetUrl, isPrimary: row.isPrimary, notes: row.notes }
    : null;
}

/** Each saved keyword's target in its own market. */
async function attachSavedKeywordTargets<
  Row extends { keyword: string; locationCode: number; languageCode: string },
>(
  projectId: string,
  rows: Row[],
): Promise<(Row & { target: KeywordTargetSummary | null })[]> {
  if (rows.length === 0) return [];
  const targets = await KeywordTargetRepository.listTargetsForKeywords(
    projectId,
    rows.map((row) => row.keyword),
  );
  const byMarketKeyword = new Map(
    targets.map((row) => [
      `${row.locationCode}|${row.languageCode}|${row.keyword}`,
      row,
    ]),
  );
  return rows.map((row) => ({
    ...row,
    target: toSummary(
      byMarketKeyword.get(
        `${row.locationCode}|${row.languageCode}|${normalizeKeyword(row.keyword)}`,
      ),
    ),
  }));
}

/** The saved-keywords list condition for a target filter. */
function savedKeywordTargetCondition(filter: {
  hasTarget?: boolean;
  targetUrl?: string;
}) {
  return KeywordTargetRepository.savedKeywordTargetCondition({
    hasTarget: filter.hasTarget,
    targetKey: filter.targetUrl ? urlKey(filter.targetUrl) : undefined,
  });
}

/** Set one target for keywords just saved or tracked in a market. */
async function setTargetForKeywords(
  project: TargetProject,
  market: Market,
  keywords: string[],
  targetUrl: string,
  author: ContextAuthor,
) {
  return setTargets(
    project,
    { ...market, set: keywords.map((keyword) => ({ keyword, targetUrl })) },
    author,
  );
}

export const KeywordTargetService = {
  listTargets,
  setTargets,
  setTargetForKeywords,
  targetsByKeyword,
  attachSavedKeywordTargets,
  savedKeywordTargetCondition,
} as const;

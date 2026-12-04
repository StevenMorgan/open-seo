import Papa from "papaparse";

export type ImportedTarget = {
  keyword: string;
  targetUrl: string;
  isPrimary?: boolean;
};

const KEYWORD_HEADERS = new Set(["keyword", "keywords"]);
const TARGET_HEADERS = new Set(["target_url", "target url", "target"]);
const TRUE_VALUES = new Set(["yes", "y", "true", "1", "x"]);

/**
 * A pasted keyword list: one keyword per line, or a CSV. A header row naming
 * a `keyword` column is skipped, and when it also names `target_url` (and
 * optionally `primary`) those columns become target pages, matching what the
 * saved keywords export writes. Keywords are deduplicated, ignoring case.
 */
export function parseKeywordImport(text: string): {
  keywords: string[];
  targets: ImportedTarget[];
} {
  const { data } = Papa.parse<string[]>(text.trim(), { skipEmptyLines: true });
  const header = (data[0] ?? []).map((cell) => cell.trim().toLowerCase());
  const hasHeader = header.some((cell) => KEYWORD_HEADERS.has(cell));
  const keywordCol = hasHeader
    ? header.findIndex((cell) => KEYWORD_HEADERS.has(cell))
    : 0;
  const targetCol = hasHeader
    ? header.findIndex((cell) => TARGET_HEADERS.has(cell))
    : -1;
  const primaryCol = hasHeader ? header.indexOf("primary") : -1;

  const seen = new Set<string>();
  const keywords: string[] = [];
  const targets: ImportedTarget[] = [];
  for (const row of hasHeader ? data.slice(1) : data) {
    const keyword = (row[keywordCol] ?? "").trim();
    const key = keyword.toLocaleLowerCase();
    if (!keyword || seen.has(key)) continue;
    seen.add(key);
    keywords.push(keyword);
    const targetUrl = targetCol >= 0 ? (row[targetCol] ?? "").trim() : "";
    if (!targetUrl) continue;
    targets.push({
      keyword,
      targetUrl,
      ...(primaryCol >= 0
        ? {
            isPrimary: TRUE_VALUES.has(
              (row[primaryCol] ?? "").trim().toLowerCase(),
            ),
          }
        : {}),
    });
  }
  return { keywords, targets };
}

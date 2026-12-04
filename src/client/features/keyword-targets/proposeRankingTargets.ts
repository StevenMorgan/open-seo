import { toast } from "sonner";
import {
  getKeywordTargets,
  setKeywordTargets,
} from "@/serverFunctions/keywordTargets";
import type { TargetMarket } from "./keywordTargetQueries";

/**
 * Keywords tracked from Search Console's striking-distance list come with the
 * page that ranks for them now. That page becomes the target of each keyword
 * that has none yet in the tracker's market; existing targets are kept.
 */
export async function proposeRankingTargets(
  projectId: string,
  market: TargetMarket,
  rankingPages: { keyword: string; url: string }[],
) {
  const { targets } = await getKeywordTargets({
    data: { projectId, ...market },
  });
  const targeted = new Set(targets.map((target) => target.keyword));
  const set = rankingPages
    .filter((row) => !targeted.has(row.keyword.trim().toLowerCase()))
    .map((row) => ({ keyword: row.keyword, targetUrl: row.url }));
  if (set.length === 0) return;
  const result = await setKeywordTargets({
    data: { projectId, ...market, set: set.slice(0, 500) },
  });
  if (result.set > 0) {
    toast.success(
      `Set the ranking page as the target of ${result.set} keyword${result.set === 1 ? "" : "s"}`,
    );
  }
}

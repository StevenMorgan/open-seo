import {
  createFileRoute,
  stripSearchParams,
  useNavigate,
} from "@tanstack/react-router";
import { z } from "zod";
import { TargetPagesPage } from "@/client/features/keyword-targets/TargetPagesPage";
import { pageHead } from "@/client/lib/pageHead";
import { TIME_GROUPINGS } from "@/shared/time-grouping";
import { SEARCH_PERFORMANCE_RANGES } from "@/types/schemas/search-performance";

const targetPagesSearchSchema = z.object({
  range: z
    .enum(SEARCH_PERFORMANCE_RANGES)
    .default("last_28_days")
    .catch("last_28_days"),
  /** Day, week or month per point on a keyword's chart; unset follows the
   *  range. */
  group: z.enum(TIME_GROUPINGS).optional().catch(undefined),
});

export const Route = createFileRoute("/_app/p/$projectId/target-pages")({
  head: () => pageHead("Target Pages"),
  validateSearch: targetPagesSearchSchema,
  search: {
    middlewares: [stripSearchParams({ range: "last_28_days" })],
  },
  component: TargetPagesRoute,
});

function TargetPagesRoute() {
  const { projectId } = Route.useParams();
  const { range, group } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  // Keyed, so open dialogs don't follow the project switcher.
  return (
    <TargetPagesPage
      key={projectId}
      projectId={projectId}
      range={range}
      onRangeChange={(next) =>
        void navigate({
          search: (prev) => ({ ...prev, range: next }),
          replace: true,
        })
      }
      grouping={group}
      onGroupingChange={(next) =>
        void navigate({
          search: (prev) => ({ ...prev, group: next }),
          replace: true,
        })
      }
    />
  );
}

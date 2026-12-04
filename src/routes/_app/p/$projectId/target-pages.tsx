import {
  createFileRoute,
  stripSearchParams,
  useNavigate,
} from "@tanstack/react-router";
import { z } from "zod";
import { TargetPagesPage } from "@/client/features/keyword-targets/TargetPagesPage";
import { pageHead } from "@/client/lib/pageHead";
import { SEARCH_PERFORMANCE_RANGES } from "@/types/schemas/search-performance";

const targetPagesSearchSchema = z.object({
  range: z
    .enum(SEARCH_PERFORMANCE_RANGES)
    .default("last_28_days")
    .catch("last_28_days"),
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
  const { range } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  // Keyed, so open dialogs don't follow the project switcher.
  return (
    <TargetPagesPage
      key={projectId}
      projectId={projectId}
      range={range}
      onRangeChange={(next) =>
        void navigate({ search: { range: next }, replace: true })
      }
    />
  );
}

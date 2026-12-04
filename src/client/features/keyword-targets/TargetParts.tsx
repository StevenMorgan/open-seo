import { PencilSimpleIcon, PlusIcon, StarIcon } from "@phosphor-icons/react";
import { cssVars } from "@/client/components/optic";
import type { TargetRejection } from "./keywordTargetQueries";
import { targetPath } from "./targetUrls";

export type GscStatus = "on_target" | "competing" | "target_absent" | "no_data";
export type RankStatus =
  | "on_target"
  | "other_page"
  | "not_ranking"
  | "not_checked"
  | "no_target";

type Tone = "good" | "warn" | "bad" | "none";

const TONE_COLOR: Record<Tone, string> = {
  good: "var(--o-good)",
  warn: "var(--o-warn)",
  bad: "var(--o-bad)",
  none: "var(--o-ink-3)",
};

export const GSC_STATUS: Record<
  GscStatus,
  { label: string; tone: Tone; help: string }
> = {
  on_target: {
    label: "On target",
    tone: "good",
    help: "The target page earns the keyword's impressions, with no competing page.",
  },
  competing: {
    label: "Competing",
    tone: "warn",
    help: "Another page earns at least 10% of the keyword's impressions.",
  },
  target_absent: {
    label: "Target absent",
    tone: "bad",
    help: "Other pages earned impressions and the target earned none.",
  },
  no_data: {
    label: "No data",
    tone: "none",
    help: "Search Console has no impressions for this keyword in the period.",
  },
};

export const RANK_STATUS: Record<RankStatus, { label: string; tone: Tone }> = {
  on_target: { label: "On target", tone: "good" },
  other_page: { label: "Other page", tone: "warn" },
  not_ranking: { label: "Not ranking", tone: "bad" },
  not_checked: { label: "Not checked", tone: "none" },
  no_target: { label: "No target", tone: "none" },
};

/** A coloured dot and a word, like the intent labels. */
export function StatusLabel({
  tone,
  label,
  title,
}: {
  tone: Tone;
  label: string;
  title?: string;
}) {
  return (
    <span className="o-intent" title={title}>
      <i className="o-dot" style={cssVars({ "--c": TONE_COLOR[tone] })} />
      <span className="truncate">{label}</span>
    </span>
  );
}

export function GscStatusLabel({ status }: { status: GscStatus }) {
  const meta = GSC_STATUS[status];
  return <StatusLabel tone={meta.tone} label={meta.label} title={meta.help} />;
}

/** One device's Rank Tracking status as words, with the ranking page. */
export function rankStatusText(check: {
  status: RankStatus;
  position: number | null;
  rankingUrl: string | null;
}) {
  const { label } = RANK_STATUS[check.status];
  if (check.status === "other_page" && check.rankingUrl)
    return `${label}: ranks ${check.position} with ${check.rankingUrl}`;
  if (check.status === "on_target") return `${label}: ranks ${check.position}`;
  return label;
}

/** One device's Rank Tracking status; the ranking page shows on hover. */
export function RankStatusLabel({
  check,
  device,
}: {
  check: {
    status: RankStatus;
    position: number | null;
    rankingUrl: string | null;
  };
  device?: string;
}) {
  const meta = RANK_STATUS[check.status];
  return (
    <StatusLabel
      tone={meta.tone}
      label={device ? `${device} ${meta.label.toLowerCase()}` : meta.label}
      title={rankStatusText(check)}
    />
  );
}

/**
 * A keyword's target page as a table cell: its path (with a star for the
 * page's primary keyword), or a quiet "Set target". Clicking either edits.
 */
export function TargetCell({
  target,
  onEdit,
  keyword,
  status,
}: {
  target: { url: string; isPrimary: boolean; notes: string | null } | null;
  onEdit: () => void;
  keyword: string;
  /** How the target is doing, as a dot before the path. */
  status?: { tone: Tone; text: string };
}) {
  if (!target) {
    return (
      <button
        type="button"
        className="kt-target kt-target-empty"
        aria-label={`Set a target page for ${keyword}`}
        onClick={(event) => {
          event.stopPropagation();
          onEdit();
        }}
      >
        <span className="o-nil kt-rest" aria-hidden>
          –
        </span>
        <span className="kt-reveal">
          <PlusIcon aria-hidden />
          Set target
        </span>
      </button>
    );
  }
  const title = [status?.text, target.url, target.notes]
    .filter(Boolean)
    .join("\n");
  return (
    <button
      type="button"
      className="kt-target"
      title={title}
      aria-label={`Edit the target page for ${keyword}`}
      onClick={(event) => {
        event.stopPropagation();
        onEdit();
      }}
    >
      {status ? (
        <i
          className="o-dot"
          style={cssVars({ "--c": TONE_COLOR[status.tone] })}
          aria-label={status.text}
        />
      ) : null}
      {target.isPrimary ? (
        <StarIcon
          weight="fill"
          className="kt-primary"
          aria-label="Primary keyword"
        />
      ) : null}
      <span className="kt-path">{targetPath(target.url)}</span>
      <PencilSimpleIcon className="kt-edit" aria-hidden />
    </button>
  );
}

/** Rows a write couldn't apply, and why. */
export function RejectedList({ rejected }: { rejected: TargetRejection[] }) {
  if (rejected.length === 0) return null;
  return (
    <div className="o-error-strip kt-rejected" role="alert">
      <div>
        <b>
          {rejected.length === 1
            ? "1 change wasn't applied"
            : `${rejected.length} changes weren't applied`}
        </b>
        <ul>
          {rejected.slice(0, 8).map((row, index) => (
            <li key={index}>
              {row.keyword ? <b>{row.keyword}</b> : null}
              {row.keyword && row.url ? " · " : null}
              {row.url ? <span className="kt-url">{row.url}</span> : null}
              {row.keyword || row.url ? ": " : null}
              {row.reason}
            </li>
          ))}
          {rejected.length > 8 ? (
            <li>…and {rejected.length - 8} more</li>
          ) : null}
        </ul>
      </div>
    </div>
  );
}

/** A tracked keyword's target, with a dot for the shown device's status. */
export function RankTargetCell({
  keyword,
  target,
  status,
  position,
  rankingUrl,
  onEdit,
}: {
  keyword: string;
  target: { url: string; isPrimary: boolean; notes: string | null } | null;
  status: RankStatus | null | undefined;
  position: number | null;
  rankingUrl: string | null;
  onEdit: () => void;
}) {
  return (
    <TargetCell
      keyword={keyword}
      target={target}
      onEdit={onEdit}
      status={
        status
          ? {
              tone: RANK_STATUS[status].tone,
              text: rankStatusText({ status, position, rankingUrl }),
            }
          : undefined
      }
    />
  );
}

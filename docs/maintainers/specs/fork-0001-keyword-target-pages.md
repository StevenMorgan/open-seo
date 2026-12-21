# Keyword target pages

## Status

Accepted (fork only). Upstream declined the same idea twice (every-app/open-seo#207, "not
accepting large changes right now"; every-app/open-seo#553, closed once rank-tracking accuracy
recovered). This design keeps the feature in its own tables and feature folder so it can be carried
across upstream releases, and could be offered upstream later as one focused change.

## Context

Every keyword a site works on is meant to rank with one page. OpenSEO already holds both halves of
the question "is it ranking with the right page?":

- Rank Tracking stores the URL that ranked for each keyword on each check.
- The Search Console integration can read, live, which of the site's pages earned impressions for a
  query and at what average position.

What it never stores is the intent: which page should rank. So the comparison "intended against
actual" happens by eye in a spreadsheet, and the most common fixable SEO problem, a keyword
ranking with the wrong page or splitting impressions between two pages, stays invisible.

Two related gaps make the result hard to act on:

- There is no record of when the site changed (a relaunch, a set of redirects, a rewritten page),
  so before and after has to be worked out by hand.
- Paid rank checks cover the keywords someone chose to track. Search Console covers far more of the
  long tail at no cost, but OpenSEO can't follow a keyword on its target page there.

## Decision

A project can record a **target page** for any keyword, and a set of dated **checkpoints**. Every
surface that shows keywords reads the same targets, and two derived checks compare them with
reality: Rank Tracking's ranking URL and Search Console's pages.

### One keyword, one target

A keyword has at most one current target per market (location and language), the same market key
saved keywords use. A page can be the target of many keywords; one of them can be marked
**primary** for that page. Several targets per keyword would make "on target" ambiguous, and the
case that seems to need them, a page being replaced, is handled by **moving** every keyword from one
URL to another in one operation, which is also how redirects are recorded.

Targets are their own rows, keyed by project, keyword and market, rather than columns on saved or
tracked keywords. That lets one target serve a saved keyword, a rank-tracked keyword in any tracker
for that market, and a Search Console query, without the keyword having to be saved or tracked
first. It also leaves upstream's tables untouched.

### Data model

All tables follow the D1 + Postgres dual-schema convention (`src/db/keyword-targets.schema.ts`
mirrored in `src/db/pg/keyword-targets.schema.ts`, schema-parity test, `pnpm db:generate` for both
dialects).

```
keyword_targets
  id, project_id FK → projects (cascade)
  keyword        text      -- normalised as saved keywords are (trimmed, lowercased)
  location_code  integer
  language_code  text
  target_url     text      -- the URL as the user means it, cleaned (https, lowercase host,
                           -- no fragment or tracking parameters)
  target_key     text      -- comparison key (see "Matching URLs")
  is_primary     boolean   -- the page's main keyword
  notes          text?     -- why it is targeted, what was tried
  updated_at, updated_by   -- "user" | "sam" | "mcp"
  UNIQUE (project_id, keyword, location_code, language_code)
  INDEX  (project_id, target_key)

project_checkpoints
  id, project_id FK → projects (cascade)
  date        text   -- YYYY-MM-DD, the day the change went live
  label       text   -- "Navigation relaunch"
  notes       text?
  created_at, created_by
  INDEX (project_id, date)

project_checkpoint_pages            -- empty = the checkpoint covers the whole project
  checkpoint_id FK → project_checkpoints (cascade)
  target_key    text
  url           text
  PK (checkpoint_id, target_key)

keyword_target_exclusions          -- URLs that never count as a competing page
  id, project_id FK → projects (cascade)
  pattern   text
  mode      text   -- "contains" | "regex"
  created_at, created_by
  UNIQUE (project_id, mode, pattern)
```

Targets must be on the project's domain (with or without `www`). Writes report rejected rows
rather than failing the whole batch.

### Matching URLs

Comparisons use one key, built from upstream's `canonicalUrlKey` (https, no `www`, lowercase host,
sorted query parameters, no fragment) plus two rules of our own: tracking parameters are dropped,
and a trailing slash is ignored on every path except the root. The same key is used for targets,
ranking URLs, Search Console pages and checkpoint pages, so no surface can disagree with another.

### Rank Tracking check

For each tracked keyword with a target in the tracker's market, the latest check per device gives:

- **On target**: the ranking URL's key equals the target key.
- **Other page**: the site ranks, with a different URL (shown).
- **Not ranking**: no position in the checked depth.

Devices are reported separately, because a tracker checks desktop, mobile or both. Local trackers
share their country's targets.

### Search Console check

For a window (default the last 28 days, ending at Search Console's usual three-day lag), the
keyword's rows by page give:

- **Target position**: the target page's impression-weighted average position, with its clicks,
  impressions and share of the keyword's impressions.
- **Competing page**: another page earns at least 10% of the keyword's impressions, with at least
  10 impressions. Excluded URLs never count. The thresholds match those the rejected Search Console
  tracker used and are constants, not settings.
- **Target absent**: other pages earned impressions and the target earned none.
- **No data**: Search Console has no impressions for the keyword in the window.

The table view reads Google live in a few requests: keywords are batched into an
`includingRegex` query filter with `query` and `page` dimensions. One keyword's day-by-day chart is
one more request with the `date` dimension, filtered to that query. Nothing from Search Console is
stored; the existing integration's caching applies.

### Checkpoints

A checkpoint is a dated note for the whole project or a list of pages. It is drawn as a marker on
the rank-history chart and on a keyword's Search Console chart, and a check can be run "around" a
checkpoint: the same window length before and after its date, for the keywords whose targets it
covers (all of them when it covers the project). When Search Console's lag cuts the after window
short, the before window is shortened to match, and the result carries `shortenedByLag: true` and
a `note` saying so (in the structured result, since some MCP clients show only that).

### Surfaces

Every write goes through one service (`src/server/features/keyword-targets/`), reached by TanStack
server functions for the app and by tools for the MCP server and SAM, so the three cannot drift.

**App**

- **Saved keywords**: a Target page column with inline edit, a bulk "Set target page" action, a
  filter (has target, no target, by page) and `target_url` / `primary` columns in CSV import and
  export.
- **Rank Tracking**: the target and its status per device beside each keyword; adding keywords
  accepts a target, and adding from Search Console's striking-distance selection proposes the page
  that currently ranks as the target.
- **Search Console Insights**: query rows show the target and flag a competing page.
- **Target pages** (new project page): keywords grouped by target page with the Search Console
  check, a keyword's daily chart with checkpoint markers, the "around a checkpoint" comparison, and
  the checkpoints and exclusions lists.
- **Rank history chart**: checkpoint markers.

**MCP and SAM**

- Existing tools gain targets: `save_keywords` and `add_rank_tracking_keywords` accept an optional
  `targetUrl` for the keywords in the call; `list_saved_keywords` returns each keyword's target and
  filters by it; `get_rank_tracker` returns the target and status per keyword and device.
- New tools: `list_keyword_targets`, `set_keyword_targets` (set, clear, or move every keyword from
  one URL to another), `check_keyword_targets` (Rank Tracking, Search Console or both, for a
  window or around a checkpoint), `list_checkpoints`, `save_checkpoint`, `delete_checkpoint` and
  `set_keyword_target_exclusions`. None of them spends credits: the Rank Tracking check reads stored
  checks, and Search Console is free.

## Alternatives considered

- **Columns on `rank_tracking_keywords`** (#207). The smallest change, but only tracked keywords
  could have targets, the same keyword in two trackers would hold two targets, and saved keywords
  and Search Console queries would get nothing.
- **Tags as targets.** Saved-keyword tags can carry a page by convention, but nothing would treat a
  tag as a URL, so nothing could compare it with a ranking URL. Tags on tracked keywords are
  requested separately (every-app/open-seo#620) and are left to upstream.
- **Several targets per keyword** (where the Search Console tracker fork ended up). Flexible, but
  "on target" stops having one answer.
- **Storing Search Console history** (#553). Keeps history past 16 months and makes views fast, but
  it is most of that design's size, and a site that needs long history usually already exports
  Search Console elsewhere.
- **Alerts.** The Search Console tracker added webhook alerts and reverted them the same day; a
  periodic check is enough until there is a clear need.

## Consequences

- Targets, checkpoints and exclusions belong to the project and are deleted with it.
- The Search Console check needs a connected property; without one, the Rank Tracking check still
  works.
- Thresholds are fixed. A site with many near-duplicate URLs relies on exclusions rather than
  tuning.
- Search Console numbers are as fresh as Google's, and the window ends three days back.

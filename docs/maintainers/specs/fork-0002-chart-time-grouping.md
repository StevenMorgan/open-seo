# Chart time grouping

## Status

Accepted (fork only). It is small and self-contained, and could be offered upstream as one focused
change.

## Context

The date-based charts plot one point per day: the performance chart on Search Console Insights (and
in its query and page drawer), a keyword's chart on Target Pages, and the dashboard's Organic traffic
card, which reads Google Analytics. Day by day is right for a
week or a month, but over a quarter or longer the weekday and weekend cycle and single-day spikes
hide the trend, and there is no way to change the x-axis. Reading a period, or comparing one period
with another, means exporting the numbers and adding them up elsewhere.

The Search Console page also stopped at three months, the length at which daily points start to be
too many to read, and the Organic traffic card showed only the last 28 days.

## Decision

### One control, three groupings

All three get a **Daily / Weekly / Monthly** control. Each point is then one day, one week or one
calendar month.

- **Default.** Daily up to about three months, weekly beyond. Monthly is never the default; it is
  there when someone wants it.
- **Remembered in the URL.** The choice is a `group` search parameter on Search Console Insights and
  on Target Pages, as the date range already is, and `gaGroup` (with `gaRange`, `gaStart` and
  `gaEnd`) on the dashboard, so a link opens the same view. Unset, the grouping follows the range.
  The query and page drawer and the keyword dialog follow their page's choice rather than keeping
  their own.

### Periods

- **Weeks run Monday to Sunday** (ISO 8601, the convention in the UK and most of Europe).
- **Months are calendar months.**
- Dates are the source's own (Search Console's, or the Google Analytics property's time zone), taken
  as given.
- A window rarely starts on a Monday or the 1st, so the first and last period are cut to it and can
  be **partial**. Each period records how many of its days fall inside the window and how many it has
  in all.

### Adding days up

For Search Console, grouping happens in the browser from the daily rows the page already has.

- **Clicks and impressions** are summed.
- **CTR** is the summed clicks divided by the summed impressions, never the mean of the daily rates.
  A day with 2 impressions and 1 click would otherwise count as much as a day with 3,000 impressions.
- **Position** is the mean of the daily positions **weighted by each day's impressions**. Search
  Console's daily position is itself an impression-weighted average, so this gives the same figure
  Search Console reports for the whole period. Days without impressions add nothing.
- **A keyword's chart** groups the target page's own clicks, impressions and position the same way.
  A point is flagged when another page ranked higher on any of its days, with the count ("on 2 of 5
  days with data"). A week or month with no Search Console data for the keyword has no point, as a
  day without data has none on the daily chart.

### Google Analytics traffic

The dashboard's Organic traffic card shows organic **sessions and users**, each against the previous
period of the same length, over **28 days, 3, 6 or 12 months, or a custom pair of dates**. Every
range ends with the last complete day in the property's time zone. Engagement rate and key events
are no longer on the card, which is about how much traffic search brings.

- **Sessions** add up across days, so a week's or month's sessions are the sum of its days.
- **Users don't.** Someone who comes back on three days of a week is one user that week, not three,
  so summing daily users would overstate every week and month. A week's or month's users come from
  Google Analytics grouped by ISO week (`isoYearIsoWeek`, Monday to Sunday) or by month
  (`yearMonth`), over the same range, which cuts the first and last period to the range exactly as
  the chart's periods are cut. The totals are the range's own distinct users.
- The daily view shows each day's users. Grouped views cost one more Google Analytics request, for
  the users; changing the grouping fetches again.

The card spans the dashboard's full width to fit the range, the dates and the grouping.

### Partial periods

Search Console data trails by about three days and Google Analytics by one, so the last week is
usually partial, and a week of three days holds fewer clicks or sessions than one of seven.
Unmarked, that reads as a drop. So a partial period:

- has a broken ring on its point, and on Search Console Insights and the Organic traffic card the
  line out to it is faint;
- is named above those two charts ("Last week has 3 of 7 days", "First and last months are
  partial");
- says how many days it holds in the tooltip of every chart ("Part week: 3 of 7 days").

Rates and positions in a partial period are as good as any other. Its counts, users included, are
real totals for fewer days, and are not scaled up.

### Comparing with the previous period

Search Console Insights draws the previous period as a dashed line. Grouped, the previous period is
not split into its own calendar weeks or months. Each of its points instead covers the same days,
counted from the start, as the point it is set against: the first point of each covers the first
four days, the second the next seven, and so on. The previous window usually starts on a different
weekday and day of the month, so its own calendar periods would have different partial ends, and
points would pair a three-day week with a seven-day one. The tooltip gives each point's own dates.

### Checkpoints

On a grouped keyword chart, a checkpoint is drawn on the week or month it falls in, not between
points, and the tooltip gives its own date alongside its label.

### Longer ranges

Search Console Insights and Target Pages gain a **6 months** range, where the weekly default
applies. Search Console keeps 16 months of data, so the previous six months are always there in
full.

12 and 16 months are not added here. Their previous period is mostly outside Search Console's 16
months, and the page compares everything with it: the headline changes, the previous-period line,
the Change column and What Moved. Offering them means a version of the page without a comparison,
which is a change of its own.

### Charts left daily

- **Rank history.** Each point is one rank check, on the tracker's own schedule. There are no
  impressions to weight positions by, and averaging a position with checks where the keyword was
  outside the tracked depth has no sound answer.
- **The dashboard's Search Console panel.** It shows at most three months, where the default would
  be daily anyway.
- **MCP tools.** Unchanged. The Google Analytics organic overview already takes a `trend` of daily or
  weekly; a `granularity` option for Search Console's date rows is a separate change.

## Alternatives considered

- **Asking Google for every grouped number.** Search Console's API has only a `date` dimension.
  Google Analytics can group by week and month, so the card asks it for users, which only it can
  count without double-counting; sessions are summed from the daily rows the card already holds.
  Its `yearWeek` weeks start on Sunday, so the card uses `isoYearIsoWeek`.
- **Summed daily users, labelled as such.** No extra request, but the number overstates how many
  people came, more so the longer the period, and invites being read as users.
- **A rolling seven-day average.** Smooths the line, but every point is still a day, and its value is
  not a total anyone can check against Search Console. A week's point is.
- **Scaling partial periods to a full week or month.** Makes the ends look comparable, but invents
  clicks that did not happen. **Dropping partial periods** hides the most recent days, which are the
  ones most often looked for.
- **Sunday weeks.** Google Analytics' and the US convention; Monday matches the people using this
  fork and ISO 8601.
- **Remembering the choice in the browser.** The URL already holds the page's range and filters, and
  keeps a shared link faithful.

## Consequences

- Grouped clicks and impressions equal Search Console's totals for the same days, and grouped CTR and
  position match its figures for that period (on a keyword's chart, to within the rounding of the
  daily positions).
- Grouped previous-period points cover day-aligned stretches, so their dates are not calendar weeks
  or months.
- Grouped sessions are the sum of the daily sessions Google Analytics reports; grouped users are
  its own count for the week or month.
- Nothing is stored. Search Console grouping makes no new request; Google Analytics grouping makes
  one, for users.

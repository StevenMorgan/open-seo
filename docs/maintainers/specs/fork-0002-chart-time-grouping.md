# Chart time grouping

## Status

Accepted (fork only). It is small and self-contained, and could be offered upstream as one focused
change.

## Context

The Search Console charts plot one point per day: the performance chart on Search Console Insights
(and in its query and page drawer), and a keyword's chart on Target Pages. Day by day is right for a
week or a month, but over a quarter or longer the weekday and weekend cycle and single-day spikes
hide the trend, and there is no way to change the x-axis. Reading a period, or comparing one period
with another, means exporting the numbers and adding them up elsewhere.

The Search Console page also stopped at three months, the length at which daily points start to be
too many to read.

## Decision

### One control, three groupings

Both charts get a **Daily / Weekly / Monthly** control. Each point is then one day, one week or one
calendar month.

- **Default.** Daily up to about three months, weekly beyond. Monthly is never the default; it is
  there when someone wants it.
- **Remembered in the URL.** The choice is a `group` search parameter on Search Console Insights and
  on Target Pages, as the date range already is, so a link opens the same view. Unset, the grouping
  follows the range. The query and page drawer and the keyword dialog follow their page's choice
  rather than keeping their own.

### Periods

- **Weeks run Monday to Sunday** (ISO 8601, the convention in the UK and most of Europe).
- **Months are calendar months.**
- Dates are Search Console's own, taken as given.
- A window rarely starts on a Monday or the 1st, so the first and last period are cut to it and can
  be **partial**. Each period records how many of its days fall inside the window and how many it has
  in all.

### Adding days up

Grouping happens in the browser from the daily rows the page already has.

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

### Partial periods

Search Console data trails by about three days, so the last week is usually partial, and a week of
three days holds fewer clicks than one of seven. Unmarked, that reads as a drop. So a partial
period:

- has a broken ring on its point, and on Search Console Insights the line out to it is faint;
- is named in the heading of the Search Console Insights chart ("Last week has 3 of 7 days",
  "First and last months are partial");
- says how many days it holds in the tooltip of both charts ("Part week: 3 of 7 days").

Rates and positions in a partial period are as good as any other. Its counts are real totals for
fewer days, and are not scaled up.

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
- **Dashboard trend lines** (Search Console and Google Analytics). They show at most three months,
  where the default would be daily anyway.
- **MCP tools.** Unchanged. The Google Analytics organic overview already takes a `trend` of daily or
  weekly; a `granularity` option for Search Console's date rows is a separate change.

## Alternatives considered

- **Asking Google for weeks or months.** Search Console's API has only a `date` dimension. Google
  Analytics has weeks, but they start on Sunday. Grouping the daily rows the page already holds needs
  no extra request, switching is instant, and both sources would group the same way.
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
- Nothing is stored and no request changes; the grouping is a view of the daily data.

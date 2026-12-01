# Portal note: show the country's own record in the What-if view

From the pipeline session, 1 December 2026. For the portal session. Decision by Prof. Kuskova of 1 December 2026. This note adds to `portal_note_whatif_multi.md` (third version, 26 November); nothing in that note is withdrawn.

Use the newest `whatif_multi_*.zip` from the rerun of `Pipeline_V3_S8_MultiWhatIfExport` that follows this note. It replaces `whatif_multi_20261127_025720.zip`.

## Why

The same-year panel is one estimate for the whole panel, so it does not change when the country changes, while the next-year panel does. On the live site that reads as a bug. Prof. Kuskova's decision: show the chosen country's own record beside it, in both What-if modes, accepting that a record of a few years is not a precise figure. A better country-level estimate may follow later.

## What is new in the file

| Field | Content |
|---|---|
| `events.target_change[t]` | For `targets[t]`: its one-year change in every country-year, as a list aligned with `events.row_country` and `events.row_year`. Integers; divide by `scale` to get standard deviations of the index |
| `examples[].expect.country_record` | For examples run for a country: `{n_years, years, index_move}`. `null` for "All countries" |

Everything else is unchanged. There are now three runs of most examples: "All countries", the United States, and the country in which that combination occurred most often, so that a non-empty record is tested.

## The calculation

For a chosen country `c` (not "All countries"):

1. Take the rows in the intersection already computed for the plausibility label (the country-years in which every chosen variable made its move).
2. Keep the rows with `events.row_country[r] == c`. Sort them by `events.row_year`.
3. `n_years` is their number; `years` is their `row_year` values.
4. If `n_years` is at least 1: `index_move` = the mean of `events.target_change[t][r]` over those rows, divided by `scale`, where `t` is the position of the selected index in `targets`.

## Multi-variable mode (one, two or three variables)

Add the record to the **same-year panel**. It applies whatever the number of chosen variables.

- **When `n_years` is 1 or more:** draw one extra bar under "together", labeled "In {country}: average of {n_years} year(s)", with the value `index_move`. Give it a visibly different treatment from the pooled bars (an outline or hatching in the same blue or red), because it is a record and not an estimate. Under the chart: "In {country}, {this change / all of these changes} occurred in {years, comma separated}. The index moved by {index_move} SD on average in {that year / those years}." Where the list is longer than eight years, show the first and last and the count.
- **When `n_years` is fewer than 5:** add "This is a record of {n_years} year(s), too few to be a dependable figure."
- **When `n_years` is 0:** no extra bar. Under the chart: "{This change has / These changes have} not occurred {together} in {country}. The bars show the pattern across all countries."
- **When "All countries" is selected:** nothing is added.

Keep the axis scaled to the largest bar including the new one.

Add one sentence to the same-year caption: "The other bars do not change with the country: they describe all countries and years together."

## Single-variable mode

This mode has no same-year panel, and its responses already change with the country. Add the country's record of the chosen variable as a line under the chart, so that both modes say what happened in that country.

- Load `whatif_multi.json` for the panel when a country is selected (it is already cached if the multi-variable mode was opened).
- For the chosen variable and direction, take `events.rise[i]` or `events.fall[i]`, keep the rows of the selected country, and read their years.
- The size of the move in those lists is the variable's own size, `shift.rise[i]` or `shift.fall[i]`, which is 0.5 SD for most variables and smaller for slow ones. State it.
- Text, with years: "In {country}, {variable} {rose / fell} by {size} SD or more within a year in {years}."
- Text, with none: "In {country}, {variable} has not {risen / fallen} by {size} SD or more within a single year."
- Where `shift` is `null` for that variable and direction: "No country has a record of at least twenty one-year moves of this kind for {variable}." (The single-variable view still shows its responses; only the record line changes.)
- Nothing is added for "All countries".

## Tests

- For every example whose `country` is not "all", compare the portal's `n_years`, `years` and `index_move` (four decimals) with `expect.country_record`.
- For every example whose `country` is "all", the record must be absent.
- The multi-variable examples run for the most frequent country have `n_years` of at least 1; assert that the extra bar is drawn for them and not for a country with `n_years` of 0.

## Methods text

Add after the sentence that ends "This part describes association.":

"That estimate is the same for every country. For a chosen country the view also reports its own record: the years in which the chosen changes occurred there and how the index moved in those years. A record of a few years shows what happened; it is not an estimate of what would happen."

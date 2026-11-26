# Portal note: the What-if view takes up to three variables

From the pipeline session, 26 November 2026 (revised; replaces the note of 25 November). For the portal session. Decisions by Prof. Kuskova of 24, 25 and 26 November 2026.

Use the zip `whatif_multi_20261126_185850.zip`. The earlier zip of the same day is superseded.

## What changes

The What-if view today changes one variable and shows next year's response of every variable it has an edge into. The new view changes up to three variables at once and shows what happens to one of the 16 V-Dem indices, chosen from a drop-down. It shows two layers side by side:

- **Same year:** how the index usually moves in the same year as changes like these. This is the new content: each variable alone, all together, and the part they share.
- **Next year:** the direct response along each chosen variable's own link into the index, and their sum. This is the same quantity the live view shows, for the chosen index.

The single-variable view's file (`data/whatif/{panel}/whatif.json`) is not changed by this note. Whether the old view stays as a separate mode or is replaced is Prof. Kuskova's decision; nothing here depends on it.

## Decision of 26 November: the next-year panel shows direct responses only

The file also contains two further next-year quantities: the response carried through other variables that move with the chosen ones, and the index's own-history response. **Do not display them.** The export run showed that the carried response is largely a rescaled copy of the index's same-year move, so showing it would count part of that move twice. They stay in the file for possible later use.

## The data

`whatif_multi/{century,modern}/whatif_multi.json`: one file per panel (4.5 MB and 5.0 MB), built by `Pipeline_V3_S8_MultiWhatIfExport`. Load it only when the view is opened. Everything is keyed by node ID; display names come from the portal's own labels as before.

| Field | Content | Used by the view |
|---|---|---|
| `shift_sd` | 0.5: the size of each chosen change, in standard deviations of the variable | yes |
| `state_year` | The last observed year the responses start from | yes |
| `nodes`, `role` | Node IDs in the order used by every list below, and each node's role | yes |
| `targets` | The indices that can be chosen as the target (16 on century, 15 on modern) | yes |
| `selectable.rise`, `selectable.fall` | Per node: whether it is offered as a rise, as a fall. `n_rises`, `n_falls`: the observed counts behind that | yes |
| `not_together` | Pairs of variables that cannot be chosen together (one pair on modern, none on century) | yes |
| `comove.corr`, `comove.sd` | Correlation of one-year changes between nodes (null where a node does not vary; treat as 0), and the SD of each node's one-year change | yes |
| `events.rise[i]`, `events.fall[i]` | For node i: the row numbers of the country-years in which it rose, or fell, by 0.5 SD or more. `events.row_country`, `events.row_year` say which country and year each row is | yes |
| `label_cuts` | [20, 5] | yes |
| `ridge` | 0.02 (used in step 3 below) | yes |
| `grid`, `scale` | The shift sizes the next-year responses are stored at, and the factor they are multiplied by (integers; divide by `scale`) | yes |
| `edges` | Retained edges into the targets: `source`, `target`, `consensus` | yes |
| `countries[id].r`, `all.r` | Flat list: `r[k * grid.length + g]` is the next-year response along `edges[k]` when its source is shifted by `grid[g]`. `null` means the shift would take the source outside its observed range for that country. `all` is the mean over countries | yes, at the grid values +0.5 and -0.5 only |
| `countries[id].o`, `all.o` | The targets' own-history responses on the same grid | no |
| `examples` | Worked selections with the expected numbers (see Tests) | tests |
| `same_year_check`, `grid_check`, `carry_over_check` | Figures from the run, for the record | no |

## Controls

1. Country (with "All countries", as now).
2. Index: a drop-down of `targets`.
3. Up to three variables, each with its own direction. Start with one row and an "add a variable" control.
   - Offer a variable in a direction only if `selectable.rise` or `selectable.fall` is true for it.
   - Do not offer the chosen index itself.
   - Do not offer a variable that appears in `not_together` with one already chosen.
4. The "show majority edges" toggle, as now (default: consensus edges only).

## The calculation

Write `S` for the chosen variables, `d[i]` for each one's change (+0.5 or -0.5), `y` for the index. `C` is `comove.corr`, `sd` is `comove.sd`.

**Step 1. Plausibility label.** Intersect the lists `events.rise[i]` or `events.fall[i]` of the chosen variables, by direction. The size of the intersection is the number of country-years in which all of them made these moves together. Label: 20 or more, "observed often"; 5 to 19, "observed a few times"; fewer than 5, "rarely or never observed". Show the count. The last label is a warning, not a block.

**Step 2. Same year, each variable alone.** `alone[i] = sd[y] * C[y][i] * d[i] / sd[i]`.

**Step 3. Same year, all together.**
- `R` = the correlations among the chosen variables, `C[S][S]`, shrunk slightly: `R = (1 - ridge) * C[S][S] + ridge * I`.
- Solve `R w = d / sd[S]` (a 1, 2 or 3 equation linear system).
- `together = sd[y] * (C[y][S] . w)`; `shared = sum(alone) - together`.

With one variable, `together` equals `alone` and `shared` is zero.

**Step 4. Next year, direct.** For each chosen variable, look for its edge into `y` in `edges` (consensus edges only, unless the majority toggle is on).
- If the edge exists: the stored response at the `grid` value +0.5 or -0.5, divided by `scale`.
- If there is no edge: the response is zero and the bar is drawn as "no direct link".
- If the stored value is `null`: that variable cannot be moved that way for this country. Say "outside the observed range" for that bar and show no sum.

**Step 5. Next year, sum.** The sum of the direct responses.

All results are in standard deviations of the index. Use the existing rule that a response smaller than 0.002 SD in size is "no measurable response".

## Display

- Two panels with **separate axes**. The same-year numbers are several times larger than the next-year numbers; on one axis the next-year panel would be invisible.
- **Same year** panel: one bar per chosen variable ("alone"), one bar "together", and the shared part stated in the caption. Label the panel as association.
- **Next year** panel: one bar per chosen variable, and one bar for their sum when more than one variable is chosen.
- Keep the horizontal bar layout, blue up and red down, axis scaled to the largest bar with a floor, as in the current view.
- The plausibility label sits above both panels.

## Captions

- Above the view: "Choose an index and up to three variables. Each variable is moved half a standard deviation up or down. The left panel shows how the index usually moves in the same year when such changes happen. The right panel shows what each variable's own link to the index implies for the following year."
- Same-year panel: "How the index has moved in the same year as changes like these, across all countries and years. This describes what tends to happen together. It does not say that one causes the other. Most years nothing moves, so this reflects the years in which something did."
- Shared part: "Together the variables account for less than the sum of each alone, because they tend to move at the same time. The overlap is counted once."
- Next-year panel: "The change in next year's predicted value of the index along each chosen variable's own link to it, read from the fitted relationships shown in the matrix. The model adds the contributions of the variables, so the sum is the response to all of them. It does not include effects that arise only when two variables change together, and it does not show how much of this year's move the index itself keeps."
- Plausibility labels: "Observed often: all of these changes happened in the same year in N country-years." / "Observed a few times: N country-years." / "Rarely or never observed (N country-years): read this as an extrapolation."

## Tests

`examples` in each file holds ten worked selections, for "All countries" and for one country, computed from the file alone by the reference calculation in the notebook. Add a test that runs each example through the portal's own code and compares to four decimals:

| Compare | With |
|---|---|
| the joint-year count and the label | `expect.joint_years`, `expect.label` |
| each "alone" value, "together", "shared" | `expect.same_year.alone`, `.together`, `.shared` |
| each direct response | `expect.next_year.direct` (a `null` entry means "outside the observed range") |

Ignore `expect.next_year.carried`, `.total`, `.own_history`, `.further_change` and `.top_carriers`: they belong to the quantities that are not displayed. Note that `.total` is direct plus carried, not the sum the view shows.

A one-variable example must give `shared` equal to 0, and its direct response must equal the live view's value for the same country, source, index and direction.

## Methods text

Replace the What-if paragraph with the following when the view ships.

**What-if responses.** The What-if view asks what a change in up to three variables implies for one of the sixteen V-Dem indices. Each chosen variable is moved by half a standard deviation, up or down. The view answers in two parts. The first describes the same year: from the correlation of one-year changes within countries, we compute the move of the index that has accompanied changes like these, for each variable alone and for all together. Because the variables tend to move at the same time, the joint figure is smaller than the sum of the separate ones, and the overlap is counted once. This part describes association. The second part describes the following year and is read from the fitted NAVAR model: the change in the index's predicted value along each chosen variable's own edge, evaluated at the country's own position, and the sum of these. NAVAR adds the contributions of its sources, so effects that would arise only when two variables change together are not represented. A variable is offered only if a move of that size has been observed at least twenty times, and every combination carries a label saying in how many country-years all of its changes occurred together.

## Not in this build

- No interaction effects (the model is additive).
- Nothing beyond one year ahead.
- No response carried through other variables and no own-history response (in the file, not displayed).
- No more than three variables. The file supports up to five without change; the limit is a display decision.

# Portal request: data the reviewers' comments need from the pipeline

From the portal session, 26 November 2026. For the pipeline session. Everything the portal could fix on its own shipped in build v37; the items below need an export change or a data correction. None of them blocks the multi-variable What-if build (v38), which uses `whatif_multi_20261126_185850.zip` as delivered.

## 1. Country ties: missing neighbours and trade (data correction)

`ties/{century,modern}/ties.json` has empty lists for countries that plainly have them:

| Country | Neighbours | Trade | Panels |
|---|---|---|---|
| Austria | empty | empty | both |
| Czechia | empty | empty | both |
| South Korea | empty | empty | both |
| Serbia | present | empty | both |
| Dominican Republic | empty on century, one on modern (it shares a land border with Haiti) | present | both |

The island states with no neighbours within 100 km are correct and stay as they are. The five above look like a country-code join that missed (renamed or split states are the usual cause: Czechia, Korea, Serbia, Austria). The portal renders what the file holds and now says so in the assistant's behaviour tests; a corrected `ties.json` drops in with no portal change.

## 2. What-if: spread across countries for the "lower" direction (export addition)

`whatif/{panel}/whatif.json` edges carry `rise_mean`, `rise_p10`, `rise_p90` and `fall_mean`, but no `fall_p10` or `fall_p90`. With "All countries" and "Lower" the chart therefore has no whiskers, which a reviewer read as missing confidence intervals. The portal already reads `fall_p10` and `fall_p90` when present; adding the two fields per edge completes it.

## 3. Forecasts: the observed series from the start of the panel, in panel units (new file)

Per-country forecast files carry `observed` from 2000 only, in panel units (V-Dem indices on their 0 to 1 scale, factors in factor units). The reviewers want to see the record from the beginning of the panel (1900 or 1970). The old `struct/{panel}/history.json` goes back that far but is standardized by `normalization.npz`, on a different scale from `observed`, so it cannot be joined to the forecast line (checked: Russia `v2x_frassoc_thick` 2000 is 0.52 in `observed` and -0.07 in `history.json`).

Request: one file per panel, `fcst/{panel}/observed_full.json`, keyed by country id, with `{node: [[year, value], ...]}` in exactly the units of `observed` in the per-country files, from the first year of the panel to the last observed year. One file per panel means no per-country re-upload. The portal would then draw the full record with a start-year control.

## 4. Forecasts: each variable's observed range for the axes (export addition)

Michael Coppedge asked for each chart's y-axis to span the variable's own minimum and maximum. `accuracy.json` has `observed_range` (the width) per node but not the endpoints. Request: `observed_min` and `observed_max` per node in `accuracy.json` (or in `manifest.json`), over all countries and years of the panel. Until then the portal uses 0 to 1 for the V-Dem indices and an axis that always includes 0 for everything else.

## 5. Variables table: descriptions and descriptive statistics (new file)

Dmitry Zaytsev asked for a table of all variables with their description and descriptive statistics, and asked how to read the direction of a factor (is a higher corruption factor more or less corruption?). Request: `struct/{panel}/descriptives.json` with, per node, the codebook description (V-Dem Codebook v15 for V-Dem variables; source descriptions for the World Bank, WPP and KOF variables), the indicators and their loadings for each factor, the factor's orientation stated in words ("higher means more ..."), and mean, SD, min and max in both original and standardized units. The portal would render a Variables tab from it and feed the descriptions to hover tooltips and the assistant.

## 6. Edges: forecast necessity per edge (export addition, if wanted)

A reviewer asked how the Edges table distinguishes discovery necessity from forecast necessity. `struct/{panel}/edges.json` carries no forecast-necessity result per edge, so the table cannot show it. If the Diebold-Mariano test results exist per edge, a field such as `forecast_necessary` (true, false or null) with the FDR level would let the table add a column and a filter.

## 7. The theory order sheet: one row out of sequence (for Prof. Kuskova)

In `Theoretical_model_for_factors.xlsx`, sheet Final, the State of emergency composite (`C_v2casoe`) has order 58, which places it between the proximate group (50 to 57) and the intermediate group (59 to 70), while its Groups 2 label is "Democracy-adjacent". The portal follows column K exactly, so the matrix shows a one-row democracy-adjacent band at that position. Either order 49.5 (end of the adjacent group) or the label "Proximate" would remove it; the portal's generator picks up either change from the sheet.

## 8. Structural variables (question, not a request)

Dmitry asked why the corruption factor, equal distribution of resources and the inclusive development factor are structural (source-only). That is the ICC partition at the 0.90 threshold, a pipeline decision; the portal only labels them. If the partition is revisited, the portal needs no change.

## Not requested

Michael's full what-if (past years, sliders in original units, fan charts to an end year) would need the forecasting model, which the What-if view no longer uses by decision of 7 October. The ordinal-threshold gridlines need the `_ord` variants of each expert-coded variable in the pipeline. Both are recorded here as ideas, not as requests for this round.

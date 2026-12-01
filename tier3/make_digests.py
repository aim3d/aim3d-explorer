"""AIM-3D Tier-3: per-panel results digests for the portal assistant, v3 layout.

Reads data/struct/{panel}/, data/fcst/{panel}/{manifest,accuracy}.json and
data/dyn/{panel}/irf_aggregate.json, and writes data/digest/{panel}.json.
Everything in a digest is read or subsampled from the export files; no new
statistics are computed. Run after any export or label change.
"""
import json, os, re

BASE = os.environ.get("DIGEST_BASE", "data")
PANELS = {
    "century": {"name": "Century view", "span": "1900-2023"},
    "modern":  {"name": "Modern view",  "span": "1970-2021"},
}

FRAMING_RULES = [
    "No result on this portal includes an aggregate democracy index. Every result is for a component of democracy or a related condition. If asked about 'democracy' as a single score, say the index is not modeled and point to its components.",
    "An edge is causal in Granger's sense: the source's recent past improves the prediction of the receiver's next value given everything else. It is not a claim about what an intervention would do.",
    "Edge direction comes from the effect curve, by majority across three fits. Edges whose curve reverses direction across the source's range are sign-changing (form code SC, direction 0): describe them as changing direction, never as positive or negative. Every edge also has a shape code (L linear, ST saturating, T threshold, N nonlinear, SC sign-changing, M mixed); quote the shape with its agreement across the three fits, and never guess a shape for an edge not in the digest.",
    "The matrix rows and columns follow a theoretical order set by the research team (display_order: democracy indices, then democracy-adjacent, proximate, intermediate, distant); it is a reading aid, not a model result. The data-driven modularity ordering is no longer displayed; if asked about modularity, quote only the chance_comparison pair (observed vs rewired_mean) and say the network is about as modular as a random one.",
    "Effect curves are evaluated in terciles of the clean elections index, and because NAVAR is additive the three curves of an edge share one shape and differ by a constant: do not describe them as different effects in different regimes.",
    "Forecasts come from one spatio-temporal graph neural network. Horizons are 1, 3, 5 and 10 years; the ten-year horizon is published without validation and must be labelled so.",
    "The 90% band is nominal: in the evaluation period it held the outcome 80 to 87% of the time at 1, 3 and 5 years. Never call it calibrated.",
    "Accuracy is read beside a no-change forecast. MAE is the headline measure; never lead with MAPE. These variables change slowly, so any forecast scores well; the forecast's margin over no change is small and narrows with horizon, and for some variables the point forecast is behind no change.",
    "Structural (source-only) variables are not forecast and are not moved in the what-if view. Say 'not forecast: structural', never that they were forecast as flat.",
    "A what-if response is the change in next year's predicted value of a target if the source stood 0.5 SD higher or lower, read from the fitted NAVAR contribution behind that edge at the country's own position (direct effect, one year ahead). It exists only where the matrix has an edge and has the edge's direction where the effect runs one way. A null response means the shift would take the source outside its observed range; say 'outside the observed range', not zero. Responses below 0.002 SD are no measurable response.",
    "The What-if view has a second mode: choose one V-Dem index and up to three variables, each moved up or down by its own size: the largest of 0.5, 0.25 or 0.1 SD that it has moved within a year at least twenty times (slow variables such as GDP per capita move by less; the size can differ between the two directions of one variable and is shown beside it). Its right panel is the direct next-year response along each chosen variable's own edge into the index, and their sum (NAVAR is additive; effects that arise only when two variables change together are not represented; a variable with no edge into the index reads 'no direct link': no dependable year-to-year effect within countries, which does not rule out differences between countries or effects that build up over many years; the view lists the indices it does link to). Its left panel is a different quantity, same-year association: how the index has moved in the same year as changes like these, from the correlation of one-year changes within countries; for several variables the overlap is counted once (the 'shared part'). Describe the left panel as association and never as an effect or a forecast. The pooled same-year estimate is the same for every country (one correlation matrix per panel); for a chosen country the view adds the country's own record (the years in which the chosen changes occurred there and the index's mean move then), which is a record of what happened, often a few years, never an estimate of what would happen. The single-variable mode lists the years in which the chosen variable moved by its own size or more in the chosen country. Every combination carries a plausibility label from the number of country-years in which all the chosen changes happened together: 20 or more 'observed often', 5 to 19 'observed a few times', fewer than 5 'rarely or never observed' (an extrapolation warning, not a block). The file also holds a response carried through other variables and the index's own-history response; they are NOT displayed, because the carried response largely repeats the same-year move; do not quote them. The digest holds no per-combination figures: direct users to the view for numbers.",
    "Per-country forecasts and per-country what-if responses are not in this digest; direct users to the Forecasts and What-if views for any country-specific figure.",
    "Factor numbering is panel-specific. Factors are theoretical constructs; use their display names and, if asked what one measures, its member indicators.",
    "Country ties (borders, trade, learned) tell the forecasting model which other countries to look at; they are not part of the causal structure between variables. The learned ties are a common set of reference countries, not pairwise ties. Why those countries has not been tested: present the closed-autocracy reading as a possibility, not a finding. In tests the ties improved forecasts only slightly.",
]

def rnd(x, d=4):
    if isinstance(x, list): return [rnd(v, d) for v in x]
    if isinstance(x, float): return round(x, d)
    return x

def build(panel):
    sd = os.path.join(BASE, "struct", panel)
    L = lambda p: json.load(open(p))
    man = L(f"{sd}/manifest.json"); nodes = L(f"{sd}/nodes.json")
    ef = L(f"{sd}/edges.json"); edges = ef["edges"] if isinstance(ef, dict) else ef
    order = L(f"{sd}/matrix_order.json")
    display = L(f"{sd}/display_order.json")
    labels_p = os.path.join(BASE, "labels", f"{panel}.json")
    labels = L(labels_p) if os.path.exists(labels_p) else {}
    fman = L(os.path.join(BASE, "fcst", panel, "manifest.json"))
    acc = L(os.path.join(BASE, "fcst", panel, "accuracy.json"))
    ties_p = os.path.join(BASE, "ties", panel, "ties.json")
    TI = L(ties_p) if os.path.exists(ties_p) else None
    wi_p = os.path.join(BASE, "whatif", panel, "whatif.json")
    WI = L(wi_p) if os.path.exists(wi_p) else None
    wm_p = os.path.join(BASE, "whatif_multi", panel, "whatif_multi.json")
    WM = L(wm_p) if os.path.exists(wm_p) else None

    node_out = {}
    for n in nodes:
        node_out[n["id"]] = {
            "label": labels.get(n["id"], n["label"]),
            "kind": n["kind"], "role": n["role"],
            **({"members": n["members"]} if n.get("members") else {}),
            **({"forecast": False} if n.get("forecast") is False else {}),
        }

    # Consensus edges only (the canonical graph), compact positional rows.
    edge_out = [[e["source"], e["target"],
                 0 if e.get("form") == "sign-changing" else (1 if e["sign"] > 0 else -1),
                 rnd(e["score_median"], 5), rnd(e["sign_strength"], 2),
                 e.get("form_code", ""), e.get("form_agreement", ""), e["retention"]]
                for e in edges if e["consensus"]]

    blocks = [{"name": b.get("name", f"Block {b['id']}"), "nodes": b["nodes"]} for b in order.get("blocks", [])]

    acc_overall = [{k: rnd(v) for k, v in r.items()} for r in acc["overall"]]
    acc_nodes = {}
    for nid, rec in acc["nodes"].items():
        acc_nodes[nid] = {h: {"n": v.get("n"), "mae": rnd(v.get("mae")), "mae_persistence": rnd(v.get("mae_persistence")),
                              "error_pct_of_range": rnd(v.get("error_pct_of_range")),
                              "error_pct_of_range_persistence": rnd(v.get("error_pct_of_range_persistence"))}
                         for h, v in rec["by_h"].items()}

    whatif = None
    if WI:
        whatif = {
            "definition": WI.get("definition"), "shift_sd": WI.get("shift_sd"), "horizon_years": WI.get("horizon_years"),
            "state_year": WI.get("state_year"), "n_countries": len(WI.get("countries", {})),
            "agreement_with_matrix": WI.get("agreement_with_matrix"),
            "edge_schema": "[source, target, form_code, rise_mean, fall_mean]; all-countries means in SD of the target; consensus edges only; null = outside observed range for every country",
            "edges": [[e["source"], e["target"], e.get("form_code"), rnd(e.get("rise_mean")), rnd(e.get("fall_mean"))]
                      for e in WI["edges"] if e.get("consensus")],
            "note": "Responses are one-year direct effects read from the fitted NAVAR contribution; typically about 0.01 SD; below 0.002 SD treated as no measurable response. Per-country responses are in the What-if view.",
        }

    whatif_multi = None
    if WM:
        nd = len(WM["nodes"])
        whatif_multi = {
            "shift_sd": WM.get("shift_sd"), "state_year": WM.get("state_year"), "horizon_years": WM.get("horizon_years"),
            "targets": WM.get("targets"), "n_targets": len(WM.get("targets", [])),
            "n_edges_into_targets": len(WM.get("edges", [])), "n_consensus_edges_into_targets": sum(1 for e in WM.get("edges", []) if e.get("consensus")),
            "n_countries": len(WM.get("countries", {})),
            "selectable": {"rise": sum(1 for v in WM["selectable"]["rise"] if v), "fall": sum(1 for v in WM["selectable"]["fall"] if v), "of": nd},
            "shift_ladder": WM.get("shift_ladder"),
            "move_sizes": {"rise": {str(k): sum(1 for v in WM["shift"]["rise"] if v == k) for k in (WM.get("shift_ladder") or [0.5, 0.25, 0.1])},
                           "fall": {str(k): sum(1 for v in WM["shift"]["fall"] if v == k) for k in (WM.get("shift_ladder") or [0.5, 0.25, 0.1])}},
            "different_size_by_direction": [n for n, r, f in zip(WM["nodes"], WM["shift"]["rise"], WM["shift"]["fall"]) if r is not None and f is not None and r != f],
            "support_min": WM.get("support_min"), "label_cuts": WM.get("label_cuts"), "ridge": WM.get("ridge"),
            "not_together": WM.get("not_together"),
            "displayed": "same-year association (alone, together, shared part), plausibility label, next-year direct responses and their sum",
            "not_displayed": "carried response, own-history response, further change (in the file, withheld by decision of 26 November 2026)",
            "max_variables": 3,
        }

    return {
        "panel": panel, "panel_name": PANELS[panel]["name"], "panel_span": PANELS[panel]["span"],
        "generated_from": man.get("generated") or man.get("built"),
        "provenance": {k: v for k, v in (man.get("provenance") or {}).items() if isinstance(v, str)},
        "counts": {"n_nodes": man["n_nodes"], "n_edges_majority": man["n_edges_majority"],
                   "n_edges_consensus": man["n_edges_consensus"], "n_edges_positive": man.get("n_edges_positive"),
                   "n_edges_negative": man.get("n_edges_negative"), "n_edges_weak_sign": man.get("n_edges_weak_sign"),
                   "n_edges_by_form": man.get("n_edges_by_form"),
                   "n_countries": man["panel_meta"]["n_countries"], "years": man["panel_meta"]["years"]},
        "framing_rules": FRAMING_RULES,
        "edges_schema": "[source, target, direction(+1 rise / -1 fall / 0 sign-changing), score_median, sign_strength, form_code, form_agreement, retention]; consensus edges only",
        "form_legend": ef.get("form_legend"),
        "form_rule": ef.get("form_rule"),
        "nodes": node_out,
        "edges": edge_out,
        "display_order": {"rule": display.get("rule"), "source": display.get("source"),
                          "groups": [{"name": g["name"], "nodes": g["nodes"]} for g in display.get("groups", [])]},
        "matrix_order": {"note": "data-driven ordering, no longer displayed", "caption": order.get("caption"), "meaning": order.get("meaning"),
                         "chance_comparison": order.get("chance_comparison"), "blocks": blocks},
        "forecasts": {
            "model": fman.get("model"), "horizons": fman.get("horizons"), "validated_horizons": fman.get("validated_horizons"),
            "last_observed_year": fman.get("last_observed_year"), "n_countries": fman.get("n_countries"),
            "evaluation_origins": fman.get("evaluation_origins"), "definitions": fman.get("definitions"),
            "not_forecast": fman.get("not_forecast"),
            "band_coverage_note": "nominal 90% band; realized coverage 80-87% at 1, 3 and 5 years in the evaluation period",
        },
        "accuracy": {"headline_measure": acc.get("headline_measure"), "definitions": acc.get("definitions"),
                     "overall": acc_overall, "nodes": acc_nodes,
                     "min_forecasts_per_country_figure": acc.get("min_forecasts_per_country_figure")},
        "whatif": whatif,
        "whatif_multi": whatif_multi,
        "ties": ({
            "year": TI.get("year"), "trade_source_ends": TI.get("trade_source_ends"),
            "definitions": TI.get("definitions"), "channel_shares": TI.get("channel_shares"),
            "reference_countries": TI.get("reference_countries"),
            "reference_countries_other": [r["name"] for r in TI.get("reference_countries_other", [])],
            "note": "Per-country neighbours and trading partners are in the Country ties view. The learned ties are a common set of reference countries, not pairwise links; why those countries has not been tested, and in tests the ties improved forecasts only slightly.",
        } if TI else None),
        "not_in_digest": "Per-country forecasts, per-country what-if responses, effect-curve values, and majority-only edges are not included; they are in the Forecasts, What-if, Effect curves and Edges views.",
    }

if __name__ == "__main__":
    os.makedirs(os.path.join(BASE, "digest"), exist_ok=True)
    for panel in PANELS:
        d = build(panel)
        out = os.path.join(BASE, "digest", f"{panel}.json")
        with open(out, "w") as f:
            json.dump(d, f, separators=(",", ":"), ensure_ascii=False)
        print(f"{panel}: {os.path.getsize(out)/1024:.1f} KB ({len(d['edges'])} consensus edges, {len(d['nodes'])} nodes)")

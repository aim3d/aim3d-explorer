#!/usr/bin/env python3
"""Build data/struct/{panel}/display_order.json from the theoretical model sheet.

Source: tier3/Theoretical_model_for_factors.xlsx, sheet "Final", column K ("Order"),
decided by Prof. Kuskova, 26 November 2026. The matrix rows and columns follow
this order; the group lines follow column J ("Groups 2").

Rules (decisions of 26 November 2026):
  * v2ddyrall has no order number in the sheet; it is placed at the end of the
    democracy-adjacent group, after v2exagehos.
  * Columns omit structural (source-only) nodes, as before.
  * A node in the panel but absent from the sheet is an error: the script stops.

Run from the package root:  python3 tier3/make_display_order.py
"""
import json, sys, os
import openpyxl

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
XLSX = os.path.join(ROOT, "tier3", "Theoretical_model_for_factors.xlsx")
AFTER = {"v2ddyrall": "v2exagehos"}   # node without an order number -> placed after this node

def node_id(var, v3):
    if v3 == "Singleton":
        return var
    if v3 and v3.startswith("F") and v3[1:].isdigit():
        return "F%02d" % int(v3[1:])
    if v3 == "State of emergency (composite)":
        return "C_v2casoe"
    if v3 == "CSO structure (composite)":
        return "C_v2csstruc"
    raise SystemExit(f"unrecognised Factor Model v.3 value: {v3!r} for {var}")

def read_sheet():
    ws = openpyxl.load_workbook(XLSX, data_only=True)["Final"]
    hdr = [c.value for c in ws[1]]
    assert hdr[10] == "Order" and hdr[9] == "Groups 2" and hdr[7] == "Factor Model v.3", hdr
    rows = [r for r in ws.iter_rows(min_row=2, values_only=True) if r[2] and r[10] is not None]
    rows.sort(key=lambda r: r[10])
    out = []
    for r in rows:
        out.append({"id": node_id(r[2], r[7]), "order": int(r[10]), "group": r[9], "theme": r[8]})
    ids = [x["id"] for x in out]
    assert len(ids) == len(set(ids)), "duplicate node in sheet order"
    return out

def main():
    sheet = read_sheet()
    for panel in ("century", "modern"):
        base = os.path.join(ROOT, "data", "struct", panel)
        nodes = json.load(open(os.path.join(base, "nodes.json")))
        by_id = {n["id"]: n for n in nodes}
        seq = [x for x in sheet if x["id"] in by_id]
        placed = {x["id"] for x in seq}
        for nid, after in AFTER.items():
            if nid in by_id and nid not in placed:
                k = next(i for i, x in enumerate(seq) if x["id"] == after)
                seq.insert(k + 1, {"id": nid, "order": None, "group": seq[k]["group"], "theme": "Democracy-adjacent (unnumbered in sheet)"})
                placed.add(nid)
        missing = [n["id"] for n in nodes if n["id"] not in placed]
        if missing:
            raise SystemExit(f"{panel}: nodes not in the sheet order: {missing}")
        row_order = [x["id"] for x in seq]
        column_order = [i for i in row_order if by_id[i].get("role") == "dynamic"]
        groups, cur = [], None
        for x in seq:
            if cur is None or x["group"] != cur["name"]:
                cur = {"name": x["group"], "nodes": []}
                groups.append(cur)
            cur["nodes"].append(x["id"])
        out = {
            "panel": panel,
            "source": "Theoretical_model_for_factors.xlsx, sheet Final, column K (Order) and column J (Groups 2); decided by Prof. Kuskova, 26 November 2026",
            "rule": "Rows and columns follow the theoretical order of the variables: the sixteen V-Dem indices first, then democracy-adjacent, proximate, intermediate and distant variables. Columns omit structural (source-only) nodes. v2ddyrall, unnumbered in the sheet, sits at the end of the democracy-adjacent group.",
            "row_order": row_order,
            "column_order": column_order,
            "groups": groups,
            "group_of": {x["id"]: x["group"] for x in seq},
            "theme_of": {x["id"]: x["theme"] for x in seq},
        }
        path = os.path.join(base, "display_order.json")
        json.dump(out, open(path, "w"), indent=1)
        print(panel, len(row_order), "rows,", len(column_order), "columns,", [(g["name"], len(g["nodes"])) for g in groups])

if __name__ == "__main__":
    main()

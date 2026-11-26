/* Headless smoke test for the AIM-3D Explorer, v3 release.
   Loads index.html in jsdom with a fetch shim over the local data files,
   exercises every view on both panels, and asserts the v3 handoff's display
   rules. Later stages extend the Forecasts and What-if sections. */
const { JSDOM } = require("jsdom");
const fs = require("fs");
const path = require("path");

const root = __dirname;
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const DIRS = { century_factors: "century", modern_factors: "modern" };

let failures = 0;
function check(name, cond, extra) {
  if (cond) console.log(`  ✓ ${name}`);
  else { failures++; console.log(`  ✗ ${name}${extra ? " — " + extra : ""}`); }
}
const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), "utf8"));

function lints() {
  console.log("\n=== lints ===");
  const app = fs.readFileSync(path.join(root, "js/app.js"), "utf8");
  const worker = fs.readFileSync(path.join(root, "tier3/worker.js"), "utf8");
  const asst = fs.readFileSync(path.join(root, "js/assistant.js"), "utf8");
  const css = fs.readFileSync(path.join(root, "css/style.css"), "utf8");
  const idx = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const chg = fs.readFileSync(path.join(root, "CHANGELOG.md"), "utf8");

  check("worker.js has no placeholder URLs", !/YOURUSER|YOURACCT/.test(worker));
  check("assistant.js endpoint is set", /const ASSISTANT_ENDPOINT = "https:\/\/[^"]+";/.test(asst));
  const bm = app.match(/const BUILD = "(v\d+)";/);
  const top = chg.match(/^## (v\d+)/m);
  check("changelog top entry matches BUILD", bm && top && bm[1] === top[1], bm && top ? `${bm[1]} vs ${top[1]}` : "missing");
  check("footer has a build stamp slot", idx.includes('id="build-stamp"'));
  check("analytics beacon present once, after the app scripts",
    (idx.match(/cloudflareinsights\.com\/beacon\.min\.js/g) || []).length === 1 && idx.indexOf("beacon.min.js") > idx.indexOf("js/assistant.js"));
  check("asset URLs are versioned with the current BUILD (cache-busting)",
    bm && idx.includes(`js/app.js?v=${bm[1]}`) && idx.includes(`css/style.css?v=${bm[1]}`) && idx.includes(`js/assistant.js?v=${bm[1]}`));
  check("no notice banner in markup", !idx.includes('id="notice"'));

  const withdrawn = ["v2x_polyarchy", "aggregation_adjacent", "lambda_paths", "rho_unconstrained",
    "renderIrfHeatmap", "validation.json", "forecasts.json", "dcnar.json", "hazard_", "hzfan",
    "irf_aggregate", "cfact", "/dyn/", "fans"];
  const found = withdrawn.filter((w) => app.includes(w));
  check("no withdrawn v2 objects referenced by app.js", found.length === 0, found.join(", "));

  const toggled = ["#asst-drawer", ".ego", ".tooltip", ".loading", ".view"];
  const bad = [];
  for (const sel of toggled) {
    const rule = new RegExp("(^|\\})\\s*" + sel.replace(/[.#]/g, "\\$&") + "\\s*\\{([^}]*)\\}", "m");
    const m = css.match(rule);
    if (m && /display\s*:/.test(m[2]) && !new RegExp(sel.replace(/[.#]/g, "\\$&") + "\\[hidden\\]").test(css)) bad.push(sel);
  }
  check("no display rules defeat the hidden attribute", bad.length === 0, bad.join(", "));
  // Standing rule: no em-dashes in anything a reader sees.
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  check("index.html carries no em-dash", !/—/.test(html));
  check("app.js string literals carry no em-dash", !/—/.test(app.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")));
  check("glossary and methods carry no em-dash", !/—/.test(fs.readFileSync(path.join(root, "data/glossary.json"), "utf8") + fs.readFileSync(path.join(root, "data/methods.json"), "utf8")));
  check("display_order.json exists for both panels and is generated from the theory sheet",
    ["century", "modern"].every((p) => { const o = JSON.parse(fs.readFileSync(path.join(root, `data/struct/${p}/display_order.json`), "utf8")); return /Theoretical_model_for_factors\.xlsx/.test(o.source) && o.row_order.length > 0; }));

  // stage 4: assistant + glossary + methods consistency
  const gl = JSON.parse(fs.readFileSync(path.join(root, "data/glossary.json"), "utf8"));
  const glIds = gl.groups.flatMap((g) => g.terms.map((t) => t.id));
  const glText = JSON.stringify(gl).toLowerCase();
  check("glossary carries no withdrawn-object entries",
    !["polyarchy", "dcnar", "lambda", "rho", "irf", "trajectory", "persistence", "validation", "regimes"].some((id) => glIds.includes(id)));
  check("glossary never mentions the withdrawn objects", !/polyarchy|impulse response|spectral radius|lambda path|dcnar|tvnar/.test(glText));
  check("glossary covers the v3 objects",
    ["sign", "forecaster", "quantile_band", "no_change", "accuracy", "large_move", "whatif", "matrix_order", "edge_selection"].every((id) => glIds.includes(id)));
  const mj = JSON.parse(fs.readFileSync(path.join(root, "data/methods.json"), "utf8"));
  check("methods.json has sections and references, no rebuild paragraph",
    mj.sections.length >= 5 && !mj.rebuild && mj.references.length > 20);
  check("methods.json marks references provisional", /provisional/i.test(mj.references_note || ""));
  for (const p of ["century", "modern"]) {
    const dg = JSON.parse(fs.readFileSync(path.join(root, `data/digest/${p}.json`), "utf8"));
    const man = JSON.parse(fs.readFileSync(path.join(root, `data/struct/${p}/manifest.json`), "utf8"));
    check(`${p} digest edge count equals manifest consensus`, dg.edges.length === man.n_edges_consensus);
    check(`${p} digest has no polyarchy and carries framing rules on bands, no-change, what-if`,
      !JSON.stringify(dg).includes("v2x_polyarchy") && dg.framing_rules.some((r) => /nominal/.test(r)) && dg.framing_rules.some((r) => /no-change/.test(r)) && dg.framing_rules.some((r) => /what-if/.test(r)));
  }
  check("worker fetches digest, glossary and methods and has no v2 wording",
    /getMethods/.test(worker) && /digest\/\$\{PANEL_DIR\[panel\]\}\.json/.test(worker) && !/polyarchy|trajector/i.test(worker));
}

(async () => {
  lints();
  const dom = new JSDOM(html, { runScripts: "outside-only", url: "http://localhost/", pretendToBeVisual: true });
  const { window } = dom;
  const requests = [];
  window.fetch = async (p) => {
    requests.push(p);
    const fp = path.join(root, decodeURIComponent(p));
    if (!fs.existsSync(fp)) return { ok: false, status: 404 };
    return { ok: true, status: 200, json: async () => JSON.parse(fs.readFileSync(fp, "utf8")) };
  };
  Object.defineProperty(window.SVGElement.prototype, "clientWidth", { get: () => 760 });
  Object.defineProperty(window.SVGElement.prototype, "clientHeight", { get: () => 340 });
  window.HTMLElement.prototype.scrollIntoView = () => {};
  const errors = [];
  window.addEventListener("error", (e) => errors.push(e.message));
  window.eval(fs.readFileSync(path.join(root, "js/app.js"), "utf8"));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  await sleep(500);
  const doc = window.document;
  const $ = (id) => doc.getElementById(id);
  const go = async (view, ms = 400) => { window.location.hash = "#" + view; window.dispatchEvent(new window.Event("hashchange")); await sleep(ms); };


  for (const panel of ["century_factors", "modern_factors"]) {
    console.log(`\n=== ${panel} ===`);
    const dir = DIRS[panel];
    const man = read(`data/struct/${dir}/manifest.json`);
    const nodes = read(`data/struct/${dir}/nodes.json`);
    const order = read(`data/struct/${dir}/matrix_order.json`);
    const disp = read(`data/struct/${dir}/display_order.json`);
    const labels = read(`data/labels/${dir}.json`);
    const ice = read(`data/struct/${dir}/ice.json`);
    const edgesC = read(`data/struct/${dir}/edges.json`).edges.filter((e) => e.consensus);
    const ids = new Set(nodes.map((n) => n.id));

    doc.querySelector(`[data-panel="${panel}"]`).click();
    await sleep(600);

    check("aggregate democracy index is not a node", !ids.has("v2x_polyarchy"));
    const unl = nodes.filter((n) => !labels[n.id] && (n.label === n.id || /^Factor:/.test(n.label)));
    check("every node has a display label", unl.length === 0, unl.map((n) => n.id).join(","));
    check("no v1 interpretive factor name resurfaces on an F-node",
      !Object.entries(labels).some(([k, v]) => /^F\d+$/.test(k) &&
        ["Liberal-institutional core", "Egalitarianism", "Mass mobilization", "Inclusive development"].includes(v)));
    check("F16 modern is not 'Population density'", panel !== "modern_factors" || labels.F16 !== "Population density (factor)");

    await go("structure", 600);
    const cells = doc.querySelectorAll(".matrix td[data-tip]:not(.grey-target)");
    check(`matrix renders consensus cells = ${man.n_edges_consensus}`, cells.length === man.n_edges_consensus, `got ${cells.length}`);
    const rowIds = [...doc.querySelectorAll(".matrix tbody th button")].map((b) => b.dataset.node);
    const colIds = [...doc.querySelectorAll(".matrix thead th button")].map((b) => b.dataset.node);
    const structural = new Set(nodes.filter((n) => n.role !== "dynamic").map((n) => n.id));
    // v37: the matrix follows the theoretical order from display_order.json
    check("display order covers every node exactly once", disp.row_order.length === nodes.length && new Set(disp.row_order).size === nodes.length && disp.row_order.every((id) => ids.has(id)));
    check("display order opens with the sixteen democracy indices", disp.row_order.slice(0, 16).every((id) => /^v2x/.test(id)) && disp.groups[0].name === "Democracy" && disp.groups[0].nodes.length === 16);
    check("v2ddyrall sits right after v2exagehos (end of the adjacent group)", disp.row_order[disp.row_order.indexOf("v2exagehos") + 1] === "v2ddyrall" && disp.group_of.v2ddyrall === "Democracy-adjacent");
    check("rows follow the theoretical display order", JSON.stringify(rowIds) === JSON.stringify(disp.row_order));
    check("display order columns omit structural nodes and nothing else", JSON.stringify(disp.column_order) === JSON.stringify(disp.row_order.filter((id) => !structural.has(id))));
    {
      const texts = [...doc.querySelectorAll(".matrix tbody th button")].map((b) => b.textContent);
      const codes = texts.filter((tx) => /^(v2|F\d|C_|wb_|wpp_|KOF)/.test(tx) && !/ /.test(tx)).length;
      check("matrix axes show display names, not variable codes", codes === 0, `${codes} code-like labels`);
      check("axis labels are shortened to a bounded length", texts.every((tx) => tx.length <= 32));
      check("row header tooltips still carry the full name and code",
        [...doc.querySelectorAll(".matrix tbody th button")].every((b) => b.dataset.tip.includes("\u0001" + b.dataset.node)));
    }
    check("columns equal the display column order", JSON.stringify(colIds) === JSON.stringify(disp.column_order));
    check("no structural node appears as a column", !colIds.some((id) => structural.has(id)));
    const dynGroups = disp.groups.filter((b) => b.nodes.some((n) => !structural.has(n))).length;
    check("row group lines drawn (one per group change)", doc.querySelectorAll(".matrix tr.blk-b").length === disp.groups.length - 1);
    check("column group lines drawn (groups with dynamic nodes only)", doc.querySelectorAll(".matrix thead th.blk-r").length === dynGroups - 1);
    {
      const cap = $("matrix-order-note").textContent;
      check("caption describes the theoretical order and names the groups", /theoretical order/.test(cap) && /democracy-adjacent/.test(cap) && /proximate/.test(cap));
      check("caption no longer quotes modularity figures", !/\d\.\d{3}/.test(cap) && !/modular/.test(cap));
      check("caption has no em-dash", !/—/.test(cap));
      const th = doc.querySelector(".matrix tbody th button[data-node='v2xel_frefair']");
      check("row header tooltip carries the theory group", !!th && /Democracy/.test(th.dataset.tip));
    }
    const styles = [...cells].map((td) => td.getAttribute("style") || "");
    const nPos = styles.filter((s) => /rgba\(36,86,196/.test(s)).length;
    const nNeg = styles.filter((s) => /rgba\(179,55,46/.test(s)).length;
    const nWeak = styles.filter((s) => /rgba\(192,138,42/.test(s)).length;
    check("every consensus cell is colored by sign", nPos + nNeg + nWeak === cells.length, `${nPos}+${nNeg}+${nWeak}`);
    check("ochre cells equal sign-changing consensus edges", nWeak === edgesC.filter((e) => e.form === "sign-changing").length, `${nWeak} vs ${edgesC.filter((e) => e.form === "sign-changing").length}`);
    check("no cell uses the old grey for sign-changing", !styles.some((s) => /rgba\(138,147,165/.test(s)));
    check("every drawn cell carries its curve key for the hover thumbnail",
      [...cells].every((td) => td.dataset.curve && td.dataset.curve.split("->").length === 2));
    // functional-form display (pipeline note, 6 Oct)
    {
      const efile = read(`data/struct/${dir}/edges.json`);
      const byKey = {}; edgesC.forEach((e) => (byKey[`${e.source}->${e.target}`] = e));
      const rowsIds = [...doc.querySelectorAll(".matrix tbody th button")].map((b) => b.dataset.node);
      const colsIds = [...doc.querySelectorAll(".matrix thead th button")].map((b) => b.dataset.node);
      let printed = 0, wrong = 0, scSolid = 0;
      doc.querySelectorAll(".matrix tbody tr").forEach((tr, i) => {
        [...tr.querySelectorAll("td")].forEach((td, j) => {
          if (!td.dataset.tip || td.classList.contains("diag")) return;
          const e = byKey[`${rowsIds[i]}->${colsIds[j]}`]; if (!e) return;
          const code = td.querySelector(".fcode") ? td.querySelector(".fcode").textContent : "";
          printed++; if (code !== e.form_code) wrong++;
          if (e.form === "sign-changing" && /rgba\((36,86,196|179,55,46)/.test(td.getAttribute("style"))) scSolid++;
        });
      });
      check("every drawn cell prints exactly its edge's form_code", printed === cells.length && wrong === 0, `${wrong} wrong of ${printed}`);
      check("no sign-changing cell is drawn in solid blue or red", scSolid === 0, `${scSolid}`);
      const keys = [...doc.querySelectorAll("#matrix-legend .fcode-key")].map((k) => k.textContent);
      check("legend has six form codes matching form_legend",
        keys.length === 6 && JSON.stringify(keys) === JSON.stringify(efile.form_legend.map((x) => x.code)));
      check("cell tooltip gives the form name and agreement", /of 3 models\)/.test(doc.querySelector(".matrix td[data-tip]").dataset.tip));
    }
    check("no greyed target cells remain (structural columns are omitted)", doc.querySelectorAll(".matrix td.grey-target").length === 0);
    $("matrix-majority").checked = true; $("matrix-majority").dispatchEvent(new window.Event("change")); await sleep(300);
    check(`majority toggle shows ${man.n_edges_majority}`, doc.querySelectorAll(".matrix td[data-tip]:not(.grey-target)").length === man.n_edges_majority);
    $("matrix-majority").checked = false; $("matrix-majority").dispatchEvent(new window.Event("change")); await sleep(300);

    const focus = disp.row_order[0];
    doc.querySelector(`.matrix button[data-node='${focus}']`).click(); await sleep(250);
    check("ego panel opens", !$("ego-panel").hidden);
    check("ego rows carry sign badges", $("ego-panel").querySelectorAll(".badge-pos,.badge-neg,.badge-weak").length > 0);
    const tableEdges = [...doc.querySelectorAll("#ego-panel .ego-cols h4")].map((h) => +h.textContent.match(/\((\d+)\)/)[1]).reduce((a, b) => a + b, 0);
    $("ego-view-network").click(); await sleep(500);
    const svg = doc.querySelector("#ego-net-host svg");
    check("network renders", !!svg);
    const toFocus = [...svg.querySelectorAll("path[data-s]")].filter((p) => p.dataset.s === focus || p.dataset.t === focus).length;
    check("network edges to focus equal the table's count", toFocus === tableEdges, `${toFocus} vs ${tableEdges}`);
    check("network has sign-colored arrowheads", !!svg.querySelector("#arrow-pos") && !!svg.querySelector("#arrow-neg") && !!svg.querySelector("#arrow-weak"));
    check("network legend names the direction-changing colour", /changes direction/.test($("ego-net-host").textContent));
    $("ego-view-table").click(); await sleep(200);

    await go("edges");
    const rows = doc.querySelectorAll("#edges-table tbody tr");
    check(`edges table consensus default = ${man.n_edges_consensus}`, rows.length === man.n_edges_consensus, `got ${rows.length}`);
    check("every row carries a sign badge",
      doc.querySelectorAll("#edges-table .badge-pos,#edges-table .badge-neg,#edges-table .badge-weak").length === rows.length);
    $("edges-sign").value = "neg"; $("edges-sign").dispatchEvent(new window.Event("change")); await sleep(200);
    check("negative filter equals negative, non-sign-changing consensus edges",
      doc.querySelectorAll("#edges-table tbody tr").length === edgesC.filter((e) => e.sign < 0 && e.form !== "sign-changing").length);
    $("edges-sign").value = "all"; $("edges-sign").dispatchEvent(new window.Event("change")); await sleep(200);
    $("edges-form").value = "threshold"; $("edges-form").dispatchEvent(new window.Event("change")); await sleep(200);
    check("shape filter equals the file's threshold consensus edges",
      doc.querySelectorAll("#edges-table tbody tr").length === edgesC.filter((e) => e.form === "threshold").length);
    check("edges table has a Form column with codes", [...doc.querySelectorAll("#edges-table thead th")].some((th) => /Form/.test(th.textContent)));
    $("edges-form").value = "all"; $("edges-form").dispatchEvent(new window.Event("change")); await sleep(200);
    // v37: source and target selectors, hover curves
    {
      const srcOpts = [...$("edges-source").options].map((o) => o.value).filter((v) => v !== "all");
      const tgtOpts = [...$("edges-target").options].map((o) => o.value).filter((v) => v !== "all");
      const allE = read(`data/struct/${dir}/edges.json`).edges;
      check("edges source menu lists every source once", srcOpts.length === new Set(allE.map((e) => e.source)).size && new Set(srcOpts).size === srcOpts.length);
      check("edges target menu lists every target, no structural node", tgtOpts.length === new Set(allE.map((e) => e.target)).size && !tgtOpts.some((id) => structural.has(id)));
      const nodeLab = {}; nodes.forEach((n) => (nodeLab[n.id] = labels[n.id] || n.label));
      const lab = (id) => nodeLab[id] || id;
      check("edges menus are alphabetical by label", srcOpts.every((v, i) => i === 0 || lab(srcOpts[i - 1]).localeCompare(lab(v), undefined, { sensitivity: "base" }) <= 0));
      const pick = "v2xel_frefair";
      $("edges-source").value = pick; $("edges-source").dispatchEvent(new window.Event("change")); await sleep(200);
      check("source filter keeps only that source's consensus edges",
        doc.querySelectorAll("#edges-table tbody tr").length === edgesC.filter((e) => e.source === pick).length);
      const tg = edgesC.find((e) => e.source === pick).target;
      $("edges-target").value = tg; $("edges-target").dispatchEvent(new window.Event("change")); await sleep(200);
      check("source and target filters together isolate one edge", doc.querySelectorAll("#edges-table tbody tr").length === 1);
      check("edge row carries its curve key for the hover thumbnail", doc.querySelector("#edges-table tbody tr").dataset.curve === `${pick}->${tg}`);
      $("edges-source").value = "all"; $("edges-source").dispatchEvent(new window.Event("change"));
      $("edges-target").value = "all"; $("edges-target").dispatchEvent(new window.Event("change")); await sleep(200);
      check("clearing the filters restores the consensus set", doc.querySelectorAll("#edges-table tbody tr").length === man.n_edges_consensus);
    }

    await go("ice");
    {
      const keys = Object.keys(ice);
      const srcs = new Set(keys.map((k) => k.split("->")[0]));
      check(`ICE source menu lists all ${srcs.size} sources with curves`, $("ice-source").options.length === srcs.size);
      const chosen = $("ice-source").value;
      const tgts = keys.filter((k) => k.split("->")[0] === chosen).map((k) => k.split("->")[1]);
      check("ICE target menu lists exactly the chosen source's targets", [...$("ice-target").options].map((o) => o.value).sort().join() === tgts.sort().join());
      check("ICE opens on an edge into clean elections", $("ice-target").value === "v2xel_frefair");
      const total = [...srcs].reduce((n, sId) => n + keys.filter((k) => k.startsWith(sId + "->")).length, 0);
      check(`ICE menus reach all ${keys.length} curves`, total === keys.length);
      const own = (t) => (t.firstChild && t.firstChild.nodeType === 3 ? t.firstChild.nodeValue : "");
      const yl = [...$("ice-chart").querySelectorAll("text")].find((t) => /^Effect on/.test(own(t)));
      const plotH = ($("ice-chart").clientHeight || 340) - 16 - 42;
      check("ICE y-axis title is fitted to the axis height", !!yl && own(yl).length * 6.6 <= plotH + 7);
      // a long target label is cut with an ellipsis, with the full title kept as a hover title
      const longKey = keys.map((k) => [k, (labels[k.split("->")[1]] || "").length]).sort((a, b) => b[1] - a[1])[0][0];
      window.S.iceSource = longKey.split("->")[0]; window.S.iceTarget = longKey.split("->")[1];
      await go("structure", 200); await go("ice", 400);
      const yl2 = [...$("ice-chart").querySelectorAll("text")].find((t) => /^Effect on/.test(own(t)));
      check("long y-axis title is cut to the axis and keeps the full name as a hover title",
        !!yl2 && own(yl2).length * 6.6 <= plotH + 7 && yl2.querySelector("title").textContent === `Effect on ${labels[longKey.split("->")[1]]}`);
    }
    check("ICE legend names clean-elections terciles, not democracy",
      /clean-elections/.test($("ice-legend").textContent) && !/democracy/i.test($("ice-legend").textContent));
    check("ICE caption carries the additive reading note", /same shape and differ by a constant/.test($("ice-note").textContent));
    check("ICE caption states the edge's shape with agreement", /^Shape: (Linear|Saturating|Threshold|Nonlinear|Sign-changing|Mixed) \(\d of 3 models\)/.test($("ice-note").textContent));
    check("ICE draws 3 regime curves", $("ice-chart").querySelectorAll("path[stroke]").length >= 3);
    check("ICE regime colours are not the sign colours",
      !/#2456c4|#b3372e/i.test($("ice-legend").innerHTML));

    // ── Forecasts (uses a fixture country file placed temporarily) ──
    {
      const fix = path.join(root, `tier3/fixtures/fcst_${dir}_11.json`);
      const dest = path.join(root, `data/fcst/${dir}/11.json`);
      const had = fs.existsSync(dest);
      if (!had && fs.existsSync(fix)) fs.copyFileSync(fix, dest);
      try {
        await go("forecasts", 800);
        const idx = read(`data/country_index_${dir}.json`);
        const fman = read(`data/fcst/${dir}/manifest.json`);
        check("country selector lists every indexed country", $("fc-country").options.length === idx.countries.length);
        const nf = new Set((fman.not_forecast && fman.not_forecast.nodes) || []);
        check("node selector lists every node, not-forecast ones labelled",
          $("fc-node").options.length === nodes.length &&
          [...$("fc-node").options].filter((o) => o.textContent.includes("(not forecast)")).length === nf.size);
        {
          const labs = [...$("fc-node").options].map((o) => o.textContent.replace(/ \(not forecast\)$/, ""));
          const sorted = [...labs].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
          check("variable selector is alphabetical by display name", JSON.stringify(labs) === JSON.stringify(sorted));
        }
        $("fc-country").value = "11"; $("fc-country").dispatchEvent(new window.Event("change")); await sleep(800);
        const C = read(`data/fcst/${dir}/11.json`);
        const node = $("fc-node").value;
        const fc = C.forecast[node];
        const origin = C.forecast_origin || C.last_observed_year;
        const pts = [...$("fc-fwd-chart").querySelectorAll("circle:not(.obs-pt)")];
        check("forecast chart draws exactly the four forward points", pts.length === 4);
        // v37: hover points on the observed line, forecast values table, axis rule
        {
          const obsPts = [...$("fc-fwd-chart").querySelectorAll("circle.obs-pt")];
          const obsRows = C.observed[node].slice(-30);
          check("one hover point per observed year, carrying the observed value", obsPts.length === obsRows.length &&
            obsPts.every((c, i) => c.dataset.tip.includes(`${obsRows[i][0]}`) && c.dataset.tip.includes(Number(obsRows[i][1]).toFixed(3))));
          const vt = $("fc-values");
          const vrows = [...vt.querySelectorAll("tbody tr")];
          check("forecast values table lists the last observed value and four horizons", vrows.length === 5 && /Last observed/.test(vrows[0].textContent));
          const medians = vrows.slice(1).map((tr) => tr.querySelectorAll("td")[4].textContent);
          check("forecast values table medians equal the file", JSON.stringify(medians) === JSON.stringify(["1", "3", "5", "10"].map((h) => Number(fc[h][3]).toFixed(3))));
          const q = vrows[1].querySelectorAll("td");
          check("forecast values table row carries q05, q25, q75, q95 of the file",
            q[2].textContent === Number(fc["1"][1]).toFixed(3) && q[3].textContent === Number(fc["1"][2]).toFixed(3) && q[5].textContent === Number(fc["1"][4]).toFixed(3) && q[6].textContent === Number(fc["1"][5]).toFixed(3));
          check("forecast values table has no number the file does not hold",
            vrows.slice(1).every((tr, i) => { const h = ["1", "3", "5", "10"][i]; const cells = [...tr.querySelectorAll("td.mono")].map((td) => td.textContent); return cells[0] === String(fc[h][0]) && cells.slice(1).every((c, j) => c === Number(fc[h][j + 1]).toFixed(3)); }));
          // axis rule: y ticks of a V-Dem index span 0 to 1; any other variable's axis includes 0
          const tickVals = () => [...$("fc-fwd-chart").querySelectorAll("text")].map((t) => t.textContent).filter((t) => /^-?\d+(\.\d+)?$/.test(t) && !/^\d{4}$/.test(t)).map(Number);
          const idxNode = Object.keys(C.forecast).find((k) => /^v2x/.test(k));
          $("fc-node").value = idxNode; $("fc-node").dispatchEvent(new window.Event("change")); await sleep(600);
          const tv = tickVals();
          check("a V-Dem index is drawn on a 0 to 1 axis", Math.min(...tv) <= 0 && Math.max(...tv) >= 1 && Math.max(...tv) <= 1.000001, `ticks ${tv.join(",")}`);
          const yAxisTitle = [...$("fc-fwd-chart").querySelectorAll("text > title")].map((t) => t.textContent).find((t) => /0 to 1 scale/.test(t));
          check("index axis is titled as a 0 to 1 scale", !!yAxisTitle);
          const facNode = Object.keys(C.forecast).find((k) => /^F\d\d$/.test(k));
          $("fc-node").value = facNode; $("fc-node").dispatchEvent(new window.Event("change")); await sleep(600);
          const tv2 = tickVals();
          check("a factor's axis includes zero", Math.min(...tv2) <= 0 && Math.max(...tv2) >= 0, `ticks ${tv2.join(",")}`);
          $("fc-node").value = node; $("fc-node").dispatchEvent(new window.Event("change")); await sleep(600);
        }
        {
          // every point sits at forecast_origin + h: recover years from the tooltips
          const yrs = pts.map((c) => +(c.dataset.tip.match(/\((\d{4})\)/) || [])[1]).sort((x, y) => x - y);
          const want = ["1", "3", "5", "10"].map((h) => fc[h][0]).sort((x, y) => x - y);
          check("every forecast point sits at forecast_origin + h", JSON.stringify(yrs) === JSON.stringify(want) && want.every((y, i) => y === origin + [1, 3, 5, 10][i]));
        }
        {
          // the forecast line starts at the last observed value
          const lastObs = C.observed[node][C.observed[node].length - 1];
          const med = [...$("fc-fwd-chart").querySelectorAll('path[stroke="#2456c4"]')].find((p) => p.getAttribute("fill") === "none");
          const m = med && med.getAttribute("d").match(/^M([\d.]+),([\d.]+)/);
          const obsLine = $("fc-fwd-chart").querySelector('path[stroke="#16233b"]');
          const o = obsLine && obsLine.getAttribute("d").match(/([\d.]+),([\d.]+)$/);
          check("forecast line starts at the last observed value", !!m && !!o && Math.abs(+m[1] - +o[1]) < 0.6 && Math.abs(+m[2] - +o[2]) < 0.6, m && o ? `${m[1]},${m[2]} vs ${o[1]},${o[2]}` : "missing");
        }
        check("no walk-forward chart or horizon selector remains", !$("fc-walk-chart") && !$("fc-h"));
        check("app draws nothing from fans", !/\bfans\b/.test(fs.readFileSync(path.join(root, "js/app.js"), "utf8")));
        check("caption says made from the origin year and gives the band coverage",
          new RegExp(`Forecast made from ${origin}`).test($("fc-fwd-note").textContent) && /80 to 87%/.test($("fc-fwd-note").textContent));
        check("ten-year point marked not validated", $("fc-fwd-chart").textContent.includes("not validated"));
        check("large-move table present with four rows", $("fc-largemove").querySelectorAll("tbody tr").length === 4);
        {
          // a country whose record ends before the origin: observed series and the sentence, nothing else
          const short = JSON.parse(JSON.stringify(C));
          short.observed[node] = short.observed[node].filter((r) => r[0] < origin - 3);
          delete short.forecast[node];
          const tmp = path.join(root, `data/fcst/${dir}/999.json`);
          fs.writeFileSync(tmp, JSON.stringify(short));
          const idxPath = path.join(root, `data/country_index_${dir}.json`);
          const idxBak = fs.readFileSync(idxPath, "utf8");
          const idx2 = JSON.parse(idxBak); idx2.countries.push({ name: "ZZ Test", country_id: 999, forecast_file: "999.json", whatif_file: null, has_non_ascii: false });
          fs.writeFileSync(idxPath, JSON.stringify(idx2));
          delete window.S.countryIndex[panel];
          $("fc-country").dataset.panel = "";
          try {
            window.S.fcCountry = 999;
            await go("structure", 200); await go("forecasts", 800);
            const lastY = short.observed[node][short.observed[node].length - 1][0];
            check("short record: observed series only and the no-forecast sentence",
              $("fc-fwd-chart").querySelectorAll("circle:not(.obs-pt)").length === 0 &&
              $("fc-fwd-note").textContent.startsWith(`This country's record ends in ${lastY}; no forecast is issued.`) &&
              $("fc-largemove").innerHTML === "" && $("fc-values").innerHTML === "");
            $("fc-btn-accuracy").click(); await sleep(200);
            check("short record: accuracy block explains where its figures come from",
              new RegExp(`record ends in ${lastY}, so no forecast is issued from ${origin}`).test($("fc-accuracy").textContent));
            $("fc-btn-accuracy").click(); await sleep(100);
          } finally {
            fs.writeFileSync(idxPath, idxBak); fs.unlinkSync(tmp);
            delete window.S.countryIndex[panel]; $("fc-country").dataset.panel = ""; window.S.fcCountry = 11;
            await go("structure", 200); await go("forecasts", 600);
          }
        }
        $("fc-btn-accuracy").click(); await sleep(300);
        const ab = $("fc-accuracy").textContent;
        check("accuracy leads with MAE beside no-change and never shows MAPE", /MAE, no change/.test(ab) && !/MAPE/.test(ab));
        check("accuracy carries the honest no-change wording", /behind no change/.test(ab) && /narrows with horizon/.test(ab));
        const acc = read(`data/fcst/${dir}/accuracy.json`);
        const o1 = acc.overall.find((o) => o.h === 1);
        check("overall accuracy row matches the file", ab.includes(o1.error_pct_of_range.toFixed(2) + "%") && ab.includes(o1.mae_vs_persistence.toFixed(3)));
        $("fc-btn-accuracy").click();
        if (nf.size) {
          const sn = [...nf][0];
          $("fc-node").value = sn; $("fc-node").dispatchEvent(new window.Event("change")); await sleep(400);
          check("structural node shows 'Not forecast: structural' instead of a chart",
            !$("fc-notforecast").hidden && /Not forecast: structural/.test($("fc-notforecast").textContent) && $("fc-charts").hidden);
        }
      } finally {
        if (!had && fs.existsSync(dest)) fs.unlinkSync(dest);
      }
    }
    // ── What-if (causal-structure responses; one file per panel) ──
    {
      const reqsBefore = requests.length;
      await go("whatif", 900);
      const W = read(`data/whatif/${dir}/whatif.json`);
      const E = read(`data/struct/${dir}/edges.json`).edges;
      const edgeSet = new Set(E.map((e) => `${e.source}->${e.target}`));
      check("heading is 'How other forecasts change' with no years", doc.querySelector("#view-whatif h2").textContent === "How other forecasts change");
      check("no horizon selector in the what-if view", !$("wi-h") && !$("wi-scope"));
      check("country selector lists all countries plus the average", $("wi-country").options.length === Object.keys(W.countries).length + 1);
      check("source selector lists every source, alphabetical by label", (() => {
        const labs = [...$("wi-source").options].map((o) => o.textContent);
        return labs.length === W.sources.length && JSON.stringify(labs) === JSON.stringify([...labs].sort((x, y) => x.localeCompare(y, undefined, { sensitivity: "base" })));
      })());
      const src = $("wi-source").value;
      const drawnTips = [...doc.querySelectorAll("#wi-resp-chart [data-tip]")].map((n) => n.dataset.tip).filter((tp) => tp.includes("\u0001") && /response|No measurable/.test(tp));
      const targets = drawnTips.map((tp) => tp.split("\u0001")[1].split(" · ")[0]);
      check("a bar exists only for pairs that are edges in edges.json", targets.every((tg) => edgeSet.has(`${src}->${tg}`)) && targets.length > 0, `${targets.length} bars`);
      const expected = W.edges.filter((e) => e.source === src && e.consensus && e.rise_mean !== null).length;
      check("all-countries view draws one row per consensus edge with a response", targets.length === expected, `${targets.length} vs ${expected}`);
      check("form code printed beside every target", [...doc.querySelectorAll("#wi-resp-chart text")].filter((n) => /^(L|ST|T|N|SC|M)$/.test(n.textContent)).length === targets.length);
      // sign rule from the note (single-country means excluded; those four are reported in the changelog)
      const chk = W.edges.filter((e) => !["SC", "M"].includes(e.form_code) && e.rise_mean !== null && !(e.rise_p10 === e.rise_p90) && Math.abs(e.rise_mean) >= 0.002);
      check("rise_mean has the sign of edge_direction for every non-SC/M edge above the noise floor (multi-country)", chk.every((e) => (e.rise_mean > 0) === (e.edge_direction > 0)), `${chk.filter((e) => (e.rise_mean > 0) !== (e.edge_direction > 0)).length} violations`);
      // bars with |v| < 0.002 are neutral ticks, not coloured bars
      const bars = [...doc.querySelectorAll("#wi-resp-chart rect[data-tip]")];
      check("no coloured bar below the 0.002 noise floor", bars.every((bRect) => Math.abs(+(bRect.dataset.tip.match(/response (-?[\d.]+) SD/) || [0, 1])[1]) >= 0.002));
      check("no fixed ±0.05 reference lines", !/0\.05 SD reference/.test($("wi-resp-legend").textContent));
      check("caption carries the note's wording", /Read from the same fitted relationship as the effect curve/.test($("wi-resp-note").textContent) && /Direct effects, one year ahead/.test($("wi-resp-note").textContent));
      check("lede carries the one-hundredth-of-a-SD sentence", /about one hundredth of a standard deviation/.test($("view-whatif").textContent));
      // a country, and the outside-the-range state for a source/country that has only nulls
      const cid = Object.keys(W.countries)[0];
      $("wi-country").value = cid; $("wi-country").dispatchEvent(new window.Event("change")); await sleep(400);
      check("country view renders", !$("wi-charts").hidden || !$("wi-status").hidden);
      let found = null;
      for (const s2 of W.sources) {
        const ks = W.edges.map((e, k) => (e.source === s2 && e.consensus ? k : -1)).filter((k) => k >= 0);
        if (ks.length && ks.every((k) => W.countries[cid].rise[k] === null)) { found = s2; break; }
      }
      if (found) {
        $("wi-source").value = found; $("wi-source").dispatchEvent(new window.Event("change")); await sleep(400);
        check("all-null source shows 'outside the observed range'", /Outside the observed range/.test($("wi-status").textContent) && $("wi-charts").hidden);
        $("wi-source").value = src; $("wi-source").dispatchEvent(new window.Event("change")); await sleep(200);
      }
      $("wi-country").value = "all"; $("wi-country").dispatchEvent(new window.Event("change")); await sleep(300);
      check("no request is made to anything under dyn/", requests.slice(reqsBefore).every((r) => !/\/dyn\//.test(r)));
      // v37: value labels never overlap the form-code column or the whiskers;
      // the flat-curve hover; no whisker claim where the file has no fall spread
      {
        const labelCol = 250 - 8;   // x of the form-code column (right-aligned at m.left - 8)
        const chartW = $("wi-resp-chart").clientWidth || 760;
        const overlaps = (dirn) => {
          $("wi-dir").value = dirn; $("wi-dir").dispatchEvent(new window.Event("change"));
          return sleep(300).then(() => {
            const vals = [...doc.querySelectorAll("#wi-resp-chart text")].filter((t) => /^-?\d\.\d{3}$/.test(t.textContent));
            const bad = vals.filter((t) => {
              const xx = +t.getAttribute("x"); const w = t.textContent.length * 6.2;
              return t.getAttribute("text-anchor") === "end" ? xx - w < labelCol + 2 : xx + w > chartW;
            });
            const whisk = [...doc.querySelectorAll("#wi-resp-chart line[stroke='#16233b']")].filter((l) => l.getAttribute("y1") === l.getAttribute("y2"));
            const crossing = vals.filter((t) => whisk.some((l) => {
              if (Math.abs(+l.getAttribute("y1") - (+t.getAttribute("y") - 3.5)) > 1) return false;
              const x1 = Math.min(+l.getAttribute("x1"), +l.getAttribute("x2")), x2 = Math.max(+l.getAttribute("x1"), +l.getAttribute("x2"));
              const xx = +t.getAttribute("x");
              return t.getAttribute("text-anchor") === "end" ? xx > x1 && xx - 1 < x2 : xx < x2 && xx + 1 > x1;
            }));
            return { n: vals.length, bad: bad.length, crossing: crossing.length, whisk: whisk.length };
          });
        };
        const up = await overlaps("rise");
        check("value labels stay clear of the code column and the right edge (higher)", up.n > 0 && up.bad === 0, `${up.bad} of ${up.n}`);
        check("value labels sit beyond the whiskers, not across them", up.crossing === 0, `${up.crossing}`);
        check("legend names the spread when whiskers are drawn", (up.whisk > 0) === /10th to 90th percentile/.test($("wi-resp-legend").textContent));
        const dn = await overlaps("fall");
        check("value labels stay clear of the code column and the right edge (lower)", dn.n > 0 && dn.bad === 0, `${dn.bad} of ${dn.n}`);
        const hasFallSpread = W.edges.some((e) => e.fall_p10 !== undefined);
        check("lower direction: whiskers only if the file carries fall_p10/fall_p90", (dn.whisk > 0) === hasFallSpread);
        check("lower direction without a spread says so in the caption", hasFallSpread || /available for a higher value only/.test($("wi-resp-note").textContent));
        $("wi-dir").value = "rise"; $("wi-dir").dispatchEvent(new window.Event("change")); await sleep(300);
        const tick = doc.querySelector("#wi-resp-chart line[data-tip*='No measurable response']");
        check("flat-curve ticks explain themselves on hover", !tick || /flat part of the curve: a half standard deviation shift from where it already stands/.test(tick.dataset.tip));
        check("no em-dash in the what-if legend or caption", !/—/.test($("wi-resp-legend").textContent + $("wi-resp-note").textContent));
      }
    }
    // ── What if, up to three variables (v38; pipeline note of 26 Nov) ──
    {
      const M = read(`data/whatif_multi/${dir}/whatif_multi.json`);
      const reqBefore = requests.length;
      await go("structure", 200); await go("whatif", 600);
      check("what-if opens in the single-variable mode", !$("wi-single").hidden && $("wi-multi").hidden && !$("wi-lede-single").hidden && $("wi-lede-multi").hidden);
      check("multi file is not fetched until the mode is opened", !requests.slice(reqBefore).some((r) => /whatif_multi/.test(r)));
      $("wi-mode-multi").click(); await sleep(900);
      check("multi mode shows its controls and lede, hides the single mode", $("wi-single").hidden && !$("wi-multi").hidden && !$("wi-lede-multi").hidden);
      check("multi file fetched once on opening", requests.slice(reqBefore).filter((r) => /whatif_multi/.test(r)).length === 1);
      check("lede carries the note's wording", /Choose an index and up to three variables/.test($("wi-lede-multi").textContent));
      check("no horizon selector and no 'years' in the heading", !$("wm-h") && !/years/.test(doc.querySelector("#view-whatif h2").textContent));
      check("index menu lists exactly the file's targets, alphabetical by label",
        [...$("wm-target").options].map((o) => o.value).sort().join() === [...M.targets].sort().join() &&
        [...$("wm-target").options].every((o, i, a) => i === 0 || a[i - 1].textContent.localeCompare(o.textContent, undefined, { sensitivity: "base" }) <= 0));
      check("country menu lists all countries plus the average", $("wm-country").options.length === Object.keys(M.countries).length + 1);
      const ix = {}; M.nodes.forEach((n, i) => (ix[n] = i));
      const opts0 = [...$("wm-var-0").options].map((o) => o.value);
      check("variable menu omits the chosen index and unselectable variables",
        !opts0.includes($("wm-target").value) && opts0.every((id) => M.selectable.rise[ix[id]] || M.selectable.fall[ix[id]]));
      check("a disabled direction option marks a variable not offered that way",
        opts0.every((id) => true) && [...doc.querySelectorAll(".wm-dir")].every((sel) => { const id = $("wm-var-" + sel.dataset.row).value; return (sel.options[0].disabled === !M.selectable.rise[ix[id]]) && (sel.options[1].disabled === !M.selectable.fall[ix[id]]); }));
      // the worked examples, replayed through the portal's own code
      const cm = window.computeMulti;
      const near = (a, b) => (a === null && b === null) || (a !== null && b !== null && Math.abs(a - b) <= 5.5e-5);
      let okEx = 0, badEx = [];
      M.examples.forEach((ex, i) => {
        const r = cm(M, ex.target, ex.picks.map(([id, dir]) => ({ id, dir })), ex.country, !ex.consensus_only);
        const e = ex.expect;
        const direct = r.direct.map((x) => (x.kind === "outside" ? null : x.v));
        const good = r.nJoint === e.joint_years && r.label === e.label &&
          r.alone.every((a, k) => near(a, e.same_year.alone[k])) && near(r.together, e.same_year.together) && near(r.shared, e.same_year.shared) &&
          direct.every((a, k) => near(a, e.next_year.direct[k]));
        if (good) okEx++; else badEx.push(i);
      });
      check(`all ${M.examples.length} worked examples reproduce to four decimals (count, label, alone, together, shared, direct)`, okEx === M.examples.length, `failed: ${badEx.join(",")}`);
      check("one-variable examples give shared = 0", M.examples.filter((ex) => ex.picks.length === 1).every((ex) => Math.abs(cm(M, ex.target, [{ id: ex.picks[0][0], dir: ex.picks[0][1] }], ex.country, false).shared) < 1e-12));
      // a one-variable direct response equals the live single-variable view's value
      {
        const Wl = read(`data/whatif/${dir}/whatif.json`);
        const ex = M.examples.find((x) => x.picks.length === 1 && x.country !== "all");
        const kl = Wl.edges.findIndex((e) => e.source === ex.picks[0][0] && e.target === ex.target);
        const live = kl >= 0 ? Wl.countries[ex.country][ex.picks[0][1] > 0 ? "rise" : "fall"][kl] : 0;
        const r = cm(M, ex.target, [{ id: ex.picks[0][0], dir: ex.picks[0][1] }], ex.country, false).direct[0];
        check("one-variable direct response equals the live view's value for the same country, source, index and direction",
          (live === null && r.kind === "outside") || (live !== null && Math.abs(r.v - live) < 1e-6));
      }
      // drive the controls to the three-variable example and read the drawn bars
      const ex3 = M.examples.find((x) => x.picks.length === 3 && x.country === "all");
      window.S.wmCountry = "all"; window.S.wmTarget = ex3.target; window.S.wmPicks = ex3.picks.map(([id, dir]) => ({ id, dir }));
      $("wm-majority").checked = false; $("wm-majority").dispatchEvent(new window.Event("change")); await sleep(400);
      const barText = (svgId) => [...$(svgId).querySelectorAll("text")].map((t) => t.textContent).filter((t) => /^-?\d\.\d{3}$/.test(t)).map(Number);
      const sameVals = barText("wm-same-chart"), nextVals = barText("wm-next-chart");
      check("same-year panel draws each variable alone and all together, with the example's values",
        sameVals.length === 4 && ex3.expect.same_year.alone.every((v, k) => Math.abs(sameVals[k] - v) < 6e-4) && Math.abs(sameVals[3] - ex3.expect.same_year.together) < 6e-4);
      {
        // bars carry a number only where the response is measurable; zero responses read "no direct link" or a tick
        const dir3 = ex3.expect.next_year.direct;
        const r3 = cm(M, ex3.target, ex3.picks.map(([id, d2]) => ({ id, dir: d2 })), "all", false);
        const expectNums = dir3.filter((v) => Math.abs(v) >= 0.002).map((v) => +v.toFixed(3));
        const sum3 = dir3.reduce((a, b) => a + b, 0);
        if (Math.abs(sum3) >= 0.002) expectNums.push(+sum3.toFixed(3));
        const nLink = r3.direct.filter((x) => x.kind === "nolink").length;
        check("next-year panel draws each direct response and their sum (zeros as 'no direct link' or a tick)",
          nextVals.length === expectNums.length && nextVals.every((v, k) => Math.abs(v - expectNums[k]) < 1.1e-3) &&
          ($("wm-next-chart").textContent.match(/no direct link/g) || []).length === nLink);
      }
      check("the two panels have separate axes", $("wm-same-chart").innerHTML !== $("wm-next-chart").innerHTML && /separate axes/.test($("wm-legend").textContent));
      check("plausibility label states the count and the note's wording", new RegExp(`${ex3.expect.joint_years} country-years`).test($("wm-plaus").textContent) &&
        ({ often: /^Observed often: all of these changes happened in the same year/, few: /^Observed a few times: all of these changes happened in the same year/, rare: /^Rarely or never observed \(\d+ country-years\): read this as an extrapolation\./ })[ex3.expect.label].test($("wm-plaus").textContent));
      check("shared part is stated in the same-year caption with its value", new RegExp(`\\(${Math.abs(ex3.expect.same_year.shared).toFixed(3)} SD (less|more)\\)`).test($("wm-same-note").textContent) && /overlap is counted once/.test($("wm-same-note").textContent));
      check("captions carry the note's sentences", /It does not say that one causes the other/.test($("wm-same-note").textContent) && /does not include effects that arise only when two variables change together/.test($("wm-next-note").textContent));
      check("three rows shown and the add control hidden at the limit", doc.querySelectorAll(".wm-pick").length === 3 && $("wm-add").hidden);
      // the country case with nulls: outside the observed range, no sum
      const exN = M.examples.find((x) => x.picks.length > 1 && x.country !== "all" && x.expect.next_year.direct.some((v) => v === null));
      if (exN) {
        window.S.wmTarget = exN.target; window.S.wmPicks = exN.picks.map(([id, dir]) => ({ id, dir }));
        $("wm-country").value = exN.country; $("wm-country").dispatchEvent(new window.Event("change")); await sleep(400);
        const txt = $("wm-next-chart").textContent;
        check("null responses read 'outside the observed range' and the sum reads 'not available'", /outside the observed range/.test(txt) && /not available/.test(txt) && /no sum is shown/.test($("wm-next-note").textContent));
      }
      // a rare combination gets the warning label, not a block
      const exR = M.examples.find((x) => x.expect.label === "rare");
      if (exR) {
        window.S.wmTarget = exR.target; window.S.wmPicks = exR.picks.map(([id, dir]) => ({ id, dir }));
        $("wm-country").value = exR.country; $("wm-country").dispatchEvent(new window.Event("change")); await sleep(400);
        check("rare combination: warning label, panels still drawn", /^Rarely or never observed/.test($("wm-plaus").textContent) && /extrapolation/.test($("wm-plaus").textContent) && $("wm-same-chart").querySelectorAll("rect").length > 0);
      }
      // not_together pairs are never offered together
      if ((M.not_together || []).length) {
        const [a, b] = M.not_together[0];
        window.S.wmTarget = M.targets[0]; window.S.wmPicks = [{ id: a, dir: M.selectable.rise[ix[a]] ? 1 : -1 }];
        $("wm-country").value = "all"; $("wm-country").dispatchEvent(new window.Event("change")); await sleep(300);
        $("wm-add").click(); await sleep(300);
        check("a variable listed in not_together with a chosen one is not offered", ![...$("wm-var-1").options].some((o) => o.value === b));
      }
      // remove works, and the index itself is never offered
      window.S.wmPicks = [{ id: "v2xel_frefair", dir: 1 }, { id: "v2x_freexp_altinf", dir: 1 }];
      $("wm-target").value = "v2x_frassoc_thick"; $("wm-target").dispatchEvent(new window.Event("change")); await sleep(300);
      doc.querySelector(".wm-remove").click(); await sleep(300);
      check("remove drops the row", doc.querySelectorAll(".wm-pick").length === 1);
      check("the chosen index is not offered as a variable", ![...$("wm-var-0").options].some((o) => o.value === "v2x_frassoc_thick"));
      check("no em-dash in the multi view", !/—/.test($("wi-multi").textContent));
      $("wi-mode-single").click(); await sleep(300);
      check("switching back restores the single-variable mode", !$("wi-single").hidden && $("wi-multi").hidden);
    }
    // ── Country ties ──
    {
      await go("ties", 700);
      const T = read(`data/ties/${dir}/ties.json`);
      const cs = T.channel_shares;
      check("the three channel shares sum to 1", Math.abs(cs.border + cs.trade + cs.learned - 1) < 1e-6);
      check("ties tab sits after Forecasts in the rail",
        [...doc.querySelectorAll(".rail-link")].map((a) => a.dataset.view).join(",").includes("forecasts,ties"));
      check("shares bar has three labelled segments", doc.querySelectorAll("#ties-shares .seg").length === 3 && /Borders/.test($("ties-shares").textContent));
      check("lede explains the ties in plain words and ends with the file's importance sentence",
        /neighbours, its main trading partners, and a small set of reference countries/.test($("ties-lede").textContent) && $("ties-lede").textContent.endsWith(T.definitions.importance));
      check("reference countries panel sits above the country selector",
        !!$("ties-reference") && ($("ties-reference").compareDocumentPosition($("ties-country")) & 4) !== 0);
      check("reference panel heading says it is the same for every country", /Reference countries: the same for every country/.test($("view-ties").textContent));
      check("country selector lists every country by name", $("ties-country").options.length === Object.keys(T.countries).length);
      // trade shares shown sum to no more than 100%
      let worst = 0;
      for (const [id] of Object.entries(T.countries).slice(0, 40)) {
        $("ties-country").value = id; $("ties-country").dispatchEvent(new window.Event("change")); await sleep(60);
        const pct = [...doc.querySelectorAll("#ties-trade .trade-pct")].map((x) => parseFloat(x.textContent)).reduce((a, b) => a + b, 0);
        worst = Math.max(worst, pct);
      }
      check("trade shares shown for a country sum to no more than 100%", worst <= 100.05, `max ${worst.toFixed(1)}%`);
      // learned panel identical for every selected country
      const ids = Object.keys(T.countries);
      $("ties-country").value = ids[0]; $("ties-country").dispatchEvent(new window.Event("change")); await sleep(100);
      const refA = $("ties-reference").innerHTML + $("ties-reference-other").innerHTML;
      $("ties-country").value = ids[ids.length - 1]; $("ties-country").dispatchEvent(new window.Event("change")); await sleep(100);
      const refB = $("ties-reference").innerHTML + $("ties-reference-other").innerHTML;
      check("learned ties panel is identical for every selected country", refA === refB);
      // no name from countries[id].learned rendered in the panels (dropdown excluded)
      const cur = T.countries[ids[ids.length - 1]];
      const allowed = new Set([...T.reference_countries, ...T.reference_countries_other].map((r) => r.name).concat(cur.neighbours.map((n) => n.name), cur.trade.map((x) => x.name)));
      const panelText = ["ties-neighbours", "ties-trade", "ties-reference", "ties-reference-other"].map((i) => $(i).textContent).join(" ");
      const learnedNames = (cur.learned || []).map((x) => (typeof x === "string" ? x : x.name)).filter(Boolean);
      check("no name from countries[id].learned is rendered", !learnedNames.some((n) => !allowed.has(n) && panelText.includes(n)));
      const empty = Object.entries(T.countries).find(([, c]) => !c.neighbours.length);
      if (empty) {
        $("ties-country").value = empty[0]; $("ties-country").dispatchEvent(new window.Event("change")); await sleep(100);
        check("a country without neighbours says so", /No neighbours within 100 km/.test($("ties-neighbours").textContent));
      }
      check("reference list entries carry the two statistics", /among the five most influential for \d+ of \d+ countries; [\d.]+ times the average country/.test($("ties-reference").textContent));
      const firstRef = doc.querySelector("#ties-reference .ties-link");
      if (firstRef) { firstRef.click(); await sleep(150); check("clicking a country name selects it", $("ties-country").options[$("ties-country").selectedIndex].textContent === firstRef.textContent); }
    }

    await go("guide"); check("guide renders entries", doc.querySelectorAll("#guide-body .guide-entry").length > 0);
    await go("methods");
    const mb = $("methods-body").textContent;
    check("methods states the index was withdrawn", /aggregate democracy index/.test(mb));
    check("methods renders every section of methods.json",
      JSON.parse(fs.readFileSync(path.join(root, "data/methods.json"), "utf8")).sections.every((sec) => mb.includes(sec.title)));
    check("methods evaluation table is drawn from accuracy.json",
      (() => { const a = read(`data/fcst/${dir}/accuracy.json`); const o = a.overall[0]; return mb.includes(o.error_pct_of_range.toFixed(2) + "%") && mb.includes(o.mae_vs_persistence.toFixed(3)); })());
    check("methods shows references and marks them provisional", /References/.test(mb) && /Provisional/i.test(mb) && /Bussmann/.test(mb));
    check("methods never describes withdrawn methods (beyond saying they were withdrawn)",
      !/exploratory factor|tvNAR|DCNAR|spectral radius/.test(mb) &&
      [...mb.matchAll(/impulse response/g)].every((m) => /withdrawn|replace/i.test(mb.slice(Math.max(0, m.index - 120), m.index + 160))));
    {
      const E = read(`data/struct/${dir}/edges.json`).edges;
      const rise = E.filter((e) => e.form !== "sign-changing" && e.curve_direction > 0).length;
      const fall = E.filter((e) => e.form !== "sign-changing" && e.curve_direction < 0).length;
      const sc = E.filter((e) => e.form === "sign-changing").length;
      check("methods states direction three ways (rise / fall / change sign)", mb.includes(`${rise} rise · ${fall} fall · ${sc} change sign`));
      check("methods shape counts match manifest", Object.entries(man.n_edges_by_form).every(([k, v]) => mb.includes(`${v} ${k}`)));
      check("methods has no rebuild card", !/What changed in this rebuild/.test(mb));
    }
    check("methods has no undefined/NaN", !/undefined|NaN/.test(mb));
    check("methods prints no raw records: no braces, no .docx, no bare variable codes",
      !/[{}]/.test(mb) && !/\.docx/.test(mb) && !/\bv2[a-z_]{4,}\b/.test(mb), (mb.match(/\bv2[a-z_]{4,}\b/g) || []).slice(0, 3).join(","));
    check("methods pairs observed with rewired_mean, not stabilized modularity",
      mb.includes(order.chance_comparison.observed.toFixed(3)) && mb.includes(order.chance_comparison.rewired_mean.toFixed(3)));
  }

  check("no uncaught errors across all views", errors.length === 0, errors.slice(0, 3).join(" | "));
  {
    const dashViews = [];
    for (const v of ["structure", "edges", "ice", "forecasts", "ties", "whatif", "guide", "methods"]) {
      await go(v, 500);
      if (/—/.test(doc.querySelector("main") ? doc.querySelector("main").textContent : doc.body.textContent)) dashViews.push(v);
    }
    check("no view renders an em-dash", dashViews.length === 0, dashViews.join(", "));
  }
  console.log(`\n${failures === 0 ? "ALL CHECKS PASSED" : failures + " CHECK(S) FAILED"}`);
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error("TEST CRASHED:", e); process.exit(2); });

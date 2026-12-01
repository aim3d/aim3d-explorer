/* AIM-3D Explorer, static results explorer. BUILD v42 (2026-12-01)
   v3 release: the aggregate democracy index is gone; edges carry signs; the
   matrix follows an exported order; forecasts come from one neural
   forecaster; dynamics are what-if responses from that forecaster.
   The portal reads committed files only and computes no statistics. */
"use strict";

const BUILD = "v42";
const BUILD_DATE = "2026-12-01";

/* Panel ids are kept as before for the UI; data directories use the short
   names the v3 export writes. */
const PANELS = {
  century_factors: { dir: "century", name: "Century view", span: "1900–2023" },
  modern_factors:  { dir: "modern",  name: "Modern view",  span: "1970–2021" },
};
const DIR = (panel) => PANELS[panel].dir;

let GLOSSARY = null;
let TERM_INDEX = null;

const S = {
  panel: "century_factors",
  data: {},          // per-panel: manifest, nodes, edges, edgeMeta, ice, order, history
  countryIndex: {},  // per-panel, lazy
  view: "structure",
  egoNode: null,
  egoView: "table",
  edgeSort: { key: "score_median", dir: -1 },
  iceSource: null,   // effect curves: chosen source and target
  iceTarget: null,
  matrixSigned: true,
  // forecasts
  fcManifest: {},    // per-panel
  fcAccuracy: {},    // per-panel, lazy
  fcFiles: {},       // "panel/country_id" -> file
  fcCountry: null,   // country_id (number)
  fcNode: null,
  // country ties
  ties: {},          // per-panel file, lazy
  tiesCountry: null, // country id (string)
  // what-if
  whatif: {},        // per-panel file, lazy
  wiCountry: "all",  // country id (string) or "all"
  wiSource: null,
  wiDir: "rise",
  wiMode: "single",  // "single" (one variable, all its effects) or "multi" (up to three variables, one index)
  whatifMulti: {},   // per-panel file, lazy
  wmCountry: "all",
  wmTarget: null,
  wmPicks: [],       // [{id, dir}] with dir +1 or -1
  mapShown: true,    // the clickable country map, shared by every view that has one
};

const $ = (id) => document.getElementById(id);
const fmt = (x, d = 3) => (x === null || x === undefined || Number.isNaN(x)) ? "–" : Number(x).toFixed(d);
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const KIND_LABEL = {
  protected_observed: "Protected observed",
  reflective_factor: "Reflective factor",
  formative_composite: "Formative composite",
  singleton: "Singleton",
  indicator: "Indicator",
};
const KIND_ORDER = { protected_observed: 0, reflective_factor: 1, formative_composite: 2, singleton: 3, indicator: 4 };

/* Axis labels on the matrix: display names, shortened; full name and code on hover. */
const MATRIX_LABEL_MAX = 32;
const axisLabel = (n, id) => {
  const l = (n && n.label) || id;
  return l.length > MATRIX_LABEL_MAX ? l.slice(0, MATRIX_LABEL_MAX - 1) + "…" : l;
};

/* Text colour for a form code printed on a coloured cell. */
function cellTextColor(e, maxScore) {
  const t = Math.max(0.12, Math.min(1, e.score_median / maxScore));
  const a = isSignChanging(e) ? 0.3 + 0.55 * t : 0.15 + 0.85 * t;
  return a > 0.6 ? "#ffffff" : "#16233b";
}
const FORM_LABEL = { linear: "Linear", saturating: "Saturating", threshold: "Threshold", nonlinear: "Nonlinear", "sign-changing": "Sign-changing", mixed: "Mixed" };
const formName = (e) => FORM_LABEL[e.form] || e.form || "";
const formAgreementText = (e) => e.form_agreement ? ` (${String(e.form_agreement).replace("/", " of ")} models)` : "";

const STRUCTURAL_TIP =
  "Structural (source-only): this node is never modeled as a target. " +
  "Between-country variance dominates its within-country signal (low ICC), " +
  "so within-country dynamics cannot identify effects onto it.";

const WEAK_SIGN_TIP =
  "Weak sign: the effect rises over part of the source's range and falls over " +
  "another, so a firm color would overstate it. The effect curve is the full picture.";

/* Sign colours [decided by Professor Kuskova]: blue positive, red negative,
   shade by score; sign-changing edges in ochre, so they cannot be read as a
   pale blue (reviewer comment, November 2026). */
const SIGN = { pos: "#2456c4", neg: "#b3372e", weak: "#c08a2a" };
const SIGN_RGB = { pos: [36, 86, 196], neg: [179, 55, 46], weak: [192, 138, 42] };
const isSignChanging = (e) => e.form === "sign-changing" || (!e.form && e.weak_sign);
function signColor(e) {
  if (isSignChanging(e)) return SIGN.weak;
  return e.sign > 0 ? SIGN.pos : SIGN.neg;
}
function signCellColor(e, maxScore) {
  const t = Math.max(0.12, Math.min(1, e.score_median / maxScore));
  if (isSignChanging(e)) {
    const a = 0.3 + 0.55 * t;
    return `rgba(${SIGN_RGB.weak.join(",")},${a.toFixed(3)})`;
  }
  const base = e.sign > 0 ? SIGN_RGB.pos : SIGN_RGB.neg;
  const a = 0.15 + 0.85 * t;
  return `rgba(${base[0]},${base[1]},${base[2]},${a.toFixed(3)})`;
}

/* ─────────────────────── Data loading ───────────────────── */

async function loadPanel(panel) {
  await loadGlossary();
  if (S.data[panel]) return S.data[panel];
  $("loading").hidden = false;
  const base = `data/struct/${DIR(panel)}`;
  const [manifest, nodes, edgesFile, ice, order] = await Promise.all([
    fetchJSON(`${base}/manifest.json`),
    fetchJSON(`${base}/nodes.json`),
    fetchJSON(`${base}/edges.json`),
    fetchJSON(`${base}/ice.json`),
    fetchJSON(`${base}/matrix_order.json`),
  ]);
  /* Display order of the matrix: the theoretical order of the variables
     (display_order.json, from the theoretical model sheet). matrix_order.json
     keeps the modularity figures used on the Methods page. */
  let display = null;
  try {
    const r = await fetch(`${base}/display_order.json`);
    if (r.ok) display = await r.json();
  } catch (e) { /* falls back to the exported order */ }
  let labels = {};
  try {
    const r = await fetch(`data/labels/${DIR(panel)}.json`);
    if (r.ok) labels = await r.json();
  } catch (e) { /* optional */ }
  nodes.forEach((n) => { n.bundle_label = n.label; if (labels[n.id]) n.label = labels[n.id]; });
  const edges = Array.isArray(edgesFile) ? edgesFile : edgesFile.edges;
  const edgeMeta = Array.isArray(edgesFile) ? {} : edgesFile;
  S.data[panel] = { manifest, nodes, edges, edgeMeta, ice, order, display, history: null };
  $("loading").hidden = true;
  return S.data[panel];
}

/* history.json is large (6 MB); loaded only when a view needs it. */
async function loadHistory(panel) {
  const d = S.data[panel];
  if (d.history !== null) return d.history;
  try {
    const r = await fetch(`data/struct/${DIR(panel)}/history.json`);
    d.history = r.ok ? await r.json() : false;
  } catch (e) { d.history = false; }
  return d.history;
}

async function loadCountryIndex(panel) {
  if (S.countryIndex[panel]) return S.countryIndex[panel];
  const idx = await fetchJSON(`data/country_index_${DIR(panel)}.json`);
  S.countryIndex[panel] = idx;
  return idx;
}

async function loadForecastManifest(panel) {
  if (S.fcManifest[panel]) return S.fcManifest[panel];
  S.fcManifest[panel] = await fetchJSON(`data/fcst/${DIR(panel)}/manifest.json`);
  return S.fcManifest[panel];
}
async function loadAccuracy(panel) {
  if (S.fcAccuracy[panel]) return S.fcAccuracy[panel];
  try {
    const r = await fetch(`data/fcst/${DIR(panel)}/accuracy.json`);
    S.fcAccuracy[panel] = r.ok ? await r.json() : null;
  } catch (e) { S.fcAccuracy[panel] = null; }
  return S.fcAccuracy[panel];
}
/* One file per country, fetched only when selected (about 385 KB each). */
async function loadForecastFile(panel, entry) {
  const key = `${panel}/${entry.country_id}`;
  if (key in S.fcFiles) return S.fcFiles[key];
  try {
    const r = await fetch(`data/fcst/${DIR(panel)}/${entry.forecast_file}`);
    S.fcFiles[key] = r.ok ? await r.json() : null;
  } catch (e) { S.fcFiles[key] = null; }
  return S.fcFiles[key];
}

async function loadTies(panel) {
  if (panel in S.ties) return S.ties[panel];
  try {
    const r = await fetch(`data/ties/${DIR(panel)}/ties.json`);
    S.ties[panel] = r.ok ? await r.json() : null;
  } catch (e) { S.ties[panel] = null; }
  return S.ties[panel];
}

async function loadWhatIf(panel) {
  if (panel in S.whatif) return S.whatif[panel];
  try {
    const r = await fetch(`data/whatif/${DIR(panel)}/whatif.json`);
    S.whatif[panel] = r.ok ? await r.json() : null;
  } catch (e) { S.whatif[panel] = null; }
  return S.whatif[panel];
}

function orderedNodeIds(d) {
  // Row order: the theoretical order (display_order.json); otherwise the exported
  // order of record; otherwise kind grouping.
  const ro = (d.display && d.display.row_order) || ((d.order || {}).row_order || (d.order || {}).order);
  if (Array.isArray(ro) && ro.length === d.nodes.length) return ro.slice();
  return [...d.nodes]
    .sort((a, b) => (KIND_ORDER[a.kind] - KIND_ORDER[b.kind]) || a.id.localeCompare(b.id))
    .map((n) => n.id);
}
/* Node ids by display label, for selectors; the matrix keeps its own order. */
function alphaNodeIds(d) {
  const byId = nodeById(d);
  return d.nodes.map((n) => n.id).sort((a, b) =>
    (byId[a].label || a).localeCompare(byId[b].label || b, undefined, { sensitivity: "base" }));
}
function orderedColumnIds(d) {
  // Columns omit structural nodes: nothing is estimated into them.
  const co = (d.display && d.display.column_order) || (d.order || {}).column_order;
  if (Array.isArray(co) && co.length) return co.slice();
  const byId = nodeById(d);
  return orderedNodeIds(d).filter((id) => !isStructural(byId[id]));
}
/* The bands drawn on the matrix: theory groups when the display order is in
   use, modularity blocks otherwise. */
function matrixBands(d) {
  if (d.display && Array.isArray(d.display.groups)) return d.display.groups;
  if (d.order && Array.isArray(d.order.blocks)) return d.order.blocks.map((b, i) => ({ name: `block ${i + 1}`, nodes: b.nodes }));
  return [];
}
/* Index after which a band boundary falls, for a given axis order. */
function blockBoundaries(d, axisIds) {
  const set = new Set();
  const bands = matrixBands(d);
  if (!bands.length) return set;
  const pos = {}; axisIds.forEach((id, i) => (pos[id] = i));
  bands.forEach((b, i) => {
    const inAxis = b.nodes.filter((n) => n in pos);
    if (!inAxis.length) return;
    const acc = Math.max(...inAxis.map((n) => pos[n]));
    if (i < bands.length - 1 && acc < axisIds.length - 1) set.add(acc);
  });
  return set;
}
const groupOf = (d, id) => (d.display && d.display.group_of && d.display.group_of[id]) || null;

/* Carried from the v2 build: tooltips, glossary, charts, neighbourhood network. */
const NS = "http://www.w3.org/2000/svg";
async function fetchJSON(path) {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`Failed to load ${path} (${r.status})`);
  return r.json();
}

async function loadGlossary() {
  if (GLOSSARY) return GLOSSARY;
  try {
    GLOSSARY = await fetchJSON("data/glossary.json");
  } catch (e) {
    GLOSSARY = { groups: [] }; // glossary is optional; portal works without it
  }
  const idx = [];
  GLOSSARY.groups.forEach((g) => g.terms.forEach((t) =>
    (t.aliases || []).forEach((a) => idx.push([a, t.id]))));
  idx.sort((a, b) => b[0].length - a[0].length); // longest first
  TERM_INDEX = idx;
  return GLOSSARY;
}

function glossaryTerm(id) {
  if (!GLOSSARY) return null;
  for (const g of GLOSSARY.groups)
    for (const t of g.terms)
      if (t.id === id) return t;
  return null;
}

function annotateTerms(container) {
  if (!TERM_INDEX || !container || container.dataset.termified) return;
  container.dataset.termified = "1";
  const seen = new Set();
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) =>
      n.parentElement.closest(".term, script, style, a, button")
        ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    let text = node.nodeValue;
    for (const [alias, id] of TERM_INDEX) {
      if (seen.has(id)) continue;
      const isAcronym = alias === alias.toUpperCase();
      const pos = isAcronym ? text.indexOf(alias)
        : text.toLowerCase().indexOf(alias.toLowerCase());
      if (pos === -1) continue;
      const before = text.slice(0, pos);
      const match = text.slice(pos, pos + alias.length);
      const after = text.slice(pos + alias.length);
      const span = document.createElement("span");
      span.className = "term";
      span.dataset.term = id;
      span.textContent = match;
      const afterNode = document.createTextNode(after);
      node.nodeValue = before;
      node.parentNode.insertBefore(span, node.nextSibling);
      node.parentNode.insertBefore(afterNode, span.nextSibling);
      seen.add(id);
      break; // continue scanning in afterNode on later iterations
    }
  }
}

function annotateView(viewId) {
  const view = document.getElementById(viewId);
  if (!view) return;
  view.querySelectorAll(".view-lede, .footnote, .block-title, .methods-card p, .methods-card li").forEach((el) => {
    delete el.dataset.termified; // footnotes are rewritten per render
    annotateTerms(el);
  });
}

function nodeById(d) {
  const m = {};
  d.nodes.forEach((n) => (m[n.id] = n));
  return m;
}

function isStructural(n) { return n.role !== "dynamic"; }

function el(tag, attrs = {}, text) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

function linScale(dmin, dmax, rmin, rmax) {
  const span = dmax - dmin || 1;
  const f = (x) => rmin + ((x - dmin) / span) * (rmax - rmin);
  f.ticks = (n) => {
    const step = niceStep(span / n);
    const start = Math.ceil(dmin / step) * step;
    const out = [];
    for (let v = start; v <= dmax + 1e-9; v += step) out.push(+v.toFixed(10));
    return out;
  };
  return f;
}

function niceStep(raw) {
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const r = raw / mag;
  return (r >= 5 ? 10 : r >= 2 ? 5 : r >= 1 ? 2 : 1) * mag;
}

function chartFrame(svg, opts) {
  svg.innerHTML = "";
  const W = svg.clientWidth || 760;
  const H = svg.clientHeight || 340;
  const m = Object.assign({ top: 16, right: 18, bottom: 42, left: 56 }, opts.margin || {});
  const x = linScale(opts.xmin, opts.xmax, m.left, W - m.right);
  const y = linScale(opts.ymin, opts.ymax, H - m.bottom, m.top);
  const g = el("g");
  svg.appendChild(g);

  // gridlines + ticks
  (opts.yticks || y.ticks(5)).forEach((t) => {
    g.appendChild(el("line", { x1: m.left, x2: W - m.right, y1: y(t), y2: y(t), stroke: "#eceef2" }));
    g.appendChild(el("text", { x: m.left - 8, y: y(t) + 4, "text-anchor": "end", "font-size": 11, fill: "#6b7486", "font-family": "IBM Plex Mono, monospace" }, fmtTick(t)));
  });
  (opts.xticks || x.ticks(7)).forEach((t) => {
    g.appendChild(el("line", { x1: x(t), x2: x(t), y1: H - m.bottom, y2: H - m.bottom + 4, stroke: "#6b7486" }));
    g.appendChild(el("text", { x: x(t), y: H - m.bottom + 18, "text-anchor": "middle", "font-size": 11, fill: "#6b7486", "font-family": "IBM Plex Mono, monospace" }, fmtTick(t)));
  });
  g.appendChild(el("line", { x1: m.left, x2: W - m.right, y1: H - m.bottom, y2: H - m.bottom, stroke: "#2a3342" }));
  g.appendChild(el("line", { x1: m.left, x2: m.left, y1: m.top, y2: H - m.bottom, stroke: "#2a3342" }));

  /* Axis titles are cut to the length of their axis (about 6.6 px per
     character at 12 px) so a long variable name cannot run off the chart;
     the full title stays available as a hover title. */
  if (opts.xlabel) {
    const t = el("text", { x: (m.left + W - m.right) / 2, y: H - 6, "text-anchor": "middle", "font-size": 12, fill: "#2a3342" }, fitLabel(opts.xlabel, W - m.left - m.right));
    t.appendChild(el("title", {}, opts.xlabel));
    svg.appendChild(t);
  }
  if (opts.ylabel) {
    const cy = (m.top + H - m.bottom) / 2;
    const t = el("text", { x: 14, y: cy, "text-anchor": "middle", "font-size": 12, fill: "#2a3342", transform: `rotate(-90 14 ${cy})` }, fitLabel(opts.ylabel, H - m.top - m.bottom));
    t.appendChild(el("title", {}, opts.ylabel));
    svg.appendChild(t);
  }
  return { svg, x, y, W, H, m };
}
function fitLabel(text, px, perChar = 6.6) {
  const max = Math.max(8, Math.floor(px / perChar));
  return text.length > max ? text.slice(0, max - 1).trimEnd() + "…" : text;
}

function fmtTick(t) {
  if (Math.abs(t) >= 1000) return String(Math.round(t));
  return String(+t.toFixed(3));
}

function pathFrom(pts, x, y) {
  return pts.map((p, i) => `${i ? "L" : "M"}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join("");
}

function addLine(f, pts, stroke, opts = {}) {
  f.svg.appendChild(el("path", Object.assign({
    d: pathFrom(pts, f.x, f.y), fill: "none", stroke, "stroke-width": opts.width || 2,
  }, opts.dash ? { "stroke-dasharray": opts.dash } : {}, opts.opacity ? { opacity: opts.opacity } : {})));
}

function addBand(f, xs, lo, hi, fill, opacity) {
  const up = xs.map((xv, i) => [xv, hi[i]]);
  const dn = xs.map((xv, i) => [xv, lo[i]]).reverse();
  const d = pathFrom(up, f.x, f.y) + pathFrom(dn, f.x, f.y).replace(/^M/, "L") + "Z";
  f.svg.appendChild(el("path", { d, fill, opacity: opacity || 0.25, stroke: "none" }));
}

function divergingColor(v) {
  const t = Math.max(-1, Math.min(1, v));
  if (t >= 0) {
    const a = t;
    return `rgb(${Math.round(255 - a * (255 - 36))},${Math.round(255 - a * (255 - 86))},${Math.round(255 - a * (255 - 196))})`;
  }
  const a = -t;
  return `rgb(${Math.round(255 - a * (255 - 179))},${Math.round(255 - a * (255 - 55))},${Math.round(255 - a * (255 - 46))})`;
}

function bluescale(v) {
  const a = Math.max(0, Math.min(1, v));
  return `rgb(${Math.round(255 - a * (255 - 23))},${Math.round(255 - a * (255 - 58))},${Math.round(255 - a * (255 - 133))})`;
}

function ensureTooltipEl() {
  let t = document.getElementById("tooltip");
  if (!t) {
    t = document.createElement("div");
    t.id = "tooltip";
    t.className = "tooltip";
    t.hidden = true;
    document.body.appendChild(t);
  }
  return t;
}

/* A thumbnail of the fitted effect curve for a cell or table row that carries
   data-curve="source->target". Drawn from ice.json: the three regime curves
   of an edge share one shape, so the middle tercile stands for the edge. */
function curveThumb(key) {
  const d = S.data[S.panel];
  const rec = d && d.ice && d.ice[key];
  if (!rec) return "";
  const c = rec.mid || rec.low || rec.high;
  if (!c || !c.grid) return "";
  const pts = c.grid.map((g, i) => [g, c.delta[i]]).filter((q) => q[1] !== null && q[1] !== undefined);
  if (pts.length < 2) return "";
  const W = 160, H = 64, m = 6;
  const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
  const xmin = Math.min(...xs), xmax = Math.max(...xs);
  let ymin = Math.min(0, ...ys), ymax = Math.max(0, ...ys);
  if (ymax - ymin < 1e-9) { ymin -= 0.01; ymax += 0.01; }
  const X = (v) => m + (v - xmin) / (xmax - xmin || 1) * (W - 2 * m);
  const Y = (v) => H - m - (v - ymin) / (ymax - ymin) * (H - 2 * m);
  const path = pts.map((q, i) => `${i ? "L" : "M"}${X(q[0]).toFixed(1)},${Y(q[1]).toFixed(1)}`).join("");
  const e = d.edges.find((x) => `${x.source}->${x.target}` === key);
  const stroke = e ? signColor(e) : "#16233b";
  return `<svg class="tip-curve" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">` +
    `<line x1="${m}" x2="${W - m}" y1="${Y(0).toFixed(1)}" y2="${Y(0).toFixed(1)}" stroke="#c3c8d2" stroke-dasharray="3 3"/>` +
    `<path d="${path}" fill="none" stroke="${stroke}" stroke-width="2"/></svg>` +
    `<span class="tip-curve-cap">effect curve: source value (x) against effect on target (y)</span>`;
}

function attachMatrixTooltip(wrap) {
  const tip = ensureTooltipEl();
  const show = (target, ev) => {
    const raw = target.dataset.tip;
    const [head, rest] = raw.split("\u0001");
    tip.innerHTML = (rest !== undefined
      ? `${esc(head)}<span class="tip-id">${esc(rest)}</span>`
      : esc(head)) + (target.dataset.curve ? curveThumb(target.dataset.curve) : "");
    tip.hidden = false;
    move(ev);
  };
  const move = (ev) => {
    const pad = 14;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    let x = ev.clientX + pad, y = ev.clientY + pad;
    if (x + w > window.innerWidth - 8) x = ev.clientX - w - pad;
    if (y + h > window.innerHeight - 8) y = ev.clientY - h - pad;
    tip.style.left = x + "px";
    tip.style.top = y + "px";
  };
  wrap.addEventListener("mouseover", (ev) => {
    const t = ev.target.closest("[data-tip]");
    if (t) show(t, ev);
  });
  wrap.addEventListener("mousemove", (ev) => {
    if (!tip.hidden) move(ev);
  });
  wrap.addEventListener("mouseout", (ev) => {
    if (!ev.relatedTarget || !ev.relatedTarget.closest || !ev.relatedTarget.closest("[data-tip]")) tip.hidden = true;
  });
  wrap.addEventListener("mouseleave", () => { tip.hidden = true; });
}

function attachTermTooltips() {
  const tip = ensureTooltipEl();
  document.body.addEventListener("mouseover", (ev) => {
    const t = ev.target.closest("[data-term]");
    if (!t) return;
    const g = glossaryTerm(t.dataset.term);
    if (!g) return;
    tip.innerHTML = `<strong>${esc(g.term)}</strong><br>${esc(g.short)}`;
    tip.hidden = false;
    const pad = 14;
    let x = ev.clientX + pad, y = ev.clientY + pad;
    if (x + tip.offsetWidth > window.innerWidth - 8) x = ev.clientX - tip.offsetWidth - pad;
    if (y + tip.offsetHeight > window.innerHeight - 8) y = ev.clientY - tip.offsetHeight - pad;
    tip.style.left = x + "px";
    tip.style.top = y + "px";
  });
  document.body.addEventListener("mouseout", (ev) => {
    if (ev.target.closest && ev.target.closest("[data-term]")) tip.hidden = true;
  });
}

function renderGuide() {
  const body = $("guide-body");
  if (!GLOSSARY || !GLOSSARY.groups.length) {
    body.innerHTML = '<p class="footnote">Guide unavailable.</p>';
    return;
  }
  body.innerHTML = GLOSSARY.groups.map((g) =>
    `<div class="guide-group"><h3>${esc(g.title)}</h3>` +
    g.terms.map((t) =>
      `<div class="guide-entry" id="guide-${esc(t.id)}"><h4>${esc(t.term)}</h4><p>${esc(t.long)}</p></div>`
    ).join("") + `</div>`
  ).join("");
}


function buildEgoGraph(d, focusId, includeMajority) {
  const edges = d.edges.filter((e) => e.consensus || includeMajority);
  const inc = edges.filter((e) => e.target === focusId);
  const out = edges.filter((e) => e.source === focusId);
  const nbrs = new Set([...inc.map((e) => e.source), ...out.map((e) => e.target)]);
  const all = new Set([focusId, ...nbrs]);
  const among = edges.filter((e) =>
    all.has(e.source) && all.has(e.target) &&
    e.source !== focusId && e.target !== focusId);
  return { inc, out, nbrs: [...nbrs], among };
}

function drawEgoNetwork(host, d, focusId) {
  const byId = nodeById(d);
  /* The network mirrors the table's edge set — every retained edge for this
     node — rather than following the matrix's consensus filter, so the two
     views of the same panel never disagree. Majority-only edges are drawn
     grey instead of being hidden. */
  const g = buildEgoGraph(d, focusId, true);
  const focus = byId[focusId];

  if (!g.nbrs.length) {
    host.innerHTML = `<p class="footnote">No retained edges for this node.</p>`;
    return;
  }

  const ids = [focusId, ...g.nbrs];
  const idx = {};
  ids.forEach((id, i) => (idx[id] = i));
  const n = ids.length;
  const egoEdges = [...g.inc, ...g.out];
  const allEdges = [...egoEdges, ...g.among];

  // ── Graph-theoretic distances (undirected BFS) ──────────────────────
  const adj = ids.map(() => []);
  allEdges.forEach((e) => {
    const a = idx[e.source], b = idx[e.target];
    if (a === undefined || b === undefined || a === b) return;
    if (!adj[a].includes(b)) adj[a].push(b);
    if (!adj[b].includes(a)) adj[b].push(a);
  });
  const D = ids.map((_, s) => {
    const dist = new Array(n).fill(Infinity);
    dist[s] = 0;
    const q = [s];
    for (let h = 0; h < q.length; h++) {
      for (const v of adj[q[h]]) {
        if (dist[v] === Infinity) { dist[v] = dist[q[h]] + 1; q.push(v); }
      }
    }
    return dist.map((x) => (x === Infinity ? 3 : x));   // disconnected fallback
  });

  // ── Stress majorization (SMACOF), the Kamada–Kawai objective ────────
  // Deterministic: circular seed, fixed iteration count. Small graphs
  // (n <= ~25 here), so cost is negligible.
  const L = 130;                                  // target unit edge length
  let X = ids.map((_, i) => {
    const a = (2 * Math.PI * i) / n;
    return [L * Math.cos(a), L * Math.sin(a)];
  });
  const w = D.map((row) => row.map((dij) => (dij > 0 ? 1 / (dij * dij) : 0)));
  for (let it = 0; it < 300; it++) {
    const Y = X.map((p) => p.slice());
    for (let i = 0; i < n; i++) {
      let sx = 0, sy = 0, sw = 0;
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const dx = X[i][0] - X[j][0], dy = X[i][1] - X[j][1];
        const dist = Math.hypot(dx, dy) || 1e-6;
        const target = L * D[i][j];
        sx += w[i][j] * (X[j][0] + (target * dx) / dist);
        sy += w[i][j] * (X[j][1] + (target * dy) / dist);
        sw += w[i][j];
      }
      if (sw > 0) { Y[i][0] = sx / sw; Y[i][1] = sy / sw; }
    }
    X = Y;
  }

  // ── Fit to the viewBox, leaving room for labels ─────────────────────
  const W = 860, H = 620;
  const PAD = { x: 132, y: 46 };
  const xs = X.map((p) => p[0]), ys = X.map((p) => p[1]);
  const spanX = Math.max(...xs) - Math.min(...xs) || 1;
  const spanY = Math.max(...ys) - Math.min(...ys) || 1;
  const scale = Math.min((W - 2 * PAD.x) / spanX, (H - 2 * PAD.y) / spanY);
  const midX = (Math.max(...xs) + Math.min(...xs)) / 2;
  const midY = (Math.max(...ys) + Math.min(...ys)) / 2;
  const pos = {};
  ids.forEach((id, i) => {
    pos[id] = {
      x: W / 2 + (X[i][0] - midX) * scale,
      y: H / 2 + (X[i][1] - midY) * scale,
    };
  });
  const cxAll = W / 2;

  const maxScore = Math.max(...allEdges.map((e) => e.score_median), 1e-9);
  const NR = 6, FR = 10;

  const svg = el("svg", {
    viewBox: `0 0 ${W} ${H}`, class: "ego-net",
    role: "img", "aria-label": `Network around ${focus ? focus.label : focusId}`,
  });

  const defs = el("defs");
  [["arrow-pos", SIGN.pos], ["arrow-neg", SIGN.neg], ["arrow-weak", SIGN.weak]]
    .forEach(([id, color]) => {
      const m = el("marker", {
        id, viewBox: "0 0 10 10", refX: 9, refY: 5,
        markerWidth: 6, markerHeight: 6, orient: "auto-start-reverse",
      });
      m.appendChild(el("path", { d: "M0,1 L10,5 L0,9 z", fill: color }));
      defs.appendChild(m);
    });
  svg.appendChild(defs);

  const tipFor = (e) => edgeTip(e, byId);
  const radiusOf = (id) => (id === focusId ? FR : NR);

  // Reciprocal pairs get a slight bow so both directions stay visible.
  const pairKey = (a, b) => [a, b].sort().join("|");
  const pairCount = {};
  allEdges.forEach((e) => {
    const k = pairKey(e.source, e.target);
    pairCount[k] = (pairCount[k] || 0) + 1;
  });

  const edgesG = el("g");
  allEdges.forEach((e) => {
    const a = pos[e.source], b = pos[e.target];
    if (!a || !b) return;
    const st = edgeStyle(e, maxScore);
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len;
    const sx = a.x + ux * (radiusOf(e.source) + 1);
    const sy = a.y + uy * (radiusOf(e.source) + 1);
    const ex = b.x - ux * (radiusOf(e.target) + 5);
    const ey = b.y - uy * (radiusOf(e.target) + 5);
    const isEgo = e.source === focusId || e.target === focusId;
    const baseOp = isEgo ? Math.min(1, st.opacity + 0.15) : st.opacity * 0.5;
    const attrs = {
      fill: "none", stroke: st.stroke,
      "stroke-width": isEgo ? st.width : st.width * 0.8,
      opacity: baseOp, "marker-end": `url(#${st.marker})`,
      "data-tip": tipFor(e), class: "ego-edge-line",
      "data-s": e.source, "data-t": e.target, "data-op": baseOp.toFixed(3),
      ...(st.dash ? { "stroke-dasharray": st.dash } : {}),
    };
    if (pairCount[pairKey(e.source, e.target)] > 1) {
      // bow perpendicular to the segment, direction fixed by node order
      const sign = e.source < e.target ? 1 : -1;
      const bow = Math.min(26, len * 0.14) * sign;
      const mx = (sx + ex) / 2 - uy * bow, my = (sy + ey) / 2 + ux * bow;
      attrs.d = `M${sx.toFixed(1)},${sy.toFixed(1)} Q${mx.toFixed(1)},${my.toFixed(1)} ${ex.toFixed(1)},${ey.toFixed(1)}`;
      edgesG.appendChild(el("path", attrs));
    } else {
      attrs.d = `M${sx.toFixed(1)},${sy.toFixed(1)} L${ex.toFixed(1)},${ey.toFixed(1)}`;
      edgesG.appendChild(el("path", attrs));
    }
  });
  svg.appendChild(edgesG);

  // ── Nodes and labels ────────────────────────────────────────────────
  const nodesG = el("g");
  ids.forEach((id) => {
    const nd = byId[id], p = pos[id];
    const isFocus = id === focusId;
    const structural = nd && isStructural(nd);
    nodesG.appendChild(el("circle", {
      cx: p.x.toFixed(1), cy: p.y.toFixed(1), r: radiusOf(id),
      fill: isFocus ? "#16233b" : (structural ? "#eef0f3" : "#ffffff"),
      stroke: isFocus ? "#16233b" : (structural ? "#8a93a5" : "#2456c4"),
      "stroke-width": isFocus ? 2 : 1.8,
      class: isFocus ? "" : "ego-net-node",
      ...(isFocus ? {} : { "data-node": id }),
      "data-tip": `${nd ? nd.label : id}\u0001${id}${structural ? "\n" + STRUCTURAL_TIP : ""}`,
    }));
  });

  // Labels: side chosen by position, white halo so overlaps stay legible.
  ids.forEach((id) => {
    const nd = byId[id], p = pos[id];
    const isFocus = id === focusId;
    const right = p.x >= cxAll;
    const raw = nd ? nd.label : id;
    const label = raw.length > 26 ? raw.slice(0, 25) + "…" : raw;
    const off = radiusOf(id) + 7;
    nodesG.appendChild(el("text", {
      x: (p.x + (right ? off : -off)).toFixed(1),
      y: (p.y + 3.8).toFixed(1),
      "text-anchor": right ? "start" : "end",
      "font-size": isFocus ? 12.5 : 11,
      "font-weight": isFocus ? 600 : 400,
      fill: isFocus ? "#16233b" : "#2a3342",
      "font-family": "IBM Plex Sans, sans-serif",
      stroke: "#fbfbf9", "stroke-width": 3.5, "paint-order": "stroke fill",
      class: isFocus ? "" : "ego-net-label",
      ...(isFocus ? {} : { "data-node": id }),
      "data-tip": `${raw}\u0001${id}`,
    }, label));
  });
  svg.appendChild(nodesG);

  host.innerHTML = "";
  host.appendChild(svg);

  const legend = document.createElement("div");
  legend.className = "chart-legend";
  legend.innerHTML =
    `<span class="key"><span class="key-line" style="border-color:${SIGN.pos}"></span>positive</span>` +
    `<span class="key"><span class="key-line" style="border-color:${SIGN.neg}"></span>negative</span>` +
    `<span class="key"><span class="key-line" style="border-color:${SIGN.weak}"></span>changes direction</span>` +
    `<span class="key"><span class="key-line dashed" style="border-color:#6b7486"></span>majority only (2 of 3 seeds)</span>` +
    `<span class="key"><span class="key-band" style="background:#eef0f3;border:1px solid #8a93a5"></span>structural (source-only)</span>` +
    `<span class="key">${g.nbrs.length} neighbours · ${egoEdges.length} edges to focus · ${g.among.length} among neighbours</span>`;
  host.appendChild(legend);

  const note = document.createElement("p");
  note.className = "footnote";
  note.textContent =
    "Layout is by stress majorization on graph distances (Kamada–Kawai objective): " +
    "densely connected variables are placed near one another, so clusters are structural, " +
    "not decorative. Positions are deterministic: the same node always lays out the same way. " +
    "Thickness and opacity encode the causal score; arrows show direction. " +
    "The focus node's own edges are drawn more strongly than edges among its neighbours. " +
    "Hover any node to isolate its edges; click a neighbour to centre the network on it.";
  host.appendChild(note);

  attachMatrixTooltip(host);
  host.querySelectorAll("[data-node]").forEach((nEl) =>
    nEl.addEventListener("click", () => { S.egoNode = nEl.dataset.node; renderStructure(); }));

  /* Hover isolation. Dense neighbourhoods cross a lot however they are laid
     out, so hovering a node fades everything not incident to it. */
  const edgeEls = [...svg.querySelectorAll("path[data-s]")];
  const nodeEls = [...svg.querySelectorAll("circle[data-tip]")];
  const labelEls = [...svg.querySelectorAll("text[data-tip]")];
  const posOf = {};
  ids.forEach((id) => (posOf[id] = true));

  const isolate = (id) => {
    const keep = new Set([id]);
    edgeEls.forEach((p) => {
      const on = p.dataset.s === id || p.dataset.t === id;
      p.setAttribute("opacity", on ? 1 : 0.06);
      p.setAttribute("stroke-width",
        String(parseFloat(p.getAttribute("stroke-width")) || 1));
      if (on) { keep.add(p.dataset.s); keep.add(p.dataset.t); }
    });
    nodeEls.forEach((c) => {
      const cid = c.dataset.node || focusId;
      c.setAttribute("opacity", keep.has(cid) ? 1 : 0.25);
    });
    labelEls.forEach((t) => {
      const tid = t.dataset.node || focusId;
      t.setAttribute("opacity", keep.has(tid) ? 1 : 0.2);
    });
  };
  const clearIsolate = () => {
    edgeEls.forEach((p) => p.setAttribute("opacity", p.dataset.op));
    nodeEls.forEach((c) => c.setAttribute("opacity", 1));
    labelEls.forEach((t) => t.setAttribute("opacity", 1));
  };
  [...nodeEls, ...labelEls].forEach((elm) => {
    const id = elm.dataset.node || focusId;
    elm.addEventListener("mouseenter", () => isolate(id));
    elm.addEventListener("mouseleave", clearIsolate);
  });
}

function renderEgo() {
  const panelEl = $("ego-panel");
  if (!S.egoNode) { panelEl.hidden = true; return; }
  const d = S.data[S.panel];
  const byId = nodeById(d);
  const n = byId[S.egoNode];
  if (!n) { panelEl.hidden = true; return; }

  const inc = d.edges.filter((e) => e.target === n.id).sort((a, b) => b.score_median - a.score_median);
  const out = d.edges.filter((e) => e.source === n.id).sort((a, b) => b.score_median - a.score_median);

  const edgeRow = (e, other) => {
    const o = byId[other];
    const badges =
      (e.weak_sign ? `<span class="badge badge-weak" title="${esc(WEAK_SIGN_TIP)}">weak</span>` :
        (e.sign > 0 ? '<span class="badge badge-pos">+</span>' : '<span class="badge badge-neg">−</span>')) +
      " " + (e.consensus ? '<span class="badge badge-consensus">3/3</span>' : `<span class="badge badge-majority">${esc(e.retention)}</span>`);
    return `<div class="ego-edge"><span title="${esc(other)}">${esc(o ? o.label : other)}</span><span>${badges} <span class="mono">${fmt(e.score_median, 4)}</span></span></div>`;
  };

  const members = n.members && n.members.length
    ? `<div class="ego-meta">Members: <span class="mono">${n.members.map(esc).join(" · ")}</span></div>` : "";
  const structuralNote = isStructural(n)
    ? `<div class="ego-meta"><span class="badge badge-structural">structural · source-only</span> ${esc(STRUCTURAL_TIP)}</div>` : "";

  const isNet = S.egoView === "network";
  panelEl.innerHTML =
    `<div class="ego-head">` +
      `<div><h3>${esc(n.label)}</h3>` +
      `<span class="ego-id">${esc(n.id)} · ${esc(KIND_LABEL[n.kind] || n.kind)} · ICC ${fmt(n.icc, 3)}</span></div>` +
      `<div class="ego-actions">` +
        `<span class="seg-toggle" role="group" aria-label="Neighbourhood view">` +
          `<button class="seg${isNet ? "" : " on"}" id="ego-view-table" aria-pressed="${!isNet}">Table</button>` +
          `<button class="seg${isNet ? " on" : ""}" id="ego-view-network" aria-pressed="${isNet}">Network</button>` +
        `</span>` +
        `<button class="btn-quiet" id="ego-close">Close</button>` +
      `</div>` +
    `</div>` +
    members + structuralNote +
    (isNet
      ? `<div class="ego-net-host" id="ego-net-host"></div>`
      : `<div class="ego-cols">` +
        `<div><h4>Incoming (${inc.length})</h4>${inc.map((e) => edgeRow(e, e.source)).join("") || '<div class="ego-meta">None in retained set.</div>'}</div>` +
        `<div><h4>Outgoing (${out.length})</h4>${out.map((e) => edgeRow(e, e.target)).join("") || '<div class="ego-meta">None in retained set.</div>'}</div>` +
        `</div>`);
  panelEl.hidden = false;

  if (isNet) drawEgoNetwork($("ego-net-host"), d, n.id);

  $("ego-close").addEventListener("click", () => { S.egoNode = null; renderStructure(); });
  $("ego-view-table").addEventListener("click", () => { S.egoView = "table"; renderEgo(); });
  $("ego-view-network").addEventListener("click", () => { S.egoView = "network"; renderEgo(); });
}

/* ─────────────────────── View: Structure ────────────────── */

function edgeTip(e, byId) {
  const s = byId[e.source], t = byId[e.target];
  const dir = isSignChanging(e) ? "changes direction across the source's range" : (e.sign > 0 ? "positive" : "negative");
  return `${s ? s.label : e.source} → ${t ? t.label : e.target}\u0001` +
    `${e.source} → ${e.target}\n` +
    (e.form ? `${formName(e)}${formAgreementText(e)} · ` : "") + `${dir}\n` +
    `causal score ${fmt(e.score_median, 4)} [${fmt(e.score_min, 4)}–${fmt(e.score_max, 4)}] · sign strength ${fmt(e.sign_strength, 2)}` +
    `\nkept in ${e.retention} fits${e.consensus ? " (consensus)" : ""}`;
}

function renderStructure() {
  const d = S.data[S.panel];
  const byId = nodeById(d);
  const ids = orderedNodeIds(d);        // rows: every node
  const cols = orderedColumnIds(d);     // columns: receivers only
  const showMajority = $("matrix-majority").checked;
  const edges = d.edges.filter((e) => e.consensus || showMajority);
  const maxScore = Math.max(...d.edges.map((e) => e.score_median));
  const eMap = {};
  edges.forEach((e) => (eMap[`${e.source}->${e.target}`] = e));
  const rowB = blockBoundaries(d, ids);
  const colB = blockBoundaries(d, cols);

  const fl = (d.edgeMeta && d.edgeMeta.form_legend) || [];
  $("matrix-legend").innerHTML =
    `<span><span class="swatch" style="background:${SIGN.pos}"></span>positive</span>` +
    `<span><span class="swatch" style="background:${SIGN.neg}"></span>negative</span>` +
    `<span><span class="swatch" style="background:${SIGN.weak}"></span>changes direction</span>` +
    `<span>darker = stronger</span>` +
    (fl.length ? `<span class="legend-sep"></span>` + fl.map((x) => `<span><span class="fcode-key">${esc(x.code)}</span>${esc(x.label || x.form)}</span>`).join("") : "");

  const tbl = document.createElement("table");
  tbl.className = "matrix";
  const thead = document.createElement("thead");
  let hr = "<tr><th></th>";
  cols.forEach((id, j) => {
    const n = byId[id];
    const cls = (S.egoNode === id ? "is-selected " : "") + (colB.has(j) ? "blk-r" : "");
    const grp = groupOf(d, id);
    const tip = `${n.label}\u0001${id}${grp ? "\n" + grp : ""}${isStructural(n) ? "\n" + STRUCTURAL_TIP : ""}`;
    hr += `<th class="${cls}"><button data-node="${esc(id)}" data-tip="${esc(tip)}">${esc(axisLabel(n, id))}</button></th>`;
  });
  thead.innerHTML = hr + "</tr>";
  tbl.appendChild(thead);

  const tbody = document.createElement("tbody");
  ids.forEach((src, i) => {
    const tr = document.createElement("tr");
    if (rowB.has(i)) tr.className = "blk-b";
    const sn = byId[src];
    const selCls = S.egoNode === src ? ' class="is-selected"' : "";
    const structRow = isStructural(sn) ? " (source only)" : "";
    const sgrp = groupOf(d, src);
    let row = `<th${selCls}><button data-node="${esc(src)}" data-tip="${esc(sn.label + structRow + "\u0001" + src + (sgrp ? "\n" + sgrp : "") + (isStructural(sn) ? "\n" + STRUCTURAL_TIP : ""))}">${esc(axisLabel(sn, src))}</button></th>`;
    cols.forEach((tgt, j) => {
      const bcls = colB.has(j) ? " blk-r" : "";
      if (src === tgt) { row += `<td class="diag${bcls}"></td>`; return; }
      const e = eMap[`${src}->${tgt}`];
      if (!e) { row += `<td class="${bcls.trim()}"></td>`; return; }
      const col = signCellColor(e, maxScore);
      const op = e.consensus ? 1 : 0.45;
      const code = e.form_code ? `<span class="fcode" style="color:${cellTextColor(e, maxScore)}">${esc(e.form_code)}</span>` : "";
      row += `<td class="${bcls.trim()}" style="background:${col};opacity:${op}" data-tip="${esc(edgeTip(e, byId))}" data-curve="${esc(src)}->${esc(tgt)}">${code}</td>`;
    });
    tr.innerHTML = row;
    tbody.appendChild(tr);
  });
  tbl.appendChild(tbody);

  const wrap = $("matrix-wrap");
  wrap.innerHTML = "";
  wrap.appendChild(tbl);
  tbl.querySelectorAll("button[data-node]").forEach((b) =>
    b.addEventListener("click", () => { S.egoNode = b.dataset.node; renderStructure(); }));
  attachMatrixTooltip(wrap);

  const keyText = fl.length
    ? fl.map((x) => `${x.code} ${(x.label || x.form).toLowerCase()}`).join(", ")
    : "L linear, ST saturating, T threshold, N nonlinear, SC sign-changing, M mixed";
  const bands = matrixBands(d);
  const bandNames = [];
  bands.forEach((b) => { if (!bandNames.includes(b.name)) bandNames.push(b.name); });
  const orderText = d.display
    ? `Variables are in theoretical order, from the sixteen democracy indices at the top left outward: ${bandNames.map((n) => n.toLowerCase()).join(", ")}. The lines mark these groups. `
    : "Variables are arranged so that ones with strong links sit next to each other. ";
  $("matrix-order-note").textContent =
    "Rows are sources, columns are targets. Blue is a positive effect, red a negative one; darker means stronger. " +
    `The letter in each cell is the shape of the relationship: ${keyText}. ` +
    "Ochre cells (SC) change direction across the source's range; the effect curve shows where. " +
    orderText +
    "Hover a cell to see the effect curve; click a row or column name to see that variable's neighbourhood.";

  renderEgo();
}

/* Edge style used by the neighbourhood network. */
function edgeStyle(e, maxScore) {
  const t = maxScore ? e.score_median / maxScore : 0;
  const stroke = signColor(e);
  return {
    stroke,
    width: 1 + 2.6 * Math.sqrt(t),
    opacity: (0.3 + 0.6 * Math.sqrt(t)) * (e.consensus ? 1 : 0.6),
    marker: isSignChanging(e) ? "arrow-weak" : (e.sign > 0 ? "arrow-pos" : "arrow-neg"),
    dash: e.consensus ? null : "5 4",
  };
}

/* ───────────────────────── View: Edges ──────────────────── */

const EDGE_COLS = [
  { key: "source", label: "Source" },
  { key: "target", label: "Target" },
  { key: "sign", label: "Sign" },
  { key: "form_code", label: "Form" },
  { key: "score_median", label: "Causal score" },
  { key: "sign_strength", label: "Sign strength" },
  { key: "retention", label: "Fits" },
];

/* Source and target menus for the Edges table, alphabetical by label; each
   lists only nodes that play that role in at least one retained edge. */
function populateEdgeSelects() {
  const d = S.data[S.panel];
  const byId = nodeById(d);
  const disp = (id) => (byId[id] ? byId[id].label : id);
  const cmp = (x, y) => disp(x).localeCompare(disp(y), undefined, { sensitivity: "base" });
  [["edges-source", "source"], ["edges-target", "target"]].forEach(([elId, role]) => {
    const sel = $(elId);
    if (sel.dataset.panel === S.panel) return;
    const ids = [...new Set(d.edges.map((e) => e[role]))].sort(cmp);
    sel.innerHTML = `<option value="all">All</option>` + ids.map((id) => `<option value="${esc(id)}">${esc(disp(id))}</option>`).join("");
    sel.dataset.panel = S.panel;
  });
}

function renderEdges() {
  const d = S.data[S.panel];
  const byId = nodeById(d);
  const consOnly = $("edges-consensus-only").checked;
  const srcFilter = $("edges-source").value;
  const tgtFilter = $("edges-target").value;
  const signFilter = $("edges-sign").value;
  const formFilter = $("edges-form").value;
  const q = $("edges-search").value.trim().toLowerCase();

  let rows = d.edges.filter((e) => !consOnly || e.consensus);
  if (srcFilter !== "all") rows = rows.filter((e) => e.source === srcFilter);
  if (tgtFilter !== "all") rows = rows.filter((e) => e.target === tgtFilter);
  if (signFilter === "pos") rows = rows.filter((e) => e.sign > 0 && !isSignChanging(e));
  else if (signFilter === "neg") rows = rows.filter((e) => e.sign < 0 && !isSignChanging(e));
  else if (signFilter === "weak") rows = rows.filter((e) => isSignChanging(e));
  if (formFilter !== "all") rows = rows.filter((e) => e.form === formFilter);
  if (q) {
    rows = rows.filter((e) => {
      const s = byId[e.source], t = byId[e.target];
      return [e.source, e.target, s && s.label, t && t.label].join(" ").toLowerCase().includes(q);
    });
  }
  const { key, dir } = S.edgeSort;
  rows = [...rows].sort((a, b) => {
    const av = a[key], bv = b[key];
    if (typeof av === "number") return (av - bv) * dir;
    return String(av).localeCompare(String(bv)) * dir;
  });

  $("edges-count").textContent = `${rows.length} edges shown`;
  const tbl = $("edges-table");
  let html = "<thead><tr>";
  EDGE_COLS.forEach((c) => {
    const sk = c.sortKey || c.key;
    const mark = key === sk ? `<span class="sort-mark">${dir === 1 ? "▲" : "▼"}</span>` : "";
    html += `<th data-sort="${sk}">${c.label} ${mark}</th>`;
  });
  html += "</tr></thead><tbody>";
  rows.forEach((e) => {
    const s = byId[e.source], t = byId[e.target];
    const signBadge = isSignChanging(e)
      ? `<span class="badge badge-weak" title="changes direction across the source's range">±</span>`
      : (e.sign > 0 ? '<span class="badge badge-pos">+</span>' : '<span class="badge badge-neg">−</span>');
    html += `<tr data-tip="${esc(edgeTip(e, byId))}" data-curve="${esc(e.source)}->${esc(e.target)}">
      <td title="${esc(e.source)}">${esc(s ? s.label : e.source)}</td>
      <td title="${esc(e.target)}">${esc(t ? t.label : e.target)}</td>
      <td>${signBadge}</td>
      <td class="mono" title="${esc(formName(e))}${esc(formAgreementText(e))}">${esc(e.form_code || "")}</td>
      <td class="mono" title="range across fits ${fmt(e.score_min, 4)} – ${fmt(e.score_max, 4)}">${fmt(e.score_median, 3)}</td>
      <td class="mono">${fmt(e.sign_strength, 2)}</td>
      <td class="mono">${esc(e.retention)}${e.consensus ? "" : ' <span class="badge badge-majority">majority</span>'}</td></tr>`;
  });
  tbl.innerHTML = html + "</tbody>";
  if (!tbl.dataset.tipAttached) { attachMatrixTooltip(tbl); tbl.dataset.tipAttached = "1"; }
  tbl.querySelectorAll("th[data-sort]").forEach((th) =>
    th.addEventListener("click", () => {
      const sk = th.dataset.sort;
      S.edgeSort = { key: sk, dir: S.edgeSort.key === sk ? -S.edgeSort.dir : -1 };
      renderEdges();
    }));
}

/* ────────────────────────── View: ICE ───────────────────── */

/* Neutral set for the three regimes: light to dark, so they cannot be read
   as the sign colours used elsewhere. */
const REGIMES = [
  { key: "low", label: "Low clean-elections tercile", color: "#b89a5c" },
  { key: "mid", label: "Middle tercile", color: "#6f6f6f" },
  { key: "high", label: "High clean-elections tercile", color: "#16233b" },
];

/* Two menus: source, then the targets that source has a curve into. Opens on
   the strongest consensus edge into the clean elections index. */
function iceKeys(d) { return Object.keys(d.ice); }
function populateIceSelect() {
  const d = S.data[S.panel];
  const byId = nodeById(d);
  const disp = (id) => (byId[id] ? byId[id].label : id);
  const cmp = (x, y) => disp(x).localeCompare(disp(y), undefined, { sensitivity: "base" });
  const keys = iceKeys(d);
  const srcSel = $("ice-source"), tgtSel = $("ice-target");
  if (srcSel.dataset.panel !== S.panel) {
    const sources = [...new Set(keys.map((k) => k.split("->")[0]))].sort(cmp);
    srcSel.innerHTML = sources.map((id) => `<option value="${esc(id)}">${esc(disp(id))}</option>`).join("");
    srcSel.dataset.panel = S.panel;
    const into = d.edges.filter((e) => e.consensus && e.target === "v2xel_frefair" && d.ice[`${e.source}->${e.target}`])
      .sort((a, b) => b.score_median - a.score_median)[0];
    S.iceSource = into ? into.source : sources[0];
    S.iceTarget = into ? into.target : null;
  }
  if (!S.iceSource || !keys.some((k) => k.startsWith(S.iceSource + "->"))) S.iceSource = srcSel.options[0] && srcSel.options[0].value;
  srcSel.value = S.iceSource;
  const targets = keys.filter((k) => k.split("->")[0] === S.iceSource).map((k) => k.split("->")[1]).sort(cmp);
  if (!S.iceTarget || !targets.includes(S.iceTarget)) S.iceTarget = targets[0] || null;
  tgtSel.innerHTML = targets.map((id) => `<option value="${esc(id)}">${esc(disp(id))}</option>`).join("");
  if (S.iceTarget) tgtSel.value = S.iceTarget;
}
const iceKey = () => (S.iceSource && S.iceTarget ? `${S.iceSource}->${S.iceTarget}` : "");

function renderICE() {
  const d = S.data[S.panel];
  const key = iceKey();
  const rec = d.ice[key];
  if (!rec) return;
  const [src, tgt] = key.split("->");
  const byId = nodeById(d);
  const srcLabel = byId[src] ? byId[src].label : src;
  const tgtLabel = byId[tgt] ? byId[tgt].label : tgt;

  let ymin = Infinity, ymax = -Infinity, xmin = Infinity, xmax = -Infinity;
  REGIMES.forEach((r) => {
    const c = rec[r.key]; if (!c) return;
    c.grid.forEach((v) => { xmin = Math.min(xmin, v); xmax = Math.max(xmax, v); });
    c.delta.forEach((v) => { if (v !== null) { ymin = Math.min(ymin, v); ymax = Math.max(ymax, v); } });
  });
  const pad = (ymax - ymin) * 0.08 || 0.01;
  const f = chartFrame($("ice-chart"), {
    xmin, xmax, ymin: ymin - pad, ymax: ymax + pad,
    xlabel: `${srcLabel} (standardized units)`,
    ylabel: `Effect on ${tgtLabel}`,
  });
  f.svg.appendChild(el("line", { x1: f.m.left, x2: f.W - f.m.right, y1: f.y(0), y2: f.y(0), stroke: "#b8bdc7", "stroke-dasharray": "3 3" }));
  REGIMES.forEach((r) => {
    const c = rec[r.key]; if (!c) return;
    const pts = c.grid.map((g, i) => [g, c.delta[i]]).filter((p) => p[1] !== null && p[1] !== undefined);
    addLine(f, pts, r.color, { width: 2.2 });
  });
  $("ice-legend").innerHTML = REGIMES.map((r) =>
    `<span class="key"><span class="key-line" style="border-color:${r.color}"></span>${r.label}</span>`).join("");

  const e = d.edges.find((x) => `${x.source}->${x.target}` === key);
  $("ice-note").innerHTML =
    (e ? `Shape: <strong>${esc(formName(e))}</strong>${esc(formAgreementText(e))}` +
      (isSignChanging(e) ? ": the effect reverses direction across the source's range" :
        (e.form === "saturating" ? ": the effect levels off at high values of the source" :
         e.form === "threshold" ? ": the effect switches on at high values of the source" :
         e.form === "mixed" ? ": the three fitted models disagree on the shape" : "")) +
      `; direction ${isSignChanging(e) ? "none" : (e.sign > 0 ? "positive" : "negative")}. ` : "") +
    "Regimes are terciles of the clean elections index. " +
    "NAVAR is additive, so the three curves of an edge have the same shape and differ by a constant: " +
    "the split shows where each regime's typical values sit, not different effects in different regimes. " +
    "The grid spans the 2nd to 98th percentile of the source's observed values.";
}

/* ─────────────────── Placeholder views (later stages) ───── */

function renderPlaceholder(id, text) {
  const host = $(id);
  if (host) host.innerHTML = `<p class="footnote">${esc(text)}</p>`;
}

/* ─────────────────────── View: Methods ─────────────────────
   Text comes from data/methods.json, the same file the assistant reads, so
   the page and the assistant cannot drift apart. Numbers come from the
   export files. */

let METHODS = null;
async function loadMethods() {
  if (METHODS) return METHODS;
  try { METHODS = await fetchJSON("data/methods.json"); } catch (e) { METHODS = { sections: [], references: [] }; }
  return METHODS;
}

async function renderMethods() {
  const d = S.data[S.panel];
  const m = d.manifest;
  const p = m.provenance || {};
  const o = d.order || {};
  const cc = o.chance_comparison || {};
  const [M, acc, fman] = await Promise.all([loadMethods(), loadAccuracy(S.panel), loadForecastManifest(S.panel)]);
  const kinds = {};
  d.nodes.forEach((n) => (kinds[n.kind] = (kinds[n.kind] || 0) + 1));
  const kindLine = Object.entries(kinds)
    .sort((a, b) => (KIND_ORDER[a[0]] - KIND_ORDER[b[0]]))
    .map(([k, v]) => `${v} ${(KIND_LABEL[k] || k).toLowerCase()}${v > 1 ? "s" : ""}`).join(" · ");
  const nStructural = d.nodes.filter(isStructural).length;
  const sentence = (v) => (typeof v === "string" ? v : "");
  const hLab = (h) => (String(h) === "10" ? "10 years (not validated)" : `${h} year${h === 1 ? "" : "s"}`);

  const sections = (M.sections || []).map((sec) =>
    `<div class="methods-card"><h3>${esc(sec.title)}</h3>${sec.paragraphs.map((para) => `<p>${esc(para)}</p>`).join("")}</div>`).join("");

  const evalTable = acc && acc.overall ? `
    <div class="methods-card">
      <h3>Forecast accuracy on this panel</h3>
      <p>Forecasts made from ${esc(acc.evaluation_origins || "2006")}, scored against what was then observed. Error as a percentage of each variable's observed range, beside the same error for a no-change forecast, and the mean absolute error relative to no change (below 1 means the forecast is ahead).</p>
      <table class="data-table"><thead><tr><th>Horizon</th><th>Forecasts scored</th><th>Error, % of range</th><th>No change, % of range</th><th>MAE against no change</th></tr></thead><tbody>
      ${acc.overall.map((r) => `<tr><td>${hLab(r.h)}</td><td class="mono">${r.forecasts}</td><td class="mono">${fmt(r.error_pct_of_range, 2)}%</td><td class="mono">${fmt(r.error_pct_of_range_persistence, 2)}%</td><td class="mono">${fmt(r.mae_vs_persistence, 3)}</td></tr>`).join("")}
      </tbody></table>
      <p>These variables change slowly, so any forecast, including no change, scores well. The forecast's margin over no change is small and narrows with horizon, and for some variables the point forecast is behind no change. Per-variable and per-country figures are in the Forecasts view.</p>
    </div>` : "";

  $("methods-body").innerHTML = `
    <div class="methods-card">
      <h3>This panel</h3>
      <dl class="methods-kv">
        <dt>panel</dt><dd>${esc(PANELS[S.panel].name)}, ${esc(PANELS[S.panel].span)}</dd>
        <dt>nodes</dt><dd>${m.n_nodes}: ${esc(kindLine)}${nStructural ? ` · ${nStructural} structural (source-only)` : ""}</dd>
        <dt>edges</dt><dd>${m.n_edges_majority} retained in at least two of three fits · ${m.n_edges_consensus} in all three</dd>
        <dt>direction</dt><dd>${d.edges.filter((e) => !isSignChanging(e) && (e.curve_direction ?? e.sign) > 0).length} rise · ${d.edges.filter((e) => !isSignChanging(e) && (e.curve_direction ?? e.sign) < 0).length} fall · ${d.edges.filter(isSignChanging).length} change sign</dd>
        ${m.n_edges_by_form ? `<dt>shape</dt><dd>${["linear", "saturating", "threshold", "nonlinear", "sign-changing", "mixed"].filter((k) => k in m.n_edges_by_form).map((k) => `${m.n_edges_by_form[k]} ${k}`).join(" · ")}</dd>` : ""}
        <dt>matrix order</dt><dd>${o.n_blocks || (o.blocks || []).length} groups · modularity ${fmt(cc.observed, 3)} against ${fmt(cc.rewired_mean, 3)} in randomly rewired graphs of the same density</dd>
        ${fman ? `<dt>forecasts</dt><dd>${fman.n_countries || ""} countries · issued from ${fman.last_observed_year} · horizons ${(fman.horizons || []).join(", ")} years · validated ${(fman.validated_horizons || []).join(", ")}${fman.not_forecast && fman.not_forecast.nodes && fman.not_forecast.nodes.length ? ` · ${fman.not_forecast.nodes.length} structural nodes not forecast` : ""}</dd>` : ""}
      </dl>
      ${["measurement", "index", "edge_selection", "edge_sign", "edge_form", "matrix_order", "effect_curves", "forecasts", "dynamics"].filter((k) => sentence(p[k])).map((k) => `<p class="footnote">${esc(sentence(p[k]))}</p>`).join("")}
    </div>
    ${sections}
    ${evalTable}
    <div class="methods-card">
      <h3>Node naming</h3>
      <p>Observed indicators display their V-Dem Codebook v15 names. Latent factors are theoretical constructs from the confirmatory measurement model; each displays the construct name assigned by the lab, and its member indicators are listed in its neighborhood view on the Structure page. Factor numbering is panel-specific.</p>
    </div>
    <div class="methods-card">
      <h3>References</h3>
      ${M.references_note ? `<p class="footnote">${esc(M.references_note)}</p>` : ""}
      <ol class="refs">${(M.references || []).map((r) => `<li>${esc(r)}</li>`).join("")}</ol>
    </div>
    <div class="methods-card">
      <h3>Data &amp; citation</h3>
      <p>Primary data: Varieties of Democracy (V-Dem) dataset v15, DOI <a href="https://doi.org/10.23696/vdemds25">10.23696/vdemds25</a>.${S.panel === "modern_factors" ? " The Modern panel additionally incorporates Maddison Project, World Bank World Development Indicators, UN World Population Prospects, and KOF Globalisation Index covariates." : ""}</p>
      <p>Analysis: AIM-3D Lab (AI-based Modeling of Democratic Development and Decline), Lucy Family Institute for Data &amp; Society, University of Notre Dame. This explorer serves precomputed pipeline artifacts; it computes no new statistics.</p>
    </div>`;
}

/* ─────────────────────── Router / init ──────────────────── */

const VIEWS = ["structure", "edges", "ice", "forecasts", "ties", "whatif", "guide", "methods"];

async function showView(view) {
  if (!VIEWS.includes(view)) view = "structure";
  S.view = view;
  document.querySelectorAll(".rail-link").forEach((a) =>
    a.classList.toggle("active", a.dataset.view === view));
  VIEWS.forEach((v) => { const elv = $(`view-${v}`); if (elv) elv.hidden = v !== view; });

  await loadPanel(S.panel);
  if (view === "structure") renderStructure();
  else if (view === "edges") { populateEdgeSelects(); renderEdges(); }
  else if (view === "ice") { populateIceSelect(); renderICE(); }
  else if (view === "forecasts") renderForecasts();
  else if (view === "ties") await renderTies();
  else if (view === "whatif") await renderWhatIfView();
  else if (view === "guide") renderGuide();
  else if (view === "methods") renderMethods();
  annotateView(`view-${view}`);
}

async function switchPanel(panel) {
  if (!(panel in PANELS)) return;
  S.panel = panel;
  S.egoNode = null;
  document.querySelectorAll(".panel-tag").forEach((b) =>
    b.classList.toggle("active", b.dataset.panel === panel));
  await showView(S.view);
}

function init() {
  document.querySelectorAll(".panel-tag").forEach((b) =>
    b.addEventListener("click", () => switchPanel(b.dataset.panel)));
  window.addEventListener("hashchange", () => showView(location.hash.slice(1)));
  $("matrix-majority").addEventListener("change", renderStructure);
  $("edges-consensus-only").addEventListener("change", renderEdges);
  $("edges-sign").addEventListener("change", renderEdges);
  $("edges-form").addEventListener("change", renderEdges);
  $("edges-search").addEventListener("input", renderEdges);
  $("ice-source").addEventListener("change", (e) => { S.iceSource = e.target.value; S.iceTarget = null; populateIceSelect(); renderICE(); });
  $("ice-target").addEventListener("change", (e) => { S.iceTarget = e.target.value; renderICE(); });
  $("edges-source").addEventListener("change", renderEdges);
  $("edges-target").addEventListener("change", renderEdges);
  $("fc-country").addEventListener("change", (e) => { S.fcCountry = +e.target.value; renderForecasts(); });
  $("fc-node").addEventListener("change", (e) => { S.fcNode = e.target.value; renderForecasts(); });
  $("ties-country").addEventListener("change", (e) => { S.tiesCountry = e.target.value; renderTies(); });
  $("wi-country").addEventListener("change", (e) => { S.wiCountry = e.target.value; renderWhatIf(); });
  $("wi-source").addEventListener("change", (e) => { S.wiSource = e.target.value; renderWhatIf(); });
  $("wi-dir").addEventListener("change", (e) => { S.wiDir = e.target.value; renderWhatIf(); });
  $("wi-majority").addEventListener("change", renderWhatIf);
  $("wi-mode-single").addEventListener("click", () => { setWhatIfMode("single"); renderWhatIfView(); });
  $("wi-mode-multi").addEventListener("click", () => { setWhatIfMode("multi"); renderWhatIfView(); });
  $("wm-country").addEventListener("change", (e) => { S.wmCountry = e.target.value; renderWhatIfMulti(); });
  $("wm-target").addEventListener("change", (e) => { S.wmTarget = e.target.value; renderWhatIfMulti(); });
  $("wm-majority").addEventListener("change", renderWhatIfMulti);
  $("wm-add").addEventListener("click", () => {
    const M = S.whatifMulti[S.panel]; if (!M || S.wmPicks.length >= WM_MAX_PICKS) return;
    const offer = wmOfferable(M, S.wmPicks.length); if (!offer.length) return;
    const ix = {}; M.nodes.forEach((n, i) => (ix[n] = i));
    S.wmPicks.push({ id: offer[0], dir: wmShift(M, ix[offer[0]], 1) !== null ? 1 : -1 });
    renderWhatIfMulti();
  });
  $("fc-btn-accuracy").addEventListener("click", () => {
    const b = $("fc-accuracy"); b.hidden = !b.hidden;
    $("fc-btn-accuracy").setAttribute("aria-expanded", String(!b.hidden));
    if (!b.hidden) b.scrollIntoView({ behavior: "smooth", block: "nearest" });
  });
  document.querySelectorAll(".panel-tag").forEach((b) =>
    b.classList.toggle("active", b.dataset.panel === S.panel));
  attachTermTooltips();
  const stamp = $("build-stamp");
  if (stamp) stamp.textContent = `Explorer build ${BUILD}`;
  showView(location.hash.slice(1) || "structure");
}

window.S = S;
window.computeMulti = computeMulti; // exposed for the test suite, which replays the file's worked examples
document.addEventListener("DOMContentLoaded", init);


/* ─────────────────────── View: Forecasts ─────────────────── */

const H_LABEL = { "1": "1 year", "3": "3 years", "5": "5 years", "10": "10 years (not validated)" };
const BAND_NOTE = "The band is a nominal 90% band; in the evaluation period it held the outcome 80 to 87% of the time at 1, 3 and 5 years. It is not calibrated.";

/* A V-Dem index (v2x_, v2xel_, v2xcl_, v2xlg_, v2xdl_, v2xeg_, v2xdd_) runs
   from 0 to 1 by construction. */
const isVdemIndex = (id) => /^v2x/.test(String(id));
function yAxisLimits(node, values) {
  const vs = values.filter((v) => v !== null && v !== undefined && !Number.isNaN(v));
  let lo = vs.length ? Math.min(...vs) : 0, hi = vs.length ? Math.max(...vs) : 1;
  if (isVdemIndex(node)) { lo = Math.min(0, lo); hi = Math.max(1, hi); return { min: lo, max: hi }; }
  lo = Math.min(0, lo); hi = Math.max(0, hi);
  const pad = (hi - lo) * 0.08 || 0.1;
  return { min: lo - (lo < 0 ? pad : 0), max: hi + (hi > 0 ? pad : 0) };
}

async function renderForecasts() {
  const d = S.data[S.panel];
  const byId = nodeById(d);
  const [idx, man] = await Promise.all([loadCountryIndex(S.panel), loadForecastManifest(S.panel)]);
  const countries = [...idx.countries].sort((a, b) => a.name.localeCompare(b.name));

  // Country selector (by name; the file is keyed by country_id)
  const cSel = $("fc-country");
  if (cSel.dataset.panel !== S.panel) {
    cSel.innerHTML = countries.map((c) => `<option value="${c.country_id}">${esc(c.name)}</option>`).join("");
    cSel.dataset.panel = S.panel;
    if (!countries.some((c) => c.country_id === S.fcCountry)) S.fcCountry = countries[0].country_id;
  }
  cSel.value = String(S.fcCountry);
  const entry = countries.find((c) => c.country_id === S.fcCountry) || countries[0];
  renderCountryMap($("fc-map"), {
    names: new Map(countries.map((c) => [c.name, c.country_id])), selected: S.fcCountry, sig: `fc:${S.panel}:${countries.length}`,
    onSelect: (id) => { S.fcCountry = id; renderForecasts(); },
  });

  // Node selector: every node; the not-forecast ones are labelled
  const nf = new Set((man.not_forecast && man.not_forecast.nodes) || []);
  const nSel = $("fc-node");
  if (nSel.dataset.panel !== S.panel) {
    const ids = alphaNodeIds(d);
    nSel.innerHTML = ids.map((id) => {
      const n = byId[id];
      return `<option value="${esc(id)}">${esc(n ? n.label : id)}${nf.has(id) ? " (not forecast)" : ""}</option>`;
    }).join("");
    nSel.dataset.panel = S.panel;
    if (!ids.includes(S.fcNode) || nf.has(S.fcNode)) S.fcNode = ids.find((id) => !nf.has(id));
  }
  nSel.value = S.fcNode;

  const node = byId[S.fcNode];
  const label = node ? node.label : S.fcNode;

  // Structural nodes: no chart
  if (nf.has(S.fcNode)) {
    $("fc-charts").hidden = true;
    $("fc-notforecast").hidden = false;
    $("fc-notforecast").innerHTML =
      `<h3>Not forecast: structural</h3><p class="validation-note">${esc(label)} is ${esc((man.not_forecast && man.not_forecast.reason) || "a structural variable and is not forecast")}.</p>`;
    await renderAccuracyBlock(entry, null);
    return;
  }
  $("fc-notforecast").hidden = true;
  $("fc-charts").hidden = false;

  const C = await loadForecastFile(S.panel, entry);
  if (!C || !C.observed || !C.observed[S.fcNode]) {
    $("fc-charts").hidden = true;
    $("fc-notforecast").hidden = false;
    $("fc-notforecast").innerHTML = `<h3>No forecast file</h3><p class="validation-note">No forecast file is available for ${esc(entry.name)}.</p>`;
    return;
  }
  drawForward(C, label);
  await renderAccuracyBlock(entry, C);
}

/* The one chart: observed series, then the forecast made from the last
   observed year at +1, +3, +5 and +10, joined from the last observed value. */
function drawForward(C, label) {
  const node = S.fcNode;
  const obsAll = C.observed[node] || [];
  const obs = obsAll.slice(-30);
  const fcAll = C.forecast || {};
  const fc = fcAll[node] || null;
  const origin = C.forecast_origin || C.last_observed_year;
  const last = obsAll.length ? obsAll[obsAll.length - 1] : null;
  const hs = fc ? ["1", "3", "5", "10"].filter((h) => fc[h]) : [];
  const rows = hs.map((h) => ({ h, year: fc[h][0], q05: fc[h][1], q25: fc[h][2], q50: fc[h][3], q75: fc[h][4], q95: fc[h][5] }));
  const noForecast = !rows.length || !last || last[0] < origin;

  $("fc-title-fwd").textContent = noForecast ? `${label}: observed` : `${label}: forecast made from ${origin}`;

  /* Axis rule (reviewer comments, November 2026): a V-Dem index runs from 0
     to 1, so its axis is always 0 to 1; any other variable's axis always
     includes 0. The data can only widen these limits, never narrow them. */
  const ys = obs.map((o) => o[1]).concat(rows.flatMap((r) => [r.q05, r.q95]));
  const lim = yAxisLimits(node, ys);
  const xmin = obs.length ? obs[0][0] : origin - 5;
  const xmax = rows.length ? rows[rows.length - 1].year : (last ? last[0] : origin);
  const f = chartFrame($("fc-fwd-chart"), {
    xmin, xmax, ymin: lim.min, ymax: lim.max,
    xlabel: "Year", ylabel: `${label} (${isVdemIndex(node) ? "0 to 1 scale" : "panel units"})`,
    xticks: (() => { const t = []; for (let y = Math.ceil(xmin / 5) * 5; y <= xmax; y += 5) t.push(y); return t; })(),
    yticks: isVdemIndex(node) && lim.min === 0 && lim.max === 1 ? [0, 0.2, 0.4, 0.6, 0.8, 1] : undefined,
  });
  if (obs.length) addLine(f, obs.map(([y, v]) => [y, v]), "#16233b", { width: 2.2 });
  /* Hover points on the observed line: year and value. */
  obs.forEach(([yr, v]) => f.svg.appendChild(el("circle", {
    cx: f.x(yr), cy: f.y(v), r: 5, fill: "transparent", class: "obs-pt",
    "data-tip": `${label}, ${yr}\u0001observed ${fmt(v, 3)}`,
  })));
  attachMatrixTooltip($("fc-fwd-chart").parentElement);

  if (noForecast) {
    $("fc-fwd-legend").innerHTML = `<span class="key"><span class="key-line" style="border-color:#16233b"></span>observed</span>`;
    $("fc-fwd-note").textContent = last
      ? `This country's record ends in ${last[0]}; no forecast is issued. Hover the line for the value in any year.`
      : "No observed values for this variable.";
    $("fc-values-title").textContent = "";
    $("fc-values").innerHTML = "";
    $("fc-lm-title").textContent = "";
    $("fc-largemove").innerHTML = "";
    $("fc-lm-note").textContent = "";
    return;
  }

  const vmax = Math.max(...(C.validated_horizons || [5]));
  const vEnd = origin + vmax;
  f.svg.appendChild(el("rect", { x: f.x(vEnd), y: f.m.top, width: Math.max(0, f.x(xmax) - f.x(vEnd)), height: f.H - f.m.top - f.m.bottom, fill: "#f6f0ee" }));
  f.svg.appendChild(el("text", { x: f.x(vEnd) + 6, y: f.m.top + 14, "font-size": 10.5, fill: "#b3372e", "font-family": "IBM Plex Mono, monospace" }, "not validated"));
  f.svg.appendChild(el("line", { x1: f.x(origin), x2: f.x(origin), y1: f.m.top, y2: f.H - f.m.bottom, stroke: "#b8bdc7", "stroke-dasharray": "3 3" }));
  const anchor = [{ year: last[0], q05: last[1], q25: last[1], q50: last[1], q75: last[1], q95: last[1] }];
  const seq = anchor.concat(rows);
  addBand(f, seq.map((r) => r.year), seq.map((r) => r.q05), seq.map((r) => r.q95), "#2456c4", 0.12);
  addBand(f, seq.map((r) => r.year), seq.map((r) => r.q25), seq.map((r) => r.q75), "#2456c4", 0.2);
  addLine(f, seq.map((r) => [r.year, r.q50]), "#2456c4", { width: 2.2 });
  rows.forEach((r) => f.svg.appendChild(el("circle", {
    cx: f.x(r.year), cy: f.y(r.q50), r: 3, fill: "#2456c4",
    "data-tip": `${label}, ${H_LABEL[r.h]} ahead (${r.year})\u0001median ${fmt(r.q50, 3)} · middle half ${fmt(r.q25, 3)} to ${fmt(r.q75, 3)} · 90% band ${fmt(r.q05, 3)} to ${fmt(r.q95, 3)}` + (r.h === "10" ? "\nNot validated" : ""),
  })));

  /* The forecast values, so a reader need not read them off the chart. */
  $("fc-values-title").textContent = "Forecast values";
  $("fc-values").innerHTML =
    `<table class="data-table"><thead><tr><th>Horizon</th><th>Year</th><th>Low (5%)</th><th>Lower quarter</th><th>Median</th><th>Upper quarter</th><th>High (95%)</th></tr></thead><tbody>` +
    `<tr><td>Last observed</td><td class="mono">${last[0]}</td><td></td><td></td><td class="mono">${fmt(last[1], 3)}</td><td></td><td></td></tr>` +
    rows.map((r) => `<tr><td>${esc(H_LABEL[r.h])}</td><td class="mono">${r.year}</td><td class="mono">${fmt(r.q05, 3)}</td><td class="mono">${fmt(r.q25, 3)}</td><td class="mono">${fmt(r.q50, 3)}</td><td class="mono">${fmt(r.q75, 3)}</td><td class="mono">${fmt(r.q95, 3)}</td></tr>`).join("") +
    `</tbody></table>`;
  $("fc-lm-title").textContent = "Chance of a large move";

  $("fc-fwd-legend").innerHTML =
    `<span class="key"><span class="key-line" style="border-color:#16233b"></span>observed</span>` +
    `<span class="key"><span class="key-line" style="border-color:#2456c4"></span>forecast median</span>` +
    `<span class="key"><span class="key-band" style="background:#2456c4;opacity:.22"></span>middle half</span>` +
    `<span class="key"><span class="key-band" style="background:#2456c4;opacity:.12"></span>nominal 90% band</span>`;

  // Large-move probabilities
  const lm = (C.large_move_forecast && C.large_move_forecast[node]) || {};
  const thr = C.large_move_threshold ? C.large_move_threshold[node] : null;
  let html = `<table class="data-table"><thead><tr><th>Horizon</th><th>Year</th><th>Chance of a large fall</th><th>Chance of a large rise</th></tr></thead><tbody>`;
  const high = [];
  hs.forEach((h) => {
    const r = lm[h]; if (!r) return;
    html += `<tr><td>${esc(H_LABEL[h])}</td><td class="mono">${r[0]}</td><td class="mono">${fmt(r[1], 2)}</td><td class="mono">${fmt(r[2], 2)}</td></tr>`;
    if (h !== "10") { if (r[1] >= 0.5) high.push(`a large fall by ${r[0]} (${fmt(r[1], 2)})`); if (r[2] >= 0.5) high.push(`a large rise by ${r[0]} (${fmt(r[2], 2)})`); }
  });
  $("fc-largemove").innerHTML = html + "</tbody></table>";

  $("fc-fwd-note").textContent =
    `Forecast made from ${origin} with the information available then. The band is a nominal 90% band; in testing it held the outcome 80 to 87% of the time. Hover the line or a forecast point for its value. ` +
    (high.length ? `The table below gives better than even odds of ${high.join(" and ")}.` : "");
  $("fc-lm-note").textContent =
    `A large move is a change of more than half a standard deviation of this variable's level` + (thr !== null ? ` (${fmt(thr, 3)} here)` : "") +
    ". Chances of a fall are informative at every validated horizon; chances of a rise at one year and only weakly beyond. The ten-year row is not validated.";
}

/* Accuracy: node by horizon, the country's own row, and the panel overall. */
async function renderAccuracyBlock(entry, C) {
  const acc = await loadAccuracy(S.panel);
  const block = $("fc-accuracy");
  if (!acc) { block.innerHTML = ""; return; }
  const d = S.data[S.panel]; const byId = nodeById(d);
  const node = S.fcNode; const label = byId[node] ? byId[node].label : node;
  const hs = ["1", "3", "5", "10"];
  const hLab = (h) => (h === "10" ? "10 years (not validated)" : H_LABEL[h]);
  const row = (h, r) => r ? `<tr><td>${hLab(h)}</td><td class="mono">${r.n ?? r[0]}</td><td class="mono">${fmt(r.mae ?? r[1], 4)}</td><td class="mono">${fmt(r.mae_persistence ?? r[2], 4)}</td><td class="mono">${fmt(r.error_pct_of_range ?? r[3], 2)}%</td><td class="mono">${fmt(r.error_pct_of_range_persistence ?? r[4], 2)}%</td></tr>` : "";
  const head = `<thead><tr><th>Horizon</th><th>n</th><th>MAE</th><th>MAE, no change</th><th>Error, % of range</th><th>No change, % of range</th></tr></thead>`;

  const byH = (acc.nodes[node] && acc.nodes[node].by_h) || {};
  const nodeTbl = `<h4>${esc(label)}, all countries</h4><table class="data-table">${head}<tbody>${hs.map((h) => row(h, byH[h])).join("")}</tbody></table>`;

  const cRows = acc.countries[String(entry.country_id)] || acc.countries[entry.country_id];
  const cNode = cRows && cRows[node];
  const countryTbl = cNode
    ? `<h4>${esc(label)}, ${esc(entry.name)}</h4><table class="data-table">${head}<tbody>${hs.map((h) => row(h, cNode[h])).join("")}</tbody></table>`
    : `<h4>${esc(label)}, ${esc(entry.name)}</h4><p class="validation-note">No country figure: fewer than ${acc.min_forecasts_per_country_figure || 3} forecasts could be scored.</p>`;

  const overall = `<h4>All variables, this panel</h4><table class="data-table"><thead><tr><th>Horizon</th><th>Forecasts scored</th><th>Error, % of range</th><th>No change, % of range</th><th>MAE against no change</th></tr></thead><tbody>` +
    acc.overall.map((o) => `<tr><td>${hLab(String(o.h))}</td><td class="mono">${o.forecasts}</td><td class="mono">${fmt(o.error_pct_of_range, 2)}%</td><td class="mono">${fmt(o.error_pct_of_range_persistence, 2)}%</td><td class="mono">${fmt(o.mae_vs_persistence, 3)}</td></tr>`).join("") +
    `</tbody></table>`;

  const lastObs = C && C.observed && C.observed[node] && C.observed[node].length ? C.observed[node][C.observed[node].length - 1][0] : null;
  const origin = C ? (C.forecast_origin || C.last_observed_year) : null;
  const earlyEnd = lastObs !== null && origin !== null && lastObs < origin
    ? `<p class="validation-note">${esc(entry.name)}'s record ends in ${lastObs}, so no forecast is issued from ${origin}. The figures below come from the forecasts made in earlier years, from ${esc(acc.evaluation_origins || "2006")} up to the end of its record, each scored against what was observed afterwards.</p>` : "";
  block.innerHTML =
    `<h3>Forecast accuracy</h3>` + earlyEnd +
    `<p class="validation-note">Mean absolute error of the published forecast median against the value observed at origin + h, for forecasts made from each origin year with the information available then, shown in the variable's own units beside the same error for a no-change forecast. These variables change slowly, so any forecast, including no change, scores well; the forecast's margin over no change is small and narrows with horizon, and for some variables the point forecast is behind no change. Figures are for forecasts made from ${esc(acc.evaluation_origins || "2006")}.</p>` +
    `<div class="validation-tables">${nodeTbl}${countryTbl}</div>${overall}`;
}



/* ─────────────────────── View: Country ties ─────────────────────
   The ties the forecaster passes information along: borders, trade, and a
   set of reference countries it learned. The learned lists per country in
   the file are not displayed (the note's instruction): they are the
   reference countries in shifting orders. */

const CHANNEL = [
  { key: "border", label: "Borders", color: "#2456c4" },
  { key: "trade", label: "Trade", color: "#6b7486" },
  { key: "learned", label: "Learned", color: "#16233b" },
];

async function renderTies() {
  const T = await loadTies(S.panel);
  if (!T) {
    $("ties-lede").textContent = "No ties file is available for this panel.";
    return;
  }
  const D = T.definitions || {};
  $("ties-lede").textContent =
    "The forecasting model does not look at each country on its own. When it forecasts a country, it also looks at a few others: " +
    "the country's neighbours, its main trading partners, and a small set of reference countries the model chose for itself. " +
    "This page shows which countries those are. The ties connect countries, not variables, so they are separate from the causal matrix. " +
    (D.importance || "");

  // Channel shares bar
  const cs = T.channel_shares || {};
  $("ties-shares").innerHTML = CHANNEL.map((c) => {
    const pct = 100 * (cs[c.key] || 0);
    return `<div class="seg" style="width:${pct.toFixed(2)}%;background:${c.color}" title="${esc(c.label)} ${pct.toFixed(0)}%">${pct >= 12 ? `${esc(c.label)} ${pct.toFixed(0)}%` : ""}</div>`;
  }).join("");
  $("ties-shares-legend").innerHTML = CHANNEL.map((c) =>
    `<span class="key"><span class="key-band" style="background:${c.color}"></span>${esc(c.label)} ${(100 * (cs[c.key] || 0)).toFixed(0)}%</span>`).join("");
  $("ties-shares-note").textContent = D.channel_shares || "";

  // Country selector by name
  const list = Object.entries(T.countries).sort((a, b) => a[1].name.localeCompare(b[1].name));
  const cSel = $("ties-country");
  if (cSel.dataset.panel !== S.panel) {
    cSel.innerHTML = list.map(([id, c]) => `<option value="${esc(id)}">${esc(c.name)}</option>`).join("");
    cSel.dataset.panel = S.panel;
    if (!(S.tiesCountry in T.countries)) S.tiesCountry = list[0][0];
  }
  cSel.value = S.tiesCountry;
  const C = T.countries[S.tiesCountry];
  renderCountryMap($("ties-map"), {
    names: new Map(list.map(([id, c]) => [c.name, id])), selected: S.tiesCountry, sig: `ties:${S.panel}:${list.length}`,
    onSelect: (id) => { S.tiesCountry = id; renderTies(); },
  });
  const link = (id, name) => (id in T.countries
    ? `<button class="ties-link" data-country="${esc(id)}">${esc(name)}</button>`
    : esc(name));

  // Neighbours
  $("ties-neighbours").innerHTML = C.neighbours.length
    ? `<ul class="ties-list">${C.neighbours.map((n) => `<li>${link(String(n.id), n.name)}</li>`).join("")}</ul>`
    : `<p class="footnote">No neighbours within 100 km.</p>`;

  // Trading partners
  const maxShare = Math.max(0.01, ...C.trade.map((t) => t.share));
  $("ties-trade").innerHTML = C.trade.length
    ? `<ul class="ties-list ties-trade">${C.trade.map((t) =>
        `<li>${link(String(t.id), t.name)}<span class="trade-bar"><span style="width:${(100 * t.share / maxShare).toFixed(1)}%"></span></span><span class="trade-pct">${(100 * t.share).toFixed(1)}%</span></li>`).join("")}</ul>`
    : `<p class="footnote">No trade shares on record.</p>`;
  $("ties-trade-note").textContent = `Shares of this country's trade. The trade data end in ${T.trade_source_ends}; the model holds the last shares after that.`;

  // Learned ties: the same for every country
  $("ties-learned-def").textContent =
    "Beyond borders and trade, the model learned to draw on a small set of reference countries, and it uses the same ones for nearly every country. " +
    "It did not learn ties between particular pairs of countries. Each reference country is listed with the number of countries for which it is among the five most influential, and how its influence compares with that of an average country.";
  const nC = Object.keys(T.countries).length;
  $("ties-reference").innerHTML = `<ul class="ties-list">${(T.reference_countries || []).map((r) =>
    `<li>${link(String(r.id), r.name)}<span class="ref-stat">among the five most influential for ${r.in_top_five_of} of ${nC} countries; ${fmt(r.times_average, 1)} times the average country</span></li>`).join("")}</ul>`;
  const other = (T.reference_countries_other || []).map((r) => link(String(r.id), r.name)).join(", ");
  $("ties-reference-other").innerHTML = other ? `Also, less consistently: ${other}.` : "";

  $("view-ties").querySelectorAll(".ties-link[data-country]").forEach((b) =>
    b.addEventListener("click", () => { S.tiesCountry = b.dataset.country; renderTies(); }));
}

/* ─────────────────────── View: What if ───────────────────────
   Responses read from the fitted NAVAR contribution behind each edge, so the
   view and the matrix agree by construction. One file per panel. */

const WI_NOISE = 0.002;   // below this, drawn as "no measurable response"
const WI_FLOOR = 0.02;    // axis never narrower than this

async function renderWhatIf() {
  const d = S.data[S.panel];
  const byId = nodeById(d);
  const W = await loadWhatIf(S.panel);
  $("wi-dir").value = S.wiDir;
  if (!W) {
    $("wi-charts").hidden = true; $("wi-status").hidden = false;
    $("wi-status").innerHTML = `<h3>No what-if file</h3><p class="validation-note">No what-if responses are available for this panel.</p>`;
    $("wi-def").textContent = "";
    return;
  }

  // Country selector: all countries first, then by name
  const cSel = $("wi-country");
  if (cSel.dataset.panel !== S.panel) {
    const list = Object.entries(W.countries).sort((a, b) => a[1].name.localeCompare(b[1].name));
    cSel.innerHTML = `<option value="all">All countries (average)</option>` +
      list.map(([id, c]) => `<option value="${esc(id)}">${esc(c.name)}</option>`).join("");
    cSel.dataset.panel = S.panel;
    if (S.wiCountry !== "all" && !(S.wiCountry in W.countries)) S.wiCountry = "all";
  }
  cSel.value = S.wiCountry;
  renderCountryMap($("wi-map"), {
    names: new Map(Object.entries(W.countries).map(([id, c]) => [c.name, id])), selected: S.wiCountry === "all" ? null : S.wiCountry, sig: `wi:${S.panel}:${Object.keys(W.countries).length}`,
    onSelect: (id) => { S.wiCountry = id; renderWhatIf(); },
  });

  // Source selector: by display label
  const sSel = $("wi-source");
  if (sSel.dataset.panel !== S.panel) {
    const srcs = [...W.sources].sort((a, b) => (byId[a] ? byId[a].label : a).localeCompare(byId[b] ? byId[b].label : b, undefined, { sensitivity: "base" }));
    sSel.innerHTML = srcs.map((id) => `<option value="${esc(id)}">${esc(byId[id] ? byId[id].label : id)}</option>`).join("");
    sSel.dataset.panel = S.panel;
    if (!srcs.includes(S.wiSource)) S.wiSource = srcs.includes("v2xel_frefair") ? "v2xel_frefair" : srcs[0];
  }
  sSel.value = S.wiSource;

  $("wi-def").textContent = W.definition || "";
  const src = S.wiSource;
  const label = byId[src] ? byId[src].label : src;
  const showMajority = $("wi-majority").checked;
  const isAll = S.wiCountry === "all";
  const C = isAll ? null : W.countries[S.wiCountry];

  // Rows: one per edge out of the source
  const rows = [];
  W.edges.forEach((e, k) => {
    if (e.source !== src) return;
    if (!e.consensus && !showMajority) return;
    let v, lo = null, hi = null;
    if (isAll) {
      v = S.wiDir === "rise" ? e.rise_mean : e.fall_mean;
      // The file carries the spread across countries for rises (rise_p10, rise_p90);
      // fall_p10 and fall_p90 are read when the export supplies them.
      if (S.wiDir === "rise") { lo = e.rise_p10; hi = e.rise_p90; }
      else if (e.fall_p10 !== undefined && e.fall_p90 !== undefined) { lo = e.fall_p10; hi = e.fall_p90; }
    }
    else v = S.wiDir === "rise" ? C.rise[k] : C.fall[k];
    rows.push({ e, v, lo, hi });
  });
  const drawn = rows.filter((r) => r.v !== null && r.v !== undefined);
  const outside = rows.length - drawn.length;

  if (!rows.length) {
    $("wi-charts").hidden = true; $("wi-status").hidden = false;
    $("wi-status").innerHTML = `<h3>No edges</h3><p class="validation-note">${esc(label)} has no ${showMajority ? "retained" : "consensus"} edges into other variables.</p>`;
    return;
  }
  if (!drawn.length) {
    $("wi-charts").hidden = true; $("wi-status").hidden = false;
    $("wi-status").innerHTML = `<h3>Outside the observed range</h3><p class="validation-note">A ${S.wiDir === "rise" ? "higher" : "lower"} value of ${esc(label)} by half a standard deviation would be outside the range ever observed for ${esc(C ? C.name : "this country")}, so no response is shown.</p>`;
    return;
  }
  $("wi-status").hidden = true; $("wi-charts").hidden = false;
  drawWhatIfBars(drawn, byId, label, isAll, C, outside);
  renderSingleRecord(isAll ? null : S.wiCountry, src, S.wiDir, label, C ? C.name : "");
}

/* The country's own record of the chosen variable, under the single-variable
   chart (note of 1 December 2026): the years in which it moved by its own
   size or more, from the event lists in whatif_multi.json. */
async function renderSingleRecord(country, src, dir, label, cName) {
  const elr = $("wi-record");
  if (country === null) { elr.hidden = true; elr.textContent = ""; return; }
  const M = await loadWhatIfMulti(S.panel);
  // the selection may have changed while the file loaded
  if (!M || S.wiCountry !== country || S.wiSource !== src || S.wiDir !== dir) { if (!M) { elr.hidden = true; elr.textContent = ""; } return; }
  const i = M.nodes.indexOf(src);
  const size = i >= 0 ? wmShift(M, i, dir === "rise" ? 1 : -1) : null;
  const verb = dir === "rise" ? "rose" : "fell", verbPP = dir === "rise" ? "risen" : "fallen";
  elr.hidden = false;
  if (i < 0 || size === null) {
    elr.textContent = `No country has a record of at least twenty one-year moves of this kind for ${label}.`;
    return;
  }
  const rows = (M.events[dir][i] || []).filter((r) => String(M.events.row_country[r]) === String(country)).sort((a, b) => M.events.row_year[a] - M.events.row_year[b]);
  const years = rows.map((r) => M.events.row_year[r]);
  elr.textContent = years.length
    ? `In ${cName}, ${label} ${verb} by ${fmtShift(size)} SD or more within a year in ${yearsText(years)}.`
    : `In ${cName}, ${label} has not ${verbPP} by ${fmtShift(size)} SD or more within a single year.`;
}

function drawWhatIfBars(drawn, byId, label, isAll, C, outside) {
  drawn.sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
  const svg = $("wi-resp-chart");
  svg.innerHTML = "";
  const W = svg.clientWidth || 760;
  const rowH = 22;
  const m = { top: 14, right: 84, bottom: 36, left: 250 };
  const Hh = Math.max(160, m.top + m.bottom + rowH * drawn.length);
  svg.setAttribute("style", `height:${Hh}px`);
  const ext = Math.max(WI_FLOOR, ...drawn.flatMap((r) => [Math.abs(r.v), Math.abs(r.lo || 0), Math.abs(r.hi || 0)])) * 1.08;
  /* 46 px are kept free on each side of the bar area so a value label never
     runs into the form code column or off the right edge. */
  const LABEL_GAP = 46;
  const x = linScale(-ext, ext, m.left + LABEL_GAP, W - m.right);
  svg.appendChild(el("line", { x1: x(0), x2: x(0), y1: m.top, y2: Hh - m.bottom, stroke: "#2a3342" }));
  x.ticks(5).forEach((t) => svg.appendChild(el("text", { x: x(t), y: Hh - m.bottom + 16, "text-anchor": "middle", "font-size": 10.5, fill: "#6b7486", "font-family": "IBM Plex Mono, monospace" }, fmtTick(t))));
  svg.appendChild(el("text", { x: (m.left + W - m.right) / 2, y: Hh - 4, "text-anchor": "middle", "font-size": 11.5, fill: "#2a3342" }, "Change in next year's predicted value (standard deviations of the target)"));

  let nNoise = 0;
  drawn.forEach((r, i) => {
    const y = m.top + i * rowH + rowH / 2;
    const e = r.e; const n = byId[e.target]; const lab = n ? n.label : e.target;
    const tip = `${lab}\u0001${e.target} · ${formName(e)} (${e.form_code})` +
      `\nresponse ${fmt(r.v, 4)} SD` + (r.lo !== null ? ` · 10th to 90th percentile across countries ${fmt(r.lo, 4)} to ${fmt(r.hi, 4)}` : "") +
      (e.form_code === "SC" ? "\nThe direction of this effect depends on where the country sits on the curve." : "") +
      (e.consensus ? "" : "\nMajority edge (2 of 3 fits)");
    if (Math.abs(r.v) < WI_NOISE) {
      nNoise++;
      svg.appendChild(el("line", { x1: x(0) - 4, x2: x(0) + 4, y1: y, y2: y, stroke: "#8a93a5", "stroke-width": 2, "data-tip": tip + `\nNo measurable response (below ${WI_NOISE} SD). ${isAll ? "On average, countries sit" : "This country sits"} on a flat part of the curve: a half standard deviation shift from where it already stands changes the predicted value very little.`, class: "ego-edge-line" }));
    } else {
      const col = r.v >= 0 ? SIGN.pos : SIGN.neg;
      svg.appendChild(el("rect", {
        x: Math.min(x(0), x(r.v)), y: y - rowH * 0.32, width: Math.max(1, Math.abs(x(r.v) - x(0))), height: rowH * 0.64,
        fill: col, opacity: e.consensus ? 0.85 : 0.45, "data-tip": tip, class: "ego-edge-line",
      }));
      // The label sits beyond the bar, or beyond the whisker when there is one.
      const edgeR = r.hi !== null && r.hi !== undefined ? Math.max(x(r.v), x(r.hi)) : x(r.v);
      const edgeL = r.lo !== null && r.lo !== undefined ? Math.min(x(r.v), x(r.lo)) : x(r.v);
      svg.appendChild(el("text", { x: r.v >= 0 ? edgeR + 5 : edgeL - 5, y: y + 3.5, "text-anchor": r.v >= 0 ? "start" : "end", "font-size": 10, fill: "#6b7486", "font-family": "IBM Plex Mono, monospace" }, fmt(r.v, 3)));
    }
    if (r.lo !== null && r.lo !== undefined && r.hi !== null && r.hi !== undefined) {
      svg.appendChild(el("line", { x1: x(r.lo), x2: x(r.hi), y1: y, y2: y, stroke: "#16233b", "stroke-width": 1.2 }));
      svg.appendChild(el("line", { x1: x(r.lo), x2: x(r.lo), y1: y - 4, y2: y + 4, stroke: "#16233b" }));
      svg.appendChild(el("line", { x1: x(r.hi), x2: x(r.hi), y1: y - 4, y2: y + 4, stroke: "#16233b" }));
    }
    // target name with form code beside it
    const short = lab.length > 30 ? lab.slice(0, 29) + "…" : lab;
    svg.appendChild(el("text", { x: m.left - 34, y: y + 3.5, "text-anchor": "end", "font-size": 11, fill: "#2a3342", "font-family": "IBM Plex Sans, sans-serif", "data-tip": `${lab}\u0001${e.target}` }, short));
    svg.appendChild(el("text", { x: m.left - 8, y: y + 3.5, "text-anchor": "end", "font-size": 9.5, "font-weight": 600, fill: e.form_code === "SC" ? SIGN.weak : "#16233b", "font-family": "IBM Plex Mono, monospace" }, e.form_code));
  });
  attachMatrixTooltip(svg.parentElement);

  $("wi-resp-legend").innerHTML =
    `<span class="key"><span class="key-band" style="background:${SIGN.pos};opacity:.85"></span>predicted value rises</span>` +
    `<span class="key"><span class="key-band" style="background:${SIGN.neg};opacity:.85"></span>predicted value falls</span>` +
    `<span class="key"><span class="key-line" style="border-color:#8a93a5"></span>no measurable response</span>` +
    (isAll && drawn.some((r) => r.lo !== null && r.lo !== undefined) ? `<span class="key"><span class="key-line" style="border-color:#16233b"></span>10th to 90th percentile across countries</span>` : "") +
    `<span class="key">letters: L linear · ST saturating · T threshold · N nonlinear · SC sign-changing · M mixed</span>`;
  $("wi-resp-note").textContent =
    `The change in next year's predicted value of each variable ${label} has an edge into, if it stood half a standard deviation ${S.wiDir === "rise" ? "higher" : "lower"}` +
    (isAll ? ", averaged across countries. " : ` in ${C.name}. `) +
    "Read from the same fitted relationship as the effect curve, at this country's position on it. Direct effects, one year ahead. A response appears only where the matrix has an edge." +
    (nNoise ? ` ${nNoise} ${nNoise === 1 ? "edge shows" : "edges show"} no measurable response (below ${WI_NOISE} SD): ${isAll ? "on average, countries sit" : "the country sits"} on a flat part of that curve, so a shift from where it already stands changes little.` : "") +
    (isAll && S.wiDir === "fall" && !drawn.some((r) => r.lo !== null && r.lo !== undefined) ? " The spread across countries is available for a higher value only." : "") +
    (outside ? ` ${outside} ${outside === 1 ? "edge is" : "edges are"} not shown because the shift would take ${label} outside its observed range${C ? ` for ${C.name}` : ""}.` : "");
}


/* ─────────────── View: What if, up to three variables ───────────────
   Pipeline note of 26 November 2026. One file per panel
   (data/whatif_multi/{panel}/whatif_multi.json), loaded when the mode is
   opened. The portal computes the four steps of the note from the file's
   correlations, event lists and stored responses; the file's own worked
   examples are replayed through this code by the test suite. The carried
   and own-history responses in the file are not displayed (decision of
   26 November). */

const WM_MAX_PICKS = 3;
const WORDS = ["No", "One", "Two", "Three"];
const fmtShift = (v) => String(+v.toFixed(2));

async function loadWhatIfMulti(panel) {
  if (panel in S.whatifMulti) return S.whatifMulti[panel];
  $("loading").hidden = false;
  try {
    const r = await fetch(`data/whatif_multi/${DIR(panel)}/whatif_multi.json`);
    S.whatifMulti[panel] = r.ok ? await r.json() : null;
  } catch (e) { S.whatifMulti[panel] = null; }
  $("loading").hidden = true;
  return S.whatifMulti[panel];
}

/* Solve R w = b for a 1 to 3 equation system (Gaussian elimination with
   partial pivoting). R is symmetric positive definite after the ridge. */
function solveSmall(R, b) {
  const n = b.length;
  const A = R.map((row, i) => row.slice().concat([b[i]]));
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = c + 1; r < n; r++) {
      const f = A[r][c] / A[c][c];
      for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k];
    }
  }
  const w = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let sum = A[r][n];
    for (let k = r + 1; k < n; k++) sum -= A[r][k] * w[k];
    w[r] = sum / A[r][r];
  }
  return w;
}

/* Size of a node's move in a direction, in SD of the variable: the file's
   shift.rise / shift.fall (0.5, 0.25 or 0.1), null where not offered. */
function wmShift(M, i, dir) {
  const v = dir > 0 ? M.shift.rise[i] : M.shift.fall[i];
  return v === null || v === undefined ? null : v;
}

/* The calculation of the note, steps 1 to 5. picks: [{id, dir}] with dir
   +1 or -1; country: "all" or a country id; majority: include majority
   edges. Each variable moves by its own size (shift.rise or shift.fall),
   signed by the direction. Returns numbers in standard deviations of the
   index. */
function computeMulti(M, target, picks, country, majority) {
  const ix = {}; M.nodes.forEach((n, i) => (ix[n] = i));
  const y = ix[target];
  const C = M.comove.corr, sd = M.comove.sd;
  const corr = (i, j) => { const v = C[i][j]; return v === null || v === undefined ? 0 : v; };
  const S_ = picks.map((p) => ix[p.id]);
  const d = picks.map((p) => { const sz = wmShift(M, ix[p.id], p.dir); return sz === null ? 0 : p.dir * sz; });

  // Step 1: country-years in which all chosen changes happened together.
  let joint = null;
  picks.forEach((p) => {
    const list = M.events[p.dir > 0 ? "rise" : "fall"][ix[p.id]] || [];
    const set = new Set(list);
    joint = joint === null ? set : new Set([...joint].filter((r) => set.has(r)));
  });
  const nJoint = joint ? joint.size : 0;
  const cuts = M.label_cuts || [20, 5];
  const label = nJoint >= cuts[0] ? "often" : (nJoint >= cuts[1] ? "few" : "rare");

  // The chosen country's own record (note of 1 December 2026): the joint
  // country-years that belong to it, and the index's mean one-year change in them.
  let record = null;
  if (country !== "all" && joint && M.events.target_change) {
    const t = M.targets.indexOf(target);
    const rows = [...joint].filter((r) => String(M.events.row_country[r]) === String(country))
      .sort((a, b) => M.events.row_year[a] - M.events.row_year[b]);
    const tc = M.events.target_change[t] || [];
    const move = rows.length ? rows.reduce((acc, r) => acc + tc[r], 0) / rows.length / M.scale : null;
    record = { n_years: rows.length, years: rows.map((r) => M.events.row_year[r]), index_move: move };
  }

  // Step 2: same year, each variable alone.
  const alone = S_.map((i, k) => sd[y] * corr(y, i) * d[k] / sd[i]);

  // Step 3: same year, all together.
  const n = S_.length;
  const R = S_.map((i, a) => S_.map((j, b) => (1 - M.ridge) * corr(i, j) + (a === b ? M.ridge : 0)));
  const w = solveSmall(R, S_.map((i, k) => d[k] / sd[i]));
  const together = sd[y] * S_.reduce((acc, i, k) => acc + corr(y, i) * w[k], 0);
  const shared = alone.reduce((a, b) => a + b, 0) - together;

  // Step 4: next year, direct, along each chosen variable's own edge into the index.
  const G = M.grid.length;
  const gIdx = (v) => M.grid.findIndex((g) => Math.abs(g - v) < 1e-9);
  const resp = country === "all" ? M.all.r : (M.countries[country] ? M.countries[country].r : null);
  const direct = picks.map((p, k) => {
    const e = M.edges.findIndex((ed) => ed.source === p.id && ed.target === target && (ed.consensus || majority));
    if (e < 0) return { kind: "nolink", v: 0 };
    const v = resp ? resp[e * G + gIdx(d[k])] : null;
    if (v === null || v === undefined) return { kind: "outside", v: null };
    return { kind: "value", v: v / M.scale, consensus: M.edges[e].consensus };
  });
  // Step 5: the sum, only when every direct response is defined.
  const anyOutside = direct.some((r) => r.kind === "outside");
  const sum = anyOutside ? null : direct.reduce((a, r) => a + r.v, 0);
  // Where a chosen variable has no edge into the index: the indices it does link to.
  const linksTo = picks.map((p) => M.edges.filter((ed) => ed.source === p.id && (ed.consensus || majority) && M.targets.includes(ed.target)).map((ed) => ed.target));
  return { nJoint, label, alone, together, shared, direct, sum, anyOutside, shifts: d, linksTo, record };
}

/* "1909, 1950 and 1984", or "1995 to 2021 (12 years)" when longer than eight. */
function yearsText(years) {
  if (years.length > 8) return `${years[0]} to ${years[years.length - 1]} (${years.length} years)`;
  if (years.length === 1) return String(years[0]);
  return years.slice(0, -1).join(", ") + " and " + years[years.length - 1];
}

function wmLabelOf(id) {
  const byId = nodeById(S.data[S.panel]);
  return byId[id] ? byId[id].label : id;
}
const wmCmp = (a, b) => wmLabelOf(a).localeCompare(wmLabelOf(b), undefined, { sensitivity: "base" });

/* Which variables may be offered in a given row, and in which directions. */
function wmOfferable(M, rowIndex) {
  const ix = {}; M.nodes.forEach((n, i) => (ix[n] = i));
  const others = S.wmPicks.filter((p, i) => i !== rowIndex && p.id);
  const blocked = new Set();
  others.forEach((p) => {
    blocked.add(p.id);
    (M.not_together || []).forEach(([a, b]) => { if (a === p.id) blocked.add(b); if (b === p.id) blocked.add(a); });
  });
  return M.nodes.filter((id) => id !== S.wmTarget && !blocked.has(id) &&
    (wmShift(M, ix[id], 1) !== null || wmShift(M, ix[id], -1) !== null)).sort(wmCmp);
}

async function renderWhatIfMulti() {
  const M = await loadWhatIfMulti(S.panel);
  if (!M) {
    $("wm-results").hidden = true; $("wm-status").hidden = false;
    $("wm-status").innerHTML = `<h3>No file</h3><p class="validation-note">The multi-variable what-if file is not available for this panel.</p>`;
    return;
  }
  const ix = {}; M.nodes.forEach((n, i) => (ix[n] = i));

  // Country: all countries first, then by name.
  const cSel = $("wm-country");
  if (cSel.dataset.panel !== S.panel) {
    const list = Object.entries(M.countries).sort((a, b) => a[1].name.localeCompare(b[1].name));
    cSel.innerHTML = `<option value="all">All countries (average)</option>` + list.map(([id, c]) => `<option value="${esc(id)}">${esc(c.name)}</option>`).join("");
    cSel.dataset.panel = S.panel;
    if (S.wmCountry !== "all" && !(S.wmCountry in M.countries)) S.wmCountry = "all";
  }
  cSel.value = S.wmCountry;
  renderCountryMap($("wm-map"), {
    names: new Map(Object.entries(M.countries).map(([id, c]) => [c.name, id])), selected: S.wmCountry === "all" ? null : S.wmCountry, sig: `wm:${S.panel}:${Object.keys(M.countries).length}`,
    onSelect: (id) => { S.wmCountry = id; renderWhatIfMulti(); },
  });

  // Index: the targets, by label.
  const tSel = $("wm-target");
  if (tSel.dataset.panel !== S.panel) {
    const ts = [...M.targets].sort(wmCmp);
    tSel.innerHTML = ts.map((id) => `<option value="${esc(id)}">${esc(wmLabelOf(id))}</option>`).join("");
    tSel.dataset.panel = S.panel;
    if (!ts.includes(S.wmTarget)) S.wmTarget = ts.includes("v2x_frassoc_thick") ? "v2x_frassoc_thick" : ts[0];
    // picks from another panel may not exist here
    S.wmPicks = S.wmPicks.filter((p) => p.id in ix && p.id !== S.wmTarget);
  }
  tSel.value = S.wmTarget;

  // Picks: at least one row; default to clean elections, higher.
  if (!S.wmPicks.length) {
    const first = wmOfferable(M, 0);
    const def = first.includes("v2xel_frefair") && S.wmTarget !== "v2xel_frefair" ? "v2xel_frefair" : first[0];
    S.wmPicks = [{ id: def, dir: wmShift(M, ix[def], 1) !== null ? 1 : -1 }];
  }
  S.wmPicks.forEach((p, i) => {
    const offer = wmOfferable(M, i);
    if (!offer.includes(p.id)) p.id = offer[0];
    const canRise = wmShift(M, ix[p.id], 1) !== null, canFall = wmShift(M, ix[p.id], -1) !== null;
    if (p.dir > 0 && !canRise) p.dir = -1;
    if (p.dir < 0 && !canFall) p.dir = 1;
  });
  const host = $("wm-picks");
  host.innerHTML = S.wmPicks.map((p, i) => {
    const offer = wmOfferable(M, i);
    const up = wmShift(M, ix[p.id], 1), down = wmShift(M, ix[p.id], -1);
    // The size is shown beside the direction; it can differ between the two directions of one variable.
    return `<div class="controls-row wm-pick" data-row="${i}">
      <label class="ctl-label" for="wm-var-${i}">${i === 0 ? "Variable that changes" : "and"}</label>
      <select id="wm-var-${i}" class="ctl-select wm-var" data-row="${i}" aria-label="Variable ${i + 1}">${offer.map((id) => `<option value="${esc(id)}"${id === p.id ? " selected" : ""}>${esc(wmLabelOf(id))}</option>`).join("")}</select>
      <select class="ctl-select wm-dir" data-row="${i}" aria-label="Direction ${i + 1}">
        <option value="1"${p.dir > 0 ? " selected" : ""}${up !== null ? "" : " disabled"}>${up !== null ? `Higher (+${fmtShift(up)} SD)` : "Higher (not offered)"}</option>
        <option value="-1"${p.dir < 0 ? " selected" : ""}${down !== null ? "" : " disabled"}>${down !== null ? `Lower (−${fmtShift(down)} SD)` : "Lower (not offered)"}</option>
      </select>
      ${i > 0 ? `<button class="btn-quiet wm-remove" data-row="${i}" aria-label="Remove variable ${i + 1}">Remove</button>` : ""}
    </div>`;
  }).join("");
  host.querySelectorAll(".wm-var").forEach((sel) => sel.addEventListener("change", () => { S.wmPicks[+sel.dataset.row].id = sel.value; renderWhatIfMulti(); }));
  host.querySelectorAll(".wm-dir").forEach((sel) => sel.addEventListener("change", () => { S.wmPicks[+sel.dataset.row].dir = +sel.value; renderWhatIfMulti(); }));
  host.querySelectorAll(".wm-remove").forEach((b) => b.addEventListener("click", () => { S.wmPicks.splice(+b.dataset.row, 1); renderWhatIfMulti(); }));
  const canAdd = S.wmPicks.length < WM_MAX_PICKS && wmOfferable(M, S.wmPicks.length).length > 0;
  $("wm-add").hidden = !canAdd;

  $("wm-status").hidden = true; $("wm-results").hidden = false;
  const majority = $("wm-majority").checked;
  const res = computeMulti(M, S.wmTarget, S.wmPicks, S.wmCountry, majority);
  drawMultiPanels(M, res);
}

function drawMultiPanels(M, res) {
  const picks = S.wmPicks;
  const tgtLabel = wmLabelOf(S.wmTarget);
  const isAll = S.wmCountry === "all";
  const cName = isAll ? "all countries" : (M.countries[S.wmCountry] || {}).name;
  const many = picks.length > 1;
  const sizeOf = (k) => fmtShift(Math.abs(res.shifts[k]));
  const changeWords = picks.map((p, k) => `${wmLabelOf(p.id)} ${p.dir > 0 ? "higher" : "lower"} by ${sizeOf(k)} SD`);

  // Plausibility label (step 1)
  const n = res.nJoint;
  const these = many ? "all of these changes happened in the same year" : "this change happened";
  const plaus = res.label === "often"
    ? `Observed often: ${these} in ${n} country-years.`
    : res.label === "few"
      ? `Observed a few times: ${these} in ${n} country-years.`
      : `Rarely or never observed (${n} country-years): read this as an extrapolation.`;
  const pl = $("wm-plaus");
  pl.textContent = plaus;
  pl.className = `wm-plaus wm-plaus-${res.label}`;

  // Same-year panel: each alone, then together
  const sameRows = picks.map((p, k) => ({ label: wmLabelOf(p.id), sub: `${p.dir > 0 ? "higher" : "lower"} by ${sizeOf(k)} SD, alone`, v: res.alone[k], kind: "value" }));
  if (many) sameRows.push({ label: "All together", sub: "overlap counted once", v: res.together, kind: "value", strong: true });
  const rec = res.record;
  if (rec && rec.n_years > 0) sameRows.push({ label: `In ${cName}`, sub: `average of ${rec.n_years} year${rec.n_years === 1 ? "" : "s"}`, v: rec.index_move, kind: "value", record: true, strong: true });
  drawMultiBars($("wm-same-chart"), sameRows, { unit: "Same-year move, in standard deviations of the index" });
  // The country's record, in words, under the same-year chart.
  const recEl = $("wm-record");
  if (!rec) { recEl.hidden = true; recEl.textContent = ""; }
  else if (rec.n_years > 0) {
    recEl.hidden = false;
    recEl.textContent = `In ${cName}, ${many ? "all of these changes" : "this change"} occurred in ${yearsText(rec.years)}. ` +
      `${tgtLabel} moved by ${fmt(rec.index_move, 3)} SD on average in ${rec.n_years === 1 ? "that year" : "those years"}.` +
      (rec.n_years < 5 ? ` This is a record of ${rec.n_years} year${rec.n_years === 1 ? "" : "s"}, too few to be a dependable figure.` : "");
  } else {
    recEl.hidden = false;
    recEl.textContent = `${many ? "These changes have" : "This change has"} not occurred${many ? " together" : ""} in ${cName}. The bars show the pattern across all countries.`;
  }

  // Next-year panel: each direct, then the sum
  const nextRows = picks.map((p, k) => {
    const r = res.direct[k];
    return { label: wmLabelOf(p.id), sub: `${p.dir > 0 ? "higher" : "lower"} by ${sizeOf(k)} SD`, v: r.v, kind: r.kind, consensus: r.consensus };
  });
  if (many) nextRows.push({ label: "Sum", sub: "of the direct responses", v: res.sum, kind: res.anyOutside ? "nosum" : "value", strong: true });
  drawMultiBars($("wm-next-chart"), nextRows, { unit: "Change in next year's predicted value, in standard deviations of the index" });

  // Captions
  const sharedTxt = many
    ? (Math.abs(res.shared) < WI_NOISE
      ? " Together the variables account for about the sum of each alone; the overlap is negligible."
      : res.shared > 0
        ? ` Together the variables account for less than the sum of each alone (${fmt(res.shared, 3)} SD less), because they tend to move at the same time. The overlap is counted once.`
        : ` Together the variables account for more than the sum of each alone (${fmt(-res.shared, 3)} SD more): changes like these in these directions seldom happen together, so the combination carries information beyond each one on its own.`)
    : "";
  $("wm-same-note").textContent =
    `How ${tgtLabel} has moved in the same year as changes like these (${changeWords.join(", ")}), across all countries and years. ` +
    "This describes what tends to happen together. It does not say that one causes the other. Most years nothing moves, so this reflects the years in which something did." + sharedTxt +
    (rec ? " The other bars do not change with the country: they describe all countries and years together." : " These bars do not change with the country: they describe all countries and years together.");
  const noLink = res.direct.filter((r) => r.kind === "nolink").length;
  const outside = res.direct.filter((r) => r.kind === "outside").length;
  const noise = res.direct.filter((r) => r.kind === "value" && Math.abs(r.v) < WI_NOISE).length;
  $("wm-next-note").textContent =
    `The change in next year's predicted value of ${tgtLabel} along each chosen variable's own link to it, read from the fitted relationships shown in the matrix, ` +
    (isAll ? "averaged across countries. " : `at ${cName}'s own position on each curve. `) +
    (many ? "The model adds the contributions of the variables, so the sum is the response to all of them. " : "") +
    "It does not include effects that arise only when two variables change together, and it does not show how much of this year's move the index itself keeps." +
    (noLink ? ` ${WORDS[noLink]} ${noLink === 1 ? "variable has" : "variables have"} no direct link into ${tgtLabel}; see below the chart.` : "") +
    (outside ? ` ${WORDS[outside]} ${outside === 1 ? "variable" : "variables"} cannot be moved that way for ${cName}: the shift would leave the range observed there, so that bar reads "outside the observed range"${many ? " and no sum is shown" : ""}.` : "") +
    (noise ? ` ${WORDS[noise]} ${noise === 1 ? "response is" : "responses are"} below ${WI_NOISE} SD and drawn as no measurable response.` : "");

  // No direct link: the explanation, and where the variable does act.
  const nl = $("wm-nolink");
  nl.innerHTML = picks.map((p, k) => {
    if (res.direct[k].kind !== "nolink") return "";
    const list = res.linksTo[k].slice().sort(wmCmp);
    return `<div class="wm-nolink-item">
      <p><strong>${esc(wmLabelOf(p.id))}: no direct link.</strong> The model found no dependable year-to-year effect of this variable on ${esc(tgtLabel)} within countries. This does not rule out differences between countries, or effects that build up over many years.</p>
      <p>${list.length
        ? `This variable has a direct link to: ${list.map((t) => `<button class="btn-link wm-goto" data-target="${esc(t)}">${esc(wmLabelOf(t))}</button>`).join(", ")}.`
        : "This variable has no direct link to any of the indices."}</p>
    </div>`;
  }).join("");
  nl.hidden = !nl.innerHTML.trim();
  nl.querySelectorAll(".wm-goto").forEach((b) => b.addEventListener("click", () => { S.wmTarget = b.dataset.target; renderWhatIfMulti(); }));

  $("wm-legend").innerHTML =
    `<span class="key"><span class="key-band" style="background:${SIGN.pos};opacity:.85"></span>index rises</span>` +
    `<span class="key"><span class="key-band" style="background:${SIGN.neg};opacity:.85"></span>index falls</span>` +
    `<span class="key"><span class="key-line" style="border-color:#8a93a5"></span>no measurable response (below ${WI_NOISE} SD)</span>` +
    (rec && rec.n_years > 0 ? `<span class="key"><span class="key-band key-band-record"></span>the country's own record, not an estimate</span>` : "") +
    `<span class="key">the two panels have separate axes</span>`;
}

/* Horizontal bars for one panel: rows of {label, sub, v, kind, strong}.
   kind: value, nolink (zero, labelled), outside (no bar, labelled). The axis
   is symmetric, scaled to the largest bar with the usual floor. */
function drawMultiBars(svg, rows, opts) {
  svg.innerHTML = "";
  const W = svg.clientWidth || 520;
  const rowH = 30;
  const m = { top: 12, right: 56, bottom: 40, left: 176 };
  const Hh = Math.max(120, m.top + m.bottom + rowH * rows.length);
  svg.setAttribute("style", `height:${Hh}px`);
  const vals = rows.filter((r) => r.kind === "value").map((r) => Math.abs(r.v));
  const ext = Math.max(WI_FLOOR, ...vals) * 1.1;
  const LABEL_GAP = 42;
  const x = linScale(-ext, ext, m.left + LABEL_GAP, W - m.right);
  svg.appendChild(el("line", { x1: x(0), x2: x(0), y1: m.top, y2: Hh - m.bottom, stroke: "#2a3342" }));
  x.ticks(5).forEach((t) => svg.appendChild(el("text", { x: x(t), y: Hh - m.bottom + 16, "text-anchor": "middle", "font-size": 10.5, fill: "#6b7486", "font-family": "IBM Plex Mono, monospace" }, fmtTick(t))));
  svg.appendChild(el("text", { x: (m.left + W - m.right) / 2, y: Hh - 4, "text-anchor": "middle", "font-size": 11.5, fill: "#2a3342" }, fitLabel(opts.unit, W - m.left - m.right)));
  rows.forEach((r, i) => {
    const y = m.top + i * rowH + rowH / 2;
    if (r.strong) svg.appendChild(el("line", { x1: 8, x2: W - m.right, y1: y - rowH / 2, y2: y - rowH / 2, stroke: "#d9dce3" }));
    const short = fitLabel(r.label, m.left - 16, 6.4);
    svg.appendChild(el("text", { x: m.left - 8, y: y - 2, "text-anchor": "end", "font-size": 11, "font-weight": r.strong ? 700 : 500, fill: "#2a3342", "font-family": "IBM Plex Sans, sans-serif", "data-tip": `${r.label}` }, short));
    if (r.sub) svg.appendChild(el("text", { x: m.left - 8, y: y + 10, "text-anchor": "end", "font-size": 9.5, fill: "#6b7486", "font-family": "IBM Plex Sans, sans-serif" }, r.sub));
    if (r.kind === "outside") {
      svg.appendChild(el("text", { x: x(0) + 8, y: y + 3.5, "font-size": 10.5, fill: "#6b7486", "font-family": "IBM Plex Sans, sans-serif", "data-tip": "Outside the observed range\u0001A shift of half a standard deviation in this direction would take the variable beyond the values ever observed for this country, so no response is read." }, "outside the observed range"));
      return;
    }
    if (r.kind === "nosum") {
      svg.appendChild(el("text", { x: x(0) + 8, y: y + 3.5, "font-size": 10.5, fill: "#6b7486", "font-family": "IBM Plex Sans, sans-serif", "data-tip": "No sum\u0001One of the direct responses is outside the observed range for this country, so the sum is not defined." }, "not available"));
      return;
    }
    if (r.kind === "nolink") {
      svg.appendChild(el("line", { x1: x(0) - 4, x2: x(0) + 4, y1: y, y2: y, stroke: "#8a93a5", "stroke-width": 2 }));
      svg.appendChild(el("text", { x: x(0) + 10, y: y + 3.5, "font-size": 10.5, fill: "#6b7486", "font-family": "IBM Plex Sans, sans-serif", "data-tip": "No direct link\u0001The model found no dependable year-to-year effect of this variable on this index within countries, so its direct one-year response is zero. It can still move with the index in the same year (left panel). See below the chart for the indices it does link to." }, "no direct link"));
      return;
    }
    const tip = `${r.label}${r.sub ? ", " + r.sub : ""}\u0001${fmt(r.v, 4)} SD of the index`;
    if (Math.abs(r.v) < WI_NOISE) {
      svg.appendChild(el("line", { x1: x(0) - 4, x2: x(0) + 4, y1: y, y2: y, stroke: "#8a93a5", "stroke-width": 2, "data-tip": tip + "\nNo measurable response (below 0.002 SD)." }));
      return;
    }
    const col = r.v >= 0 ? SIGN.pos : SIGN.neg;
    if (r.record) {
      // A record, not an estimate: outlined and hatched in the sign colour.
      const pid = `hatch-${r.v >= 0 ? "pos" : "neg"}`;
      if (!svg.querySelector(`#${pid}`)) {
        const defs = el("defs"); const pat = el("pattern", { id: pid, width: 6, height: 6, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" });
        pat.appendChild(el("line", { x1: 0, y1: 0, x2: 0, y2: 6, stroke: col, "stroke-width": 2, opacity: 0.7 }));
        defs.appendChild(pat); svg.insertBefore(defs, svg.firstChild);
      }
      svg.appendChild(el("rect", { x: Math.min(x(0), x(r.v)), y: y - rowH * 0.3, width: Math.max(1, Math.abs(x(r.v) - x(0))), height: rowH * 0.6, fill: `url(#${pid})`, stroke: col, "stroke-width": 1.5, class: "bar-record", "data-tip": tip + "\nThe country's own record: what happened, not an estimate of what would happen." }));
    } else {
      svg.appendChild(el("rect", { x: Math.min(x(0), x(r.v)), y: y - rowH * 0.3, width: Math.max(1, Math.abs(x(r.v) - x(0))), height: rowH * 0.6, fill: col, opacity: r.consensus === false ? 0.45 : 0.85, "data-tip": tip }));
    }
    svg.appendChild(el("text", { x: r.v >= 0 ? x(r.v) + 5 : x(r.v) - 5, y: y + 3.5, "text-anchor": r.v >= 0 ? "start" : "end", "font-size": 10, fill: "#6b7486", "font-family": "IBM Plex Mono, monospace" }, fmt(r.v, 3)));
  });
  attachMatrixTooltip(svg.parentElement);
}

/* Mode switch on the What-if tab. */
function setWhatIfMode(mode) {
  S.wiMode = mode;
  const single = mode === "single";
  $("wi-single").hidden = !single; $("wi-multi").hidden = single;
  $("wi-lede-single").hidden = !single; $("wi-lede-multi").hidden = single;
  $("wi-mode-single").classList.toggle("on", single); $("wi-mode-single").setAttribute("aria-pressed", String(single));
  $("wi-mode-multi").classList.toggle("on", !single); $("wi-mode-multi").setAttribute("aria-pressed", String(!single));
}
async function renderWhatIfView() {
  setWhatIfMode(S.wiMode);
  if (S.wiMode === "single") return renderWhatIf();
  return renderWhatIfMulti();
}

/* ───────────────────────── Clickable country map ─────────────────────────
   One component, mounted under the country selector of the Forecasts,
   Country ties and What-if views (both modes). Outlines come from
   data/map/world.json (Natural Earth 1:50m, built by tier3/make_world_map.py),
   loaded once. Countries in the panel are clickable; the rest are drawn in
   grey. Countries too small to click get a marker at their centroid. The
   drop-down stays and the two are kept in step. */

const MAP = { geo: null, loading: null, paths: {} };
const MAP_W = 1000, MAP_LAT_TOP = 84, MAP_LAT_BOTTOM = -57;
const MAP_H = Math.round(MAP_W * (MAP_LAT_TOP - MAP_LAT_BOTTOM) / 360);
const MAP_SMALL = 0.5;   // square degrees; below this a country also gets a marker
const mapX = (lon) => (lon + 180) / 360 * MAP_W;
const mapY = (lat) => (MAP_LAT_TOP - Math.max(MAP_LAT_BOTTOM, Math.min(MAP_LAT_TOP, lat))) / (MAP_LAT_TOP - MAP_LAT_BOTTOM) * MAP_H;

function setHiddenAttr(node, hide) { if (hide) node.setAttribute("hidden", ""); else node.removeAttribute("hidden"); }

async function loadWorldMap() {
  if (MAP.geo) return MAP.geo;
  if (!MAP.loading) {
    MAP.loading = (async () => {
      try {
        const r = await fetch("data/map/world.json");
        MAP.geo = r.ok ? await r.json() : false;
      } catch (e) { MAP.geo = false; }
      if (MAP.geo) MAP.geo.features.forEach((f) => {
        MAP.paths[f.n] = f.p.map((poly) => poly.map((ring) =>
          ring.map((pt, i) => `${i ? "L" : "M"}${mapX(pt[0]).toFixed(1)},${mapY(pt[1]).toFixed(1)}`).join("") + "Z").join("")).join("");
      });
      return MAP.geo;
    })();
  }
  return MAP.loading;
}

/* names: Map of country name -> value handed to onSelect; selected: that
   value or null; sig: a string that changes when the set of names changes. */
async function renderCountryMap(host, { names, selected, onSelect, sig }) {
  if (!host) return;
  const geo = await loadWorldMap();
  if (!geo) { host.hidden = true; return; }
  host.hidden = false;
  if (host.dataset.sig !== sig) {
    host.dataset.sig = sig;
    const svg = el("svg", { viewBox: `0 0 ${MAP_W} ${MAP_H}`, class: "cm-svg", role: "img", "aria-label": "World map: click a country to select it" });
    svg.appendChild(el("rect", { x: 0, y: 0, width: MAP_W, height: MAP_H, class: "cm-sea" }));
    const gOff = el("g"), gOn = el("g"), gDots = el("g");
    geo.features.forEach((f) => {
      const on = names.has(f.n);
      const path = el("path", { d: MAP.paths[f.n], class: on ? "cm-on" : "cm-off", "data-tip": on ? f.n : `${f.n}\u0001not in this panel` });
      if (on) { path.dataset.country = f.n; gOn.appendChild(path); } else gOff.appendChild(path);
      if (on && f.a < MAP_SMALL) {
        gDots.appendChild(el("circle", { cx: mapX(f.c[0]).toFixed(1), cy: mapY(f.c[1]).toFixed(1), r: 4.5, class: "cm-dot", "data-country": f.n, "data-tip": f.n }));
      }
    });
    svg.appendChild(gOff); svg.appendChild(gOn); svg.appendChild(gDots);
    const missing = [...names.keys()].filter((n) => !MAP.paths[n]);
    host.innerHTML = "";
    const bar = document.createElement("div");
    bar.className = "cm-bar";
    bar.innerHTML = `<span class="cm-hint">Click a country on the map, or use the menu. Grey countries are not in this panel.${missing.length ? ` Not drawn: ${missing.map(esc).join(", ")}.` : ""}</span>` +
      `<button class="btn-link cm-toggle" aria-expanded="${S.mapShown}">${S.mapShown ? "Hide map" : "Show map"}</button>`;
    host.appendChild(bar);
    host.appendChild(svg);
    // An SVG element has no .hidden property (that is HTMLElement's), so the attribute is set directly.
    setHiddenAttr(svg, !S.mapShown);
    svg.addEventListener("click", (ev) => {
      const t = ev.target.closest("[data-country]");
      if (t && names.has(t.dataset.country)) onSelect(names.get(t.dataset.country), t.dataset.country);
    });
    bar.querySelector(".cm-toggle").addEventListener("click", () => {
      S.mapShown = !S.mapShown;
      document.querySelectorAll(".country-map .cm-svg").forEach((sv) => setHiddenAttr(sv, !S.mapShown));
      document.querySelectorAll(".country-map .cm-toggle").forEach((b) => { b.textContent = S.mapShown ? "Hide map" : "Show map"; b.setAttribute("aria-expanded", String(S.mapShown)); });
    });
    attachMatrixTooltip(host);
  }
  const selName = selected === null || selected === undefined ? null : [...names.entries()].find(([, v]) => String(v) === String(selected));
  host.querySelectorAll("[data-country]").forEach((n) => n.classList.toggle("cm-sel", !!selName && n.dataset.country === selName[0]));
}

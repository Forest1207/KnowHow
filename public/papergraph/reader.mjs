// ui/features/papergraph/generation.mjs
var maxSource = 32e4;
var maxSynthesis = 177e3;
var root = new URL("./", import.meta.url);
var getId = (x) => x?.span_id;
var jsonSize = (x) => JSON.stringify(x).length;
var active = (signal) => signal.throwIfAborted();
var limit = (message) => {
  throw Error(message);
};
function pageSpans(items, page) {
  const spans = [], locations = {};
  let parts = [], indices = [], joined = "", prev = null;
  const finish = () => {
    const text = joined.trim();
    if (text) {
      const span_id = "p" + page + "-s" + (spans.length + 1);
      spans.push({ span_id, text });
      locations[span_id] = { page, indices: [...indices] };
    }
    parts = [];
    indices = [];
    joined = "";
    prev = null;
  };
  for (const [index, item] of items.entries()) {
    if (typeof item.str !== "string") continue;
    const [a, b, c, d, x, y] = item.transform || [], scale = Math.max(1, Math.hypot(a || 0, b || 0), Math.hypot(c || 0, d || 0));
    const source = item.str, trailing = /\s$/u.test(source), leading = /^\s/u.test(source);
    if (prev && (![x, y, prev.x, prev.y].every(Number.isFinite) || Math.abs(y - prev.y) > Math.max(1.1, scale * 0.24) || x < prev.x - 2 || x > prev.end + Math.max(14, scale * 1.4))) finish();
    if (source.trim()) {
      if (parts.length && (prev?.trailing || leading || Number.isFinite(x) && x - prev.end > Math.max(0.7, scale * 0.15))) joined += " ";
      joined += source.trim();
      parts.push(source);
      indices.push(index);
      prev = { x, y, end: x + (item.width || 0), trailing };
    } else if (prev && source) prev.trailing = true;
    if (item.hasEOL) finish();
  }
  finish();
  return { spans, locations };
}
async function extract(pdf, signal, progress) {
  const pages = [], locations = {}, unreadable = [];
  let total = 0;
  for (let page = 1; page <= pdf.numPages; page++) {
    active(signal);
    progress("\u8BFB\u53D6 PDF " + page + " / " + pdf.numPages);
    let content;
    try {
      content = await (await pdf.getPage(page)).getTextContent();
    } catch {
      unreadable.push(page);
      continue;
    }
    active(signal);
    const normalized = pageSpans(content.items.filter((x) => typeof x.str === "string"), page);
    if (!normalized.spans.length) {
      unreadable.push(page);
      continue;
    }
    pages.push({ page, spans: normalized.spans });
    Object.assign(locations, normalized.locations);
    total += jsonSize(normalized.spans);
    if (total > maxSource) limit("\u8FD9\u4EFD PDF \u7684\u6587\u672C\u8D85\u8FC7\u4E00\u6B21\u5206\u6790\u4E0A\u9650\u3002\u8BF7\u62C6\u5206\u6B63\u6587\u548C\u8865\u5145\u6750\u6599\u540E\u5206\u522B\u751F\u6210\u3002");
  }
  if (!pages.length) limit("\u8FD9\u4EFD PDF \u6CA1\u6709\u53EF\u63D0\u53D6\u7684\u6587\u5B57\u3002\u8BF7\u5148 OCR\uFF0C\u518D\u6253\u5F00\u5E26\u6587\u5B57\u5C42\u7684\u7248\u672C\u3002");
  return { source: { pages }, locations, unreadable };
}
function batchesOf(source, size = 3e4) {
  const batches = [];
  let entries = [], used = 0;
  for (const p of source.pages) for (const span of p.spans) {
    const entry = { page: p.page, ...span }, length = jsonSize(entry) + 1;
    if (length > size) limit("PDF \u4E2D\u6709\u4E00\u4E2A\u6587\u672C\u533A\u5757\u8D85\u8FC7\u5904\u7406\u4E0A\u9650");
    if (entries.length && used + length > size) {
      batches.push(entries);
      entries = [];
      used = 0;
    }
    entries.push(entry);
    used += length;
  }
  if (entries.length) batches.push(entries);
  return batches;
}
var arr = (v) => Array.isArray(v) ? v : [];
function freezeCoverage(plans, paper_id, validIDs) {
  const coverage = { format_version: "paper-evidence-coverage/0.1", paper_id, frozen_before_graph: true, headline_locations: [], headline_obligations: [], result_regions: [] };
  const location = /* @__PURE__ */ new Map(), regions = /* @__PURE__ */ new Map(), obligations = /* @__PURE__ */ new Set();
  const unique = (a, b = []) => [.../* @__PURE__ */ new Set([...a, ...b])];
  function ids(ids2) {
    if (!Array.isArray(ids2) || ids2.some((id) => !validIDs.has(id))) limit("\u8986\u76D6\u8BA1\u5212\u5F15\u7528\u4E86\u4E0D\u5B58\u5728\u7684\u539F\u6587\u4F4D\u7F6E");
    return unique(ids2);
  }
  const extras = ["condition_label_audit", "structure_candidates", "configuration_families", "route_obligations", "ambiguity_probes", "later_discoveries"];
  for (const plan of plans) {
    if (plan?.format_version !== coverage.format_version || plan?.paper_id !== paper_id || !["headline_locations", "headline_obligations", "result_regions"].every((k) => Array.isArray(plan[k]))) limit("\u6A21\u578B\u6CA1\u6709\u8FD4\u56DE\u6709\u6548\u7684 PaperGraph \u8986\u76D6\u8BA1\u5212");
    for (const row of plan.headline_locations) {
      if (!row?.locator) limit("\u8986\u76D6\u8BA1\u5212\u7F3A\u5C11\u4E3B\u5F20\u51FA\u5904");
      const prior = location.get(row.locator) || [];
      location.set(row.locator, unique(prior, ids(row.source_span_ids)));
    }
    for (const row of plan.headline_obligations) {
      if (typeof row?.id !== "string" || typeof row?.statement !== "string" || obligations.has(row.id)) limit("\u8986\u76D6\u8BA1\u5212\u4E2D\u7684\u4E3B\u5F20\u7F16\u53F7\u91CD\u590D\u6216\u65E0\u6548");
      obligations.add(row.id);
      coverage.headline_obligations.push({ ...row, source_span_ids: ids(row.source_span_ids) });
    }
    for (const row of plan.result_regions) {
      if (!row?.locator || !Array.isArray(row.unit_labels) || row.unit_labels.some((x) => typeof x !== "string" || !x.trim()) || row.count_matches_unit_labels !== true || row.expected_unit_count !== null && row.expected_unit_count !== row.unit_labels.length || new Set(row.unit_labels).size !== row.unit_labels.length) limit("\u8986\u76D6\u8BA1\u5212\u4E2D\u8868\u683C\u884C\u6570\u4E0E\u6761\u4EF6\u540D\u5355\u4E0D\u4E00\u81F4");
      const existing = regions.get(row.locator), rowIDs = ids(row.source_span_ids || []);
      if (!existing) {
        regions.set(row.locator, { ...row, source_span_ids: rowIDs });
        continue;
      }
      const labels = unique(existing.unit_labels, row.unit_labels);
      regions.set(row.locator, { ...existing, unit_labels: labels, expected_unit_count: existing.expected_unit_count === null || row.expected_unit_count === null ? null : labels.length, source_span_ids: unique(existing.source_span_ids, rowIDs), must_capture: unique(arr(existing.must_capture), arr(row.must_capture)), derived_regions: unique(arr(existing.derived_regions), arr(row.derived_regions)) });
    }
    for (const key of extras) if (Array.isArray(plan[key]) && plan[key].length) coverage[key] = [...arr(coverage[key]), ...plan[key]];
  }
  coverage.headline_locations = [...location].map(([locator, source_span_ids]) => ({ locator, source_span_ids }));
  coverage.result_regions = [...regions.values()];
  return coverage;
}
function workerValidate(bundle, operation, signal, url = new URL("validate-worker.js", root)) {
  active(signal);
  return new Promise((resolve, reject) => {
    const worker = new Worker(url);
    const dispose = () => {
      clearTimeout(timer);
      worker.terminate();
      signal.removeEventListener("abort", abort);
    };
    const abort = () => {
      dispose();
      reject(signal.reason || new DOMException("Aborted", "AbortError"));
    };
    const timer = setTimeout(() => {
      dispose();
      reject(Error("PaperGraph \u6821\u9A8C\u5668\u52A0\u8F7D\u8D85\u65F6"));
    }, 55e3);
    signal.addEventListener("abort", abort, { once: true });
    worker.onerror = () => {
      dispose();
      reject(Error("\u65E0\u6CD5\u542F\u52A8 PaperGraph \u6821\u9A8C\u5668"));
    };
    worker.onmessage = ({ data }) => {
      dispose();
      if (data.error) {
        reject(Error("PaperGraph \u6821\u9A8C\u5931\u8D25\uFF1A" + data.error));
        return;
      }
      try {
        resolve(operation === "validate" ? JSON.parse(data.value) : data.value);
      } catch {
        reject(Error("\u65E0\u6CD5\u8BFB\u53D6 PaperGraph \u6821\u9A8C\u7ED3\u679C"));
      }
    };
    try {
      worker.postMessage({ bundle, operation });
    } catch (error) {
      dispose();
      reject(error);
    }
  });
}
var ID = /^p[1-9]\d*-s[1-9]\d*$/;
var collectRefs = (input, out) => {
  if (typeof input === "string") {
    if (ID.test(input)) out.add(input);
  } else if (Array.isArray(input)) for (const entry of input) collectRefs(entry, out);
  else if (input && typeof input === "object") for (const entry of Object.values(input)) collectRefs(entry, out);
};
async function generateEvidenceGraph({ pdf, attachment, signal, progress, openModel, validate = workerValidate }) {
  const { source, locations, unreadable } = await extract(pdf, signal, progress);
  const pdfId = String(pdf.fingerprints?.[0] || attachment.id).replace(/[^a-zA-Z0-9_-]/g, "_");
  const paper_id = "pdf_" + pdfId, title = (attachment.name || attachment.filename || "Paper").replace(/\.pdf$/i, "").slice(0, 500);
  const chunks = batchesOf(source), all = chunks.flat(), validIDs = new Set(all.map(getId));
  const known = /* @__PURE__ */ new Set(), plans = [], inventories = [];
  const limitations = ["Extracted from the PDF text layer; images, figure marks, and complex table layout were not independently extracted."];
  if (unreadable.length) limitations.push("Pages without extractable text: " + unreadable.join(", "));
  progress("\u8FDE\u63A5 AI \u670D\u52A1");
  const model = await openModel(signal);
  for (const [i, entries] of chunks.entries()) {
    active(signal);
    progress("\u68B3\u7406\u8986\u76D6\u8303\u56F4 " + (i + 1) + " / " + chunks.length);
    const draft = await model("inventory", { paper_id, title, batch: i + 1, batch_count: chunks.length, spans: entries });
    if (!draft?.coverage || !draft.inventory || typeof draft.inventory !== "object") limit("\u6A21\u578B\u6CA1\u6709\u8FD4\u56DE\u8BBA\u6587\u8986\u76D6\u8BA1\u5212\u548C\u72EC\u7ACB\u6E05\u5355");
    plans.push(draft.coverage);
    inventories.push(draft.inventory);
  }
  const coverage = freezeCoverage(plans, paper_id, validIDs);
  collectRefs(coverage, known);
  collectRefs(inventories, known);
  let spans = all;
  let payload = { paper_id, title, limitations, coverage, inventories, spans };
  if (jsonSize(payload) > maxSynthesis) {
    spans = all.filter((s) => known.has(s.span_id));
    limitations.push("The synthesis used the cited passages retained by the page-by-page inventories, not every raw text span.");
    payload = { ...payload, spans };
  }
  if (!spans.length || jsonSize(payload) > maxSynthesis) limit("\u8BC1\u636E\u6E05\u5355\u8FC7\u5927\uFF0C\u65E0\u6CD5\u5728\u4E0D\u4E22\u5931\u6709\u6548\u51FA\u5904\u7684\u60C5\u51B5\u4E0B\u5408\u5E76\u3002\u8BF7\u5206\u5F00\u5206\u6790\u6B63\u6587\u4E0E\u8865\u5145\u6750\u6599\u3002");
  const allowed = new Set(spans.map(getId));
  function verifyGraph(graph2) {
    const errors = [];
    const problem = (code, path, message) => errors.push({ code, path, message });
    if (!graph2 || typeof graph2 !== "object" || Array.isArray(graph2)) return { valid: false, errors: [{ code: "graph_object_required", path: "$", message: "Return the complete graph as a JSON object." }] };
    if (graph2.paper?.paper_id !== paper_id) problem("paper_id_mismatch", "paper.paper_id", "Use the supplied paper_id: " + paper_id);
    for (const key of ["evidence_spans", "nodes", "edges", "gaps", "provenance_routes", "contribution_groups", "headline_scan", "result_region_scan"]) {
      if (!Array.isArray(graph2[key])) problem("collection_required", key, "Expected an array of objects.");
      else graph2[key].forEach((row, i) => {
        if (!row || typeof row !== "object" || Array.isArray(row)) problem("object_required", key + "[" + i + "]", "Expected an object, not null or a primitive.");
      });
    }
    if (errors.length) return { valid: false, errors };
    const problems = graph2.evidence_spans.filter((e) => arr(e?.source_span_ids).some((id) => !allowed.has(id)));
    if (problems.length) return { valid: false, errors: problems.map((e) => ({ code: "source_not_in_synthesis", path: String(e.id), message: "Citation references evidence not supplied to the synthesis stage." })) };
    if (graph2.extraction && typeof graph2.extraction === "object") {
      graph2.extraction.status = "complete_with_source_limitations";
      graph2.extraction.limitations = [.../* @__PURE__ */ new Set([...arr(graph2.extraction.limitations), ...limitations])];
    }
    return validate({ graph: graph2, coverage, source }, "validate", signal);
  }
  progress("\u8FDE\u63A5\u4E3B\u5F20\u3001\u7ED3\u679C\u4E0E\u8BC1\u636E");
  let graph = await model("graph", payload);
  active(signal);
  progress("\u6838\u5BF9\u51FA\u5904\u548C\u7ED3\u6784");
  let report = await verifyGraph(graph);
  if (!report.valid) {
    const repair = { ...payload, inventories: void 0, graph, errors: arr(report.errors).slice(0, 45) };
    if (jsonSize(repair) <= 228e3) {
      progress("\u4FEE\u6B63\u672A\u901A\u8FC7\u7684\u8BC1\u636E\u94FE\u63A5");
      graph = await model("review", repair);
      active(signal);
      report = await verifyGraph(graph);
    }
  }
  active(signal);
  if (!report.valid) limit("\u8BC1\u636E\u56FE\u672A\u901A\u8FC7 PaperGraph \u6821\u9A8C\uFF1A" + arr(report.errors).slice(0, 4).map((e) => e.code + " " + e.path).join("\uFF1B"));
  let localization = null, localeError = "";
  progress("\u751F\u6210\u4E2D\u6587\u663E\u793A\u6587\u672C");
  try {
    const fields = {
      paper: graph.paper.title,
      nodes: graph.nodes.map(({ id, kind, label, statement, measurements }) => ({ id, kind, label, statement, measurements: arr(measurements).map(({ id: id2, label: label2, qualifier }) => ({ id: id2, label: label2, qualifier })) })),
      groups: arr(graph.contribution_groups).map(({ id, title: title2 }) => ({ id, title: title2 })),
      gaps: arr(graph.gaps).map(({ id, question, missing_content }) => ({ id, question, missing_content }))
    };
    const translated = await model("localize", fields);
    active(signal);
    const localized = await validate({ graph, coverage, source, localization: translated }, "validate", signal);
    active(signal);
    localization = localized.locales?.["zh-CN"] || null;
  } catch (error) {
    active(signal);
    localeError = "\u4E2D\u6587\u663E\u793A\u6587\u672C\u672A\u751F\u6210\uFF0C\u4ECD\u53EF\u67E5\u770B\u82F1\u6587\u8BC1\u636E\u56FE\u3002";
  }
  return { graph, coverage, source, locations, localization, localeError };
}

// ui/features/papergraph/viewer.mjs
var root2 = new URL("./", import.meta.url);
function graphViewer(host, bundle, onLocate) {
  const frame = document.createElement("iframe");
  frame.className = "papergraph-frame";
  frame.title = "PaperGraph \u8BBA\u6587\u8BC1\u636E\u56FE";
  frame.setAttribute("sandbox", "allow-scripts");
  frame.referrerPolicy = "no-referrer";
  const { graph, coverage, localization } = bundle;
  const known = new Map(graph.evidence_spans.map((e) => [e.id, e]));
  const onMessage = (event) => {
    if (event.source !== frame.contentWindow || event.origin !== "null") return;
    if (event.data?.type === "knowhow:papergraph-ready") {
      frame.contentWindow.postMessage({ type: "knowhow:papergraph-data", payload: { graph, coverage, source: null, locales: localization ? { "zh-CN": localization } : {} } }, "*");
    } else if (event.data?.type === "knowhow:papergraph-evidence") {
      const e = known.get(event.data.evidenceId);
      if (e) onLocate(e);
    }
  };
  window.addEventListener("message", onMessage);
  const viewerUrl = new URL("viewer/embedded.html", root2);
  viewerUrl.searchParams.set("theme", document.documentElement.dataset.theme === "dark" ? "dark" : "light");
  frame.src = viewerUrl.href;
  host.append(frame);
  return () => {
    window.removeEventListener("message", onMessage);
    frame.remove();
  };
}

// ui/features/papergraph/storage.mjs
var dbName = "knowhow-papergraph-v1";
var storeName = "graphs";
function storedGraph(key, bundle) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(dbName, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(storeName);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result, write = bundle !== void 0;
      try {
        const tx = db.transaction(storeName, write ? "readwrite" : "readonly"), store = tx.objectStore(storeName), r = write ? store.put(bundle, key) : store.get(key);
        tx.oncomplete = () => {
          db.close();
          resolve(write ? void 0 : r.result);
        };
        tx.onabort = tx.onerror = () => {
          db.close();
          reject(tx.error || Error("\u672C\u673A\u5B58\u50A8\u4E0D\u53EF\u7528"));
        };
      } catch (error) {
        db.close();
        reject(error);
      }
    };
  });
}
function downloadGraphFile(fileName, content, mime) {
  const url = URL.createObjectURL(new Blob([content], { type: mime })), a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 3e4);
}

// ui/features/papergraph/panel.mjs
var defaults = { extract, workerValidate, generateEvidenceGraph, graphViewer, storedGraph, downloadGraphFile };
function attachPapergraph({ work, resource, attachment, owner, openModel, locate }, services = {}) {
  const { storedGraph: storedGraph2, extract: extract2, workerValidate: workerValidate2, graphViewer: graphViewer2, generateEvidenceGraph: generateEvidenceGraph2, downloadGraphFile: downloadGraphFile2 } = { ...defaults, ...services };
  const make = (tag, text, cls) => {
    const n = document.createElement(tag);
    if (text) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  };
  const action = (text, fn) => {
    const b = make("button", text, "reader-tool-button");
    b.type = "button";
    b.onclick = fn;
    return b;
  };
  const panel = make("section", "", "papergraph-panel");
  panel.hidden = true;
  panel.setAttribute("aria-label", "\u8BBA\u6587\u8BC1\u636E\u56FE");
  const toolbar = make("div", "", "papergraph-actions"), status = make("span", "", "papergraph-status"), host = make("div", "", "papergraph-host");
  status.setAttribute("role", "status");
  panel.append(toolbar, status, host);
  work.append(panel);
  let saved = null, controller = null, removeViewer = null, loaded = false, disposed = false;
  const key = () => JSON.stringify([owner, attachment.id, resource.pdf?.fingerprints?.[0] || null]);
  const hide = () => {
    panel.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
  };
  const trigger = action("\u8BC1\u636E\u56FE", async () => {
    if (disposed) return;
    if (!panel.hidden) {
      hide();
      return;
    }
    panel.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    if (loaded || controller) return;
    loaded = true;
    const current = new AbortController();
    controller = current;
    refresh();
    try {
      const old = await storedGraph2(key());
      current.signal.throwIfAborted();
      if (old?.graph && old?.coverage) {
        status.textContent = "\u6838\u5BF9\u672C\u673A\u4FDD\u5B58\u7684\u8BC1\u636E\u56FE\u2026";
        const read = await extract2(resource.pdf, current.signal, () => {
        });
        const report = await workerValidate2({ ...old, source: read.source }, "validate", current.signal);
        current.signal.throwIfAborted();
        if (report.valid) show({ ...old, source: read.source, locations: read.locations, localization: report.locales?.["zh-CN"] || null });
        else status.textContent = "\u672C\u673A\u8BC1\u636E\u56FE\u548C\u5F53\u524D PDF \u4E0D\u4E00\u81F4\uFF0C\u8BF7\u91CD\u65B0\u751F\u6210\u3002";
      }
    } catch (error) {
      if (!current.signal.aborted) status.textContent = error.message || "\u65E0\u6CD5\u8BFB\u53D6\u672C\u673A\u8BC1\u636E\u56FE";
    } finally {
      if (controller === current) controller = null;
      refresh();
    }
  });
  trigger.setAttribute("aria-expanded", "false");
  const back = action("\u8FD4\u56DE PDF", hide);
  const generate = action("\u751F\u6210\u8BC1\u636E\u56FE", () => void run());
  const cancel = action("\u53D6\u6D88", () => {
    controller?.abort();
    status.textContent = saved ? "" : "\u5DF2\u53D6\u6D88";
  });
  const exportHtml = action("\u79BB\u7EBF HTML", () => void run("export"));
  const exportJson = action("\u5BFC\u51FA\u8BC1\u636E\u5305", () => void run("package"));
  exportJson.title = "\u4E0B\u8F7D\u56FE\u3001\u8986\u76D6\u8BA1\u5212\u3001\u6821\u9A8C\u62A5\u544A\u548C PDF \u63D0\u53D6\u6587\u5B57";
  function refresh() {
    const busy = !!controller;
    exports.hidden = !saved;
    exports.open = busy ? false : exports.open;
    panel.setAttribute("aria-busy", String(busy));
    generate.disabled = busy || !openModel;
    cancel.hidden = !busy;
    exportHtml.hidden = exportJson.hidden = !saved;
    exportHtml.disabled = exportJson.disabled = busy;
  }
  function show(bundle) {
    removeViewer?.();
    saved = bundle;
    generate.textContent = "\u91CD\u65B0\u751F\u6210";
    removeViewer = graphViewer2(host, bundle, (e) => {
      if (!Number.isInteger(e.page) || e.page < 1 || e.page > resource.pdf.numPages) return;
      const indices = [...new Set(e.source_span_ids.flatMap((id) => {
        const row = bundle.locations[id];
        return row?.page === e.page ? row.indices : [];
      }))];
      hide();
      locate({ page: e.page, indices });
    });
    status.textContent = bundle.localeError || "";
  }
  async function run(operation = "generate") {
    if (controller || disposed) return;
    let phase = operation === "generate" ? "\u51C6\u5907\u751F\u6210" : "\u5BFC\u51FA";
    const current = new AbortController(), { signal } = current;
    controller = current;
    refresh();
    try {
      if (operation === "package") {
        status.textContent = "\u6B63\u5728\u5BFC\u51FA\u2026";
        const packed = await workerValidate2(saved, "package", signal);
        signal.throwIfAborted();
        if (typeof packed !== "string" || !packed.startsWith("UEsD")) throw Error("\u8BC1\u636E\u56FE\u672A\u901A\u8FC7\u5BFC\u51FA\u6821\u9A8C");
        downloadGraphFile2("papergraph.zip", Uint8Array.from(atob(packed), (c) => c.charCodeAt(0)), "application/zip");
        status.textContent = "";
        return;
      }
      if (operation === "export") {
        status.textContent = "\u6B63\u5728\u5BFC\u51FA\u2026";
        const html = await workerValidate2(saved, "export", signal);
        signal.throwIfAborted();
        if (typeof html !== "string" || !html.startsWith("<!doctype html>")) throw Error("\u8BC1\u636E\u56FE\u672A\u901A\u8FC7\u5BFC\u51FA\u6821\u9A8C");
        downloadGraphFile2("papergraph.html", html, "text/html");
        status.textContent = "";
        return;
      }
      const bundle = await generateEvidenceGraph2({ pdf: resource.pdf, attachment, signal, openModel, progress: (detail) => {
        phase = detail;
        status.textContent = detail;
      } });
      signal.throwIfAborted();
      show(bundle);
      const { source, locations, ...small } = bundle;
      try {
        await storedGraph2(key(), small);
      } catch {
        if (!signal.aborted) status.textContent = "\u5DF2\u751F\u6210\uFF0C\u672A\u80FD\u4FDD\u5B58\u5230\u672C\u673A\u3002\u53EF\u5BFC\u51FA\u4FDD\u7559\u3002";
      }
    } catch (error) {
      if (!signal.aborted) status.textContent = phase + "\u5931\u8D25\uFF1A" + (error.message || "\u8BF7\u91CD\u8BD5");
    } finally {
      if (controller === current) controller = null;
      refresh();
    }
  }
  const title = make("div", "", "papergraph-title");
  title.append(make("strong", "\u8BC1\u636E\u56FE"), make("span", attachment.name || attachment.filename || "\u5F53\u524D\u6587\u732E"));
  const exports = make("details", "", "papergraph-exports");
  exports.append(make("summary", "\u5BFC\u51FA"), exportHtml, exportJson);
  generate.classList.add("reader-primary");
  toolbar.append(back, title, generate, cancel, exports);
  const blank = make("div", "", "papergraph-empty");
  blank.append(make("span", "\u4E3B\u5F20 \xB7 \u8BC1\u636E \xB7 \u539F\u6587", "papergraph-eyebrow"), make("h2", "\u770B\u6E05\u6587\u732E\u7684\u8BBA\u8BC1\u8109\u7EDC"), make("p", "\u4ECE\u6838\u5FC3\u4E3B\u5F20\u51FA\u53D1\uFF0C\u67E5\u770B\u7814\u7A76\u7ED3\u679C\u3001\u8BC1\u636E\u5173\u8054\u4E0E\u5F85\u89E3\u95EE\u9898\u3002\u70B9\u51FB\u8BC1\u636E\u53EF\u8FD4\u56DE PDF \u539F\u6587\u3002"), make("p", "\u70B9\u51FB\u4E0A\u65B9\u201C\u751F\u6210\u8BC1\u636E\u56FE\u201D\u5F00\u59CB\u3002", "reader-hint"));
  host.append(blank);
  const wait = new MutationObserver(() => blank.hidden = !!host.querySelector("iframe"));
  wait.observe(host, { childList: true });
  refresh();
  return { trigger, dispose() {
    disposed = true;
    controller?.abort();
    removeViewer?.();
    wait.disconnect();
    panel.remove();
    trigger.remove();
  } };
}
export {
  attachPapergraph,
  batchesOf,
  downloadGraphFile,
  freezeCoverage,
  generateEvidenceGraph,
  graphViewer,
  pageSpans,
  storedGraph,
  workerValidate
};

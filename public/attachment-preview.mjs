// ui/features/reader/dom.mjs
var node = (tag, text, className) => {
  const n = document.createElement(tag);
  if (text !== void 0) n.textContent = text;
  if (className) n.className = className;
  return n;
};
var button = (text, label, fn) => {
  const b = node("button", text);
  b.type = "button";
  b.title = label;
  b.setAttribute("aria-label", label);
  b.onclick = fn;
  return b;
};

// ui/pdf-quote.mjs
function quoteSpanIndices(strings, quote) {
  const normalize = (value) => String(value || "").normalize("NFKC").replace(/\s+/gu, "");
  const needle = normalize(quote);
  if (!needle) return [];
  const parts = strings.map(normalize), text = parts.join(""), start = text.indexOf(needle);
  if (start < 0) return [];
  const end = start + needle.length, indices = [];
  let offset = 0;
  parts.forEach((part, index) => {
    if (part.length && offset < end && offset + part.length > start) indices.push(index);
    offset += part.length;
  });
  return indices;
}

// ui/features/reader/tools.mjs
function readerTools({ work, stage, textLayer, marks, resource, attachment, options, go, currentPage }) {
  const index = node("aside", void 0, "reader-index"), aid = node("aside", void 0, "reader-assist");
  index.hidden = aid.hidden = true;
  work.prepend(index);
  work.append(aid);
  const indexButton = button("\u5BFC\u822A", "\u76EE\u5F55\u548C\u5168\u6587\u641C\u7D22", () => toggle(index, indexButton));
  const aiButton = button("\u9605\u8BFB\u52A9\u624B", "\u9009\u6587\u7FFB\u8BD1\u548C\u95EE\u7B54", () => {
    capture();
    toggle(aid, aiButton);
  });
  let graphUI = null;
  const graphButton = button("\u8BC1\u636E\u56FE", "PaperGraph \u8BBA\u6587\u8BC1\u636E\u56FE", async () => {
    if (waiting() || graphUI || graphButton.disabled) return;
    graphButton.disabled = true;
    try {
      const { attachPapergraph } = await import("/papergraph/reader.mjs?v=735e1822ce0d5d78");
      if (waiting()) return;
      graphUI = attachPapergraph({ work, resource, attachment, owner: options.userId, openModel: options.papergraph, locate });
      graphButton.replaceWith(graphUI.trigger);
      graphUI.trigger.click();
    } catch {
      if (!waiting()) {
        graphButton.disabled = false;
        graphButton.title = "\u65E0\u6CD5\u8F7D\u5165\u8BC1\u636E\u56FE\uFF0C\u70B9\u51FB\u91CD\u8BD5";
      }
    }
  });
  graphButton.className = "reader-tool-button";
  graphButton.hidden = true;
  graphButton.disabled = true;
  for (const b of [indexButton, aiButton]) {
    b.className = "reader-tool-button";
    b.disabled = true;
    b.setAttribute("aria-expanded", "false");
  }
  function toggle(panel, trigger) {
    const other = panel === index ? aid : index;
    if (!panel.hidden) {
      panel.hidden = true;
    } else {
      if (!other.hidden) {
        other.hidden = true;
        (other === index ? indexButton : aiButton).setAttribute("aria-expanded", "false");
      }
      panel.hidden = false;
    }
    trigger.setAttribute("aria-expanded", String(!panel.hidden));
  }
  let disposed = false, scan = 0, inputTimer = 0, labels = null, layer = null, layerNonce = 0, painted = null, selection = null, anchor = null, anchorJump = false, job = null;
  const pageLabel = (n) => labels?.[n - 1] && labels[n - 1] !== String(n) ? labels[n - 1] + "\uFF08\u7B2C " + n + " \u9875\uFF09" : "\u7B2C " + n + " \u9875";
  const normalized = (t) => String(t).normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();
  const hint = (message, cls = "reader-hint") => node("p", message, cls);
  const search = node("input");
  search.type = "search";
  search.placeholder = "\u641C\u7D22\u5168\u6587";
  search.setAttribute("aria-label", "\u641C\u7D22 PDF \u6587\u672C");
  const findStatus = hint("");
  findStatus.setAttribute("role", "status");
  const hitList = node("div", void 0, "reader-hit-list"), outline = node("div", void 0, "reader-outline");
  const previous = button("\u2191", "\u4E0A\u4E00\u4E2A\u641C\u7D22\u7ED3\u679C", () => jump(-1)), next = button("\u2193", "\u4E0B\u4E00\u4E2A\u641C\u7D22\u7ED3\u679C", () => jump(1));
  previous.disabled = next.disabled = true;
  const searchbar = node("div", void 0, "reader-searchbar");
  searchbar.append(search, previous, next);
  index.append(searchbar, findStatus, hitList, node("strong", "\u76EE\u5F55"), outline);
  const selectionBox = hint("\u9009\u4E2D\u6587\u5B57\u53EF\u56F4\u7ED5\u9009\u6587\u63D0\u95EE\uFF0C\u672A\u9009\u62E9\u65F6\u4F7F\u7528\u672C\u9875\u3002");
  const clearSelection = button("\u6E05\u9664\u9009\u6587", "\u6E05\u9664\u9009\u6587\uFF0C\u6539\u7528\u672C\u9875", () => {
    setSelection(null);
    selectButton.hidden = true;
  });
  const copy = button("\u590D\u5236\u539F\u6587", "\u590D\u5236\u9009\u4E2D\u6587\u5B57", () => copyText(selection?.text));
  const quote = button("\u590D\u5236\u5F15\u6587", "\u590D\u5236\u539F\u6587\u51FA\u5904", () => {
    if (selection) void copyText("\u201C" + selection.text + "\u201D\n" + (attachment.name || attachment.filename || "PDF") + " \xB7 " + pageLabel(selection.page));
  });
  const excerptNotes = /* @__PURE__ */ new Map();
  const evidence = button("\u4FDD\u5B58\u4E3A\u9879\u76EE\u8BC1\u636E", "\u5C06\u9009\u6587\u5173\u8054\u5230\u7814\u7A76\u95EE\u9898", () => {
    if (selection) options.saveExcerpt?.({ ...selection });
  });
  const excerptNote = button("\u4FDD\u5B58\u6458\u5F55\u7B14\u8BB0", "\u4FDD\u7559\u539F\u6587\u4E0E\u9875\u7801", () => {
    if (!selection || !options.noteAction) return;
    const target = "knowhow-source:" + encodeURIComponent(JSON.stringify({ id: attachment.id, page: selection.page, rects: selection.rects })).replace(/[()]/g, (c) => "%" + c.charCodeAt(0).toString(16));
    const body = "# " + (attachment.name || attachment.filename || "PDF \u6458\u5F55") + "\n\n" + selection.text.split("\n").map((l) => "> " + l).join("\n") + "\n\n[\u7B2C " + selection.page + " \u9875](" + target + ")";
    let action = excerptNotes.get(body);
    if (!action) {
      action = options.noteAction(body);
      excerptNotes.set(body, action);
    }
    result.replaceChildren(action);
    if (!action.disabled) action.click();
  });
  const translate = button("\u7FFB\u8BD1\u9009\u6587", "\u7FFB\u8BD1\u9009\u4E2D\u6587\u5B57", () => void translateText(false));
  const bilingual = button("\u7FFB\u8BD1\u672C\u9875", "\u663E\u793A\u672C\u9875\u53CC\u8BED", () => void translateText(true));
  const language = node("select");
  language.setAttribute("aria-label", "\u8BD1\u6587\u8BED\u8A00");
  for (const [value, label] of [["zh", "\u7B80\u4F53\u4E2D\u6587"], ["en", "English"]]) {
    const opt = node("option", label);
    opt.value = value;
    language.append(opt);
  }
  const question = node("textarea");
  question.rows = 2;
  question.maxLength = 1e3;
  question.placeholder = "\u95EE\u9009\u6587\u6216\u672C\u9875";
  question.setAttribute("aria-label", "\u9605\u8BFB\u95EE\u9898");
  const ask = button("\u63D0\u95EE", "\u57FA\u4E8E\u9009\u6587\u6216\u672C\u9875\u63D0\u95EE", () => void askText());
  const result = node("div", void 0, "reader-assist-result");
  result.setAttribute("aria-live", "polite");
  const heading = node("div", void 0, "reader-assist-heading");
  const closeAssistant = button("\xD7", "\u5173\u95ED\u9605\u8BFB\u52A9\u624B", () => {
    if (!aid.hidden) toggle(aid, aiButton);
    aiButton.focus();
  });
  heading.append(node("strong", "\u9605\u8BFB\u52A9\u624B"), closeAssistant);
  const source = node("section", void 0, "reader-assist-source");
  const sourceHeading = node("div", void 0, "reader-assist-heading");
  sourceHeading.append(node("span", "\u9605\u8BFB\u8303\u56F4"), clearSelection);
  source.append(sourceHeading, selectionBox);
  const composer = node("section", void 0, "reader-assist-section");
  composer.append(node("strong", "\u7406\u89E3\u539F\u6587"), question, ask);
  ask.classList.add("reader-primary");
  const translation = node("details", void 0, "reader-assist-section");
  translation.append(node("summary", "\u7FFB\u8BD1"));
  const translateActions = node("div", void 0, "reader-assist-actions");
  translateActions.append(language, translate, bilingual);
  translation.append(translateActions);
  const excerpts = node("details", void 0, "reader-assist-section");
  excerpts.append(node("summary", "\u6458\u5F55\u4E0E\u5F15\u7528"));
  const actions = node("div", void 0, "reader-assist-actions");
  actions.append(excerptNote, evidence, copy, quote);
  excerpts.append(actions);
  aid.append(heading, source, composer, translation, excerpts, result);
  let hits = [], hitIndex = -1, notedSearch = "", pageCache = /* @__PURE__ */ new Map();
  const sessionSignal = resource.controller.signal;
  const waiting = () => disposed || sessionSignal.aborted;
  async function copyText(t) {
    if (!t) return;
    try {
      await navigator.clipboard.writeText(t);
      if (!disposed) selectionBox.textContent = "\u5DF2\u590D\u5236";
    } catch {
      if (!disposed) selectionBox.textContent = "\u65E0\u6CD5\u590D\u5236\uFF0C\u8BF7\u4F7F\u7528\u7CFB\u7EDF\u590D\u5236";
    }
  }
  function setSelection(value) {
    selection = value;
    selectionBox.textContent = value ? value.text.slice(0, 220) + (value.text.length > 220 ? "\u2026" : "") : "\u9009\u4E2D\u6587\u5B57\u53EF\u56F4\u7ED5\u9009\u6587\u63D0\u95EE\uFF0C\u672A\u9009\u62E9\u65F6\u4F7F\u7528\u672C\u9875\u3002";
    if (value?.text.length > 18e3) selectionBox.append(document.createTextNode(" \xB7 \u7FFB\u8BD1\u6216\u95EE\u7B54\u8BF7\u7F29\u77ED\u9009\u6587"));
    updateControls();
  }
  function updateControls() {
    const hasText = painted?.page === currentPage() && painted.spans?.length, supportedSelection = selection && selection.text.length <= 18e3;
    copy.disabled = quote.disabled = clearSelection.disabled = !selection;
    excerptNote.disabled = !selection || !options.noteAction;
    evidence.disabled = !selection || selection.text.length > 2e3 || !options.saveExcerpt;
    translate.disabled = !options.assist || !supportedSelection || !!job;
    bilingual.disabled = !options.assist || !hasText || !!job;
    ask.disabled = !options.assist || !(selection ? supportedSelection : hasText) || !question.value.trim() || !!job;
  }
  question.oninput = updateControls;
  updateControls();
  const selectButton = button("\u9009\u6587", "\u6253\u5F00\u9009\u4E2D\u6587\u672C\u5DE5\u5177", () => {
    capture();
    if (aid.hidden) toggle(aid, aiButton);
  });
  selectButton.className = "reader-selection-button";
  selectButton.hidden = true;
  work.append(selectButton);
  function capture() {
    if (waiting() || !painted || painted.page !== currentPage()) return;
    const active = document.getSelection?.();
    if (!active || !active.rangeCount || active.isCollapsed || !textLayer.contains(active.anchorNode) || !textLayer.contains(active.focusNode)) return;
    const range = active.getRangeAt(0), text = active.toString().trim();
    if (!text || text.length > 24e3) return;
    const base = marks.getBoundingClientRect(), vp = painted.viewport;
    const rects = [...range.getClientRects()].slice(0, 100).filter((r) => r.width > 0 && r.height > 0).map((r) => [...vp.convertToPdfPoint(r.left - base.left, r.top - base.top), ...vp.convertToPdfPoint(r.right - base.left, r.bottom - base.top)]);
    setSelection({ page: painted.page, text, rects });
    selectButton.hidden = false;
  }
  const captureAfterPointer = () => queueMicrotask(capture);
  stage.addEventListener("pointerup", captureAfterPointer);
  stage.addEventListener("keyup", capture);
  function clearLayer() {
    ++layerNonce;
    layer?.cancel();
    layer = null;
    painted = null;
    textLayer.replaceChildren();
    marks.replaceChildren();
    selectButton.hidden = true;
    updateControls();
  }
  function suspend() {
    if (job) {
      const old = job;
      job = null;
      old.controller.abort();
      result.replaceChildren(...old.previous);
      updateControls();
    }
  }
  function navigate() {
    if (anchor?.page !== currentPage()) anchorJump = false;
    clearLayer();
    suspend();
    setSelection(null);
    result.replaceChildren();
  }
  async function paintText(page, viewport, n) {
    if (waiting() || n !== currentPage()) return;
    const nonce = layerNonce;
    try {
      const local = new resource.lib.TextLayer({ textContentSource: page.streamTextContent({ includeMarkedContent: true }), container: textLayer, viewport });
      layer = local;
      await local.render();
      if (waiting() || nonce !== layerNonce || n !== currentPage()) return;
      painted = { page: n, viewport, spans: local.textDivs, strings: local.textContentItemsStr };
      drawMarks(anchorJump);
      updateControls();
    } catch {
      if (!waiting() && nonce === layerNonce) {
        textLayer.replaceChildren();
        marks.replaceChildren();
        updateControls();
      }
    } finally {
      try {
        page.cleanup();
      } catch {
      }
    }
  }
  function markRect(x, y, w, h, first = false) {
    if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return null;
    const box = node("div", void 0, "reader-mark" + (anchor?.searchRanges ? " reader-search-mark" : "") + (first ? " is-primary" : ""));
    Object.assign(box.style, { left: x + "px", top: y + "px", width: w + "px", height: h + "px" });
    marks.append(box);
    return box;
  }
  function drawMarks(scroll = false) {
    marks.replaceChildren();
    if (!painted || !anchor || anchor.page !== painted.page) return;
    const base = marks.getBoundingClientRect();
    if (!base.width || !base.height) return;
    if (anchor.quote && !anchor.indices) anchor = { ...anchor, indices: quoteSpanIndices(painted.strings, anchor.quote) };
    let first = null;
    if (anchor.rects?.length) {
      for (const [a, b, c, d] of anchor.rects) {
        const [x1, y1] = painted.viewport.convertToViewportPoint(a, b), [x2, y2] = painted.viewport.convertToViewportPoint(c, d);
        const box = markRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1), !first);
        first ||= box;
      }
    } else if (Array.isArray(anchor.indices)) {
      for (const i of anchor.indices) {
        const span = painted.spans[i], match = anchor.searchRanges?.find((hit) => hit.index === i);
        if (!span) continue;
        let rects = [];
        if (match && span.textContent === match.text && span.firstChild?.nodeType === 3 && span.firstChild.length === match.text.length) {
          const range = document.createRange();
          range.setStart(span.firstChild, match.start);
          range.setEnd(span.firstChild, match.end);
          rects = [...range.getClientRects()].filter((r) => r.width && r.height);
        }
        if (!rects.length) rects = [span.getBoundingClientRect()];
        for (const r of rects) {
          const box = markRect(r.left - base.left, r.top - base.top, r.width, r.height, !first);
          first ||= box;
        }
      }
    }
    if (scroll && first) {
      anchorJump = false;
      const r = first.getBoundingClientRect(), s = stage.getBoundingClientRect();
      stage.scrollTop += r.top - s.top - stage.clientHeight / 3;
      stage.scrollLeft += r.left - s.left - stage.clientWidth / 4;
    }
  }
  function locate(value) {
    anchor = value;
    anchorJump = true;
    if (currentPage() !== value.page) go(value.page);
    else drawMarks(true);
  }
  function renderHits() {
    hitList.replaceChildren();
    previous.disabled = next.disabled = !hits.length;
    for (const [i, h] of hits.slice(0, 160).entries()) {
      const b = button(pageLabel(h.page) + " \xB7 " + h.preview, "\u8DF3\u8F6C\u641C\u7D22\u7ED3\u679C", () => choose(i));
      const offset = h.previewOffset;
      b.replaceChildren(document.createTextNode(pageLabel(h.page) + " \xB7 " + h.preview.slice(0, offset)), node("mark", h.preview.slice(offset, offset + h.previewLength), "reader-search-hit"), document.createTextNode(h.preview.slice(offset + h.previewLength)));
      b.setAttribute("aria-current", String(i === hitIndex));
      hitList.append(b);
    }
  }
  function choose(i) {
    if (!hits.length) return;
    hitIndex = (i + hits.length) % hits.length;
    locate(hits[hitIndex]);
    renderHits();
  }
  function jump(delta) {
    choose(hitIndex < 0 ? delta < 0 ? hits.length - 1 : 0 : hitIndex + delta);
  }
  search.oninput = () => {
    clearTimeout(inputTimer);
    const seq = ++scan;
    inputTimer = setTimeout(() => void find(seq), 220);
  };
  search.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (normalized(search.value) === notedSearch && hits.length) jump(e.shiftKey ? -1 : 1);
      else {
        clearTimeout(inputTimer);
        void find(++scan);
      }
    }
  };
  async function pageData(n) {
    if (pageCache.has(n)) return pageCache.get(n);
    const page = await resource.pdf.getPage(n), content = await page.getTextContent();
    const items = content.items.filter((item) => typeof item.str === "string");
    if (pageCache.size < 60 && items.length < 3e3) pageCache.set(n, items);
    return items;
  }
  function pdfSearchOffsets(original, folded) {
    const map = [];
    let start2 = 0, pending = null;
    for (const part of original.match(/\P{M}\p{M}*|\p{M}+/gu) || []) {
      const end = start2 + part.length;
      for (const ch of part.normalize("NFKC").toLowerCase()) {
        if (/\s/u.test(ch)) {
          if (map.length) pending = pending ? [pending[0], end] : [start2, end];
          continue;
        }
        if (pending) {
          map.push(pending);
          pending = null;
        }
        for (let n = ch.length; n > 0; n--) map.push([start2, end]);
      }
      start2 = end;
    }
    return map.length === folded.length ? map : null;
  }
  function matching(items, key, page) {
    const found = [];
    let flat = "", mapping = [], runs = [], prev = null;
    function flush() {
      for (let i = 0; (i = flat.indexOf(key, i)) >= 0 && found.length < 36; i += Math.max(1, key.length)) {
        const indices = [...new Set(mapping.slice(i, i + key.length).filter(Number.isInteger))];
        if (indices.length) {
          const previewStart = Math.max(0, i - 22), searchRanges = [];
          for (const run of runs) {
            const start2 = Math.max(0, i - run.start), end = Math.min(run.value.length, i + key.length - run.start);
            if (start2 >= end) continue;
            const offsets = pdfSearchOffsets(run.text, run.value);
            if (offsets) searchRanges.push({ index: run.index, text: run.text, start: offsets[start2][0], end: offsets[end - 1][1] });
          }
          found.push({ page, indices, searchRanges, preview: flat.slice(previewStart, i + key.length + 48), previewOffset: i - previewStart, previewLength: key.length });
        }
      }
      flat = "";
      mapping = [];
      runs = [];
    }
    for (const [index2, item] of items.entries()) {
      const [a, b, , , x, y] = item.transform || [], sameLine = prev && Math.abs(y - prev.y) <= Math.max(2, Math.abs(a || b || 2) * 0.45);
      if (prev && (!sameLine || x < prev.x - 2 || x > prev.end + Math.max(12, Math.abs(a || b || 0) * 1.2))) flush();
      const v = normalized(item.str);
      if (v) {
        if (flat) {
          flat += " ";
          mapping.push(index2);
        }
        runs.push({ index: index2, start: flat.length, value: v, text: item.str });
        flat += v;
        for (let z = 0; z < v.length; z++) mapping.push(index2);
      }
      prev = { x, y, end: x + (item.width || 0) };
      if (item.hasEOL) flush();
    }
    flush();
    return found;
  }
  async function find(seq) {
    if (waiting() || seq !== scan) return;
    hits = [];
    hitIndex = -1;
    anchor = null;
    anchorJump = false;
    drawMarks();
    renderHits();
    const key = normalized(search.value).slice(0, 180);
    notedSearch = key;
    if (!key) {
      findStatus.textContent = "";
      return;
    }
    findStatus.textContent = "\u641C\u7D22\u4E2D\u2026";
    let missing = 0, capped = false;
    const pdf = resource.pdf;
    for (let n = 1; n <= pdf.numPages; n++) {
      if (waiting() || seq !== scan) return;
      try {
        const items = await pageData(n);
        if (waiting() || seq !== scan) return;
        hits.push(...matching(items, key, n));
        if (hits.length >= 160) {
          hits = hits.slice(0, 160);
          capped = true;
          break;
        }
      } catch {
        missing++;
      }
      if (n % 12 === 0) {
        findStatus.textContent = "\u5DF2\u67E5 " + n + " / " + pdf.numPages + " \u9875";
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
    if (waiting() || seq !== scan) return;
    findStatus.textContent = hits.length + (capped ? "+" : "") + " \u5904" + (missing ? " \xB7 " + missing + " \u9875\u65E0\u6CD5\u8BFB\u53D6" : "");
    renderHits();
  }
  let outlineBudget = 400;
  function renderOutline(entries, parent, depth = 0) {
    if (depth > 7) return;
    for (const entry of entries) {
      if (outlineBudget-- <= 0) return;
      const row = node("div", void 0, "reader-outline-entry");
      if (entry.dest) {
        const b = button(entry.title || "\u672A\u547D\u540D\u5C0F\u8282", "\u8DF3\u8F6C " + (entry.title || "\u5C0F\u8282"), async () => {
          try {
            const pdf = resource.pdf, dest = typeof entry.dest === "string" ? await pdf.getDestination(entry.dest) : entry.dest;
            if (waiting() || !Array.isArray(dest)) return;
            const index2 = Number.isInteger(dest[0]) ? dest[0] : await pdf.getPageIndex(dest[0]);
            if (!waiting()) {
              anchor = null;
              anchorJump = false;
              go(index2 + 1);
              stage.scrollTop = 0;
            }
          } catch {
          }
        });
        row.append(b);
      } else row.append(node("span", entry.title || "\u672A\u547D\u540D\u5C0F\u8282"));
      if (entry.items?.length) renderOutline(entry.items, row, depth + 1);
      parent.append(row);
    }
  }
  function start(pageCounter) {
    indexButton.disabled = aiButton.disabled = graphButton.disabled = false;
    graphButton.hidden = !options.papergraph;
    const pdf = resource.pdf;
    void pdf.getPageLabels().then((values) => {
      if (waiting() || !Array.isArray(values)) return;
      labels = values;
      pageCounter.textContent = pageLabel(currentPage()) + " / " + pdf.numPages;
      if (hits.length) renderHits();
    }).catch(() => {
    });
    void pdf.getOutline().then((entries) => {
      if (waiting()) return;
      if (entries?.length) renderOutline(entries, outline);
      else outline.append(hint("\u6CA1\u6709\u5185\u5D4C\u76EE\u5F55"));
    }).catch(() => {
      if (!waiting()) outline.append(hint("\u65E0\u6CD5\u8BFB\u53D6\u76EE\u5F55"));
    });
  }
  function spansForPage() {
    const segments = [];
    if (!painted || painted.page !== currentPage()) return { segments, partial: false };
    const strings = painted.strings;
    let group = [], parts = [], len = 0, total = 0, partial = false;
    function flush() {
      if (!group.length) return;
      segments.push({ id: "S" + (segments.length + 1), text: parts.join(" "), page: painted.page, indices: group });
      group = [];
      parts = [];
      len = 0;
    }
    for (let i = 0; i < strings.length; i++) {
      const t = String(strings[i] || "").trim();
      if (!t) continue;
      for (let cursor = 0; cursor < t.length; ) {
        if (total >= 17500 || segments.length >= 24) {
          partial = true;
          break;
        }
        if (len >= 1350) flush();
        if (segments.length >= 24) {
          partial = true;
          break;
        }
        const limit = Math.min(t.length - cursor, 17500 - total, 1500 - len - (parts.length ? 1 : 0));
        if (limit <= 0) {
          flush();
          continue;
        }
        parts.push(t.slice(cursor, cursor + limit));
        group.push(i);
        len += limit + 1;
        total += limit + 1;
        cursor += limit;
      }
      if (partial) break;
    }
    flush();
    return { segments, partial };
  }
  const excerpt = () => selection && selection.text.length <= 18e3 ? [{ id: "S1", text: selection.text, page: selection.page, rects: selection.rects }] : [];
  async function request(payload, segments, show) {
    if (waiting() || !options.assist || job || !segments.length) return;
    const controller = new AbortController(), id = { controller, previous: [...result.childNodes] };
    job = id;
    updateControls();
    result.replaceChildren(hint("\u5904\u7406\u4E2D\u2026"), button("\u53D6\u6D88", "\u53D6\u6D88\u672C\u6B21\u9605\u8BFB\u8BF7\u6C42", suspend));
    try {
      const reply = await options.assist({ ...payload, segments: segments.map(({ id: id2, text }) => ({ id: id2, text })) }, controller.signal);
      if (waiting() || job !== id) return;
      const out = typeof reply?.result === "string" ? reply.result.trim() : "";
      if (!out) throw Error("\u6A21\u578B\u6CA1\u6709\u8FD4\u56DE\u6B63\u6587");
      show(out);
    } catch (error) {
      if (!waiting() && job === id) result.replaceChildren(hint(error.message || "\u8BF7\u6C42\u672A\u5B8C\u6210", "reader-hint reader-assist-error"), button("\u91CD\u8BD5", "\u91CD\u65B0\u53D1\u9001\u672C\u6B21\u9605\u8BFB\u8BF7\u6C42", () => request(payload, segments, show)));
    } finally {
      if (job === id) {
        job = null;
        updateControls();
      }
    }
  }
  function keepAnswer(title, out, sources) {
    if (!options.noteAction) return;
    const sections = sources.map((s) => {
      const anchor2 = { page: s.page, ...s.rects ? { rects: s.rects } : { indices: s.indices } };
      const target = "knowhow-source:" + encodeURIComponent(JSON.stringify({ id: attachment.id, ...anchor2 })).replace(/[()]/g, (c) => "%" + c.charCodeAt(0).toString(16));
      return "[" + s.id + " \xB7 \u7B2C " + s.page + " \u9875](" + target + ")\n\n" + s.text.split("\n").map((line) => "> " + line).join("\n");
    });
    const body = ["# " + title, out, "## " + (attachment.name || attachment.filename || "\u6765\u6E90\u6587\u6863"), ...sections].join("\n\n");
    result.append(options.noteAction(body));
  }
  async function translateText(all) {
    const { segments: parts, partial } = all ? spansForPage() : { segments: excerpt(), partial: false };
    if (!parts.length) return;
    const text = parts.map((s) => s.text).join("\n\n").slice(0, 18e3), location = { ...parts[0], indices: all ? parts.flatMap((s) => s.indices) : parts[0].indices };
    await request({ operation: "translate", targetLanguage: language.value }, [{ id: "S1", text }], (out) => {
      const header = button(pageLabel(location.page), "\u5B9A\u4F4D\u8BD1\u6587\u539F\u6587", () => locate(location)), pairs = node("div", void 0, "reader-bilingual");
      for (const [title, value] of [[partial ? "\u672C\u9875\u539F\u6587\u8282\u9009" : all ? "\u672C\u9875\u539F\u6587" : "\u9009\u6587\u539F\u6587", text], ["\u8BD1\u6587", out]]) {
        const pane = node("section");
        pane.append(node("strong", title), node("p", value));
        pairs.append(pane);
      }
      result.replaceChildren(header, ...partial ? [hint("\u672C\u9875\u6587\u5B57\u8F83\u591A\uFF0C\u53EA\u7FFB\u8BD1\u4E86\u53EF\u4F20\u5165\u7684\u524D\u6BB5")] : [], pairs);
      keepAnswer("\u8BD1\u6587", out, [{ ...location, id: "S1", text }]);
    });
  }
  async function askText() {
    const q = question.value.trim();
    if (!q) return;
    const { segments, partial } = selection ? { segments: excerpt(), partial: false } : spansForPage();
    await request({ operation: "ask", question: q }, segments, (out) => {
      const text = node("div", void 0, "reader-reply"), re = /\[(S[1-9]\d{0,2})\]/g;
      let last = 0;
      for (const m of out.matchAll(re)) {
        text.append(document.createTextNode(out.slice(last, m.index)));
        const source2 = segments.find((s) => s.id === m[1]);
        if (source2) {
          const b = button("[" + source2.id + "]", "\u5B9A\u4F4D\u8BC1\u636E\uFF1A" + pageLabel(source2.page), () => locate(source2));
          b.className = "reader-citation";
          text.append(b);
        } else text.append(document.createTextNode(m[0]));
        last = m.index + m[0].length;
      }
      text.append(document.createTextNode(out.slice(last)));
      result.replaceChildren(...partial ? [hint("\u672C\u9875\u6587\u5B57\u8F83\u591A\uFF0C\u56DE\u7B54\u4EC5\u4F9D\u636E\u524D\u6BB5")] : [], text);
      const cited = new Set([...out.matchAll(/\[(S[1-9]\d{0,2})\]/g)].map((m) => m[1]));
      const valid = segments.filter((s) => cited.has(s.id));
      if (!valid.length) result.append(hint("\u56DE\u7B54\u672A\u6807\u6CE8\u53EF\u5B9A\u4F4D\u7684\u539F\u6587\u7247\u6BB5"));
      keepAnswer(q, valid.length ? out : out + "\n\n\u672C\u56DE\u7B54\u672A\u6807\u6CE8\u53EF\u5B9A\u4F4D\u7684\u539F\u6587\u7247\u6BB5\u3002", valid);
    });
  }
  function dispose() {
    disposed = true;
    stage.removeEventListener("pointerup", captureAfterPointer);
    stage.removeEventListener("keyup", capture);
    graphUI?.dispose();
    ++scan;
    clearTimeout(inputTimer);
    job?.controller.abort();
    job = null;
    pageCache.clear();
    clearLayer();
    indexButton.disabled = aiButton.disabled = true;
  }
  return { indexButton, aiButton, graphButton, locate, clearLayer, navigate, start, paintText, pageLabel, dispose, suspend };
}

// ui/attachment-preview.mjs
var MAX_BYTES = 20 * 1024 * 1024;
var MAX_PIXELS = 16 * 1024 * 1024;
function inspect(bytes, name, mime = "") {
  if (!bytes.length || bytes.length > MAX_BYTES) throw Error("\u9644\u4EF6\u4E3A\u7A7A\u6216\u8D85\u8FC7 20 MB");
  const ext = (name || "").split(".").pop().toLowerCase(), v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (start, n) => String.fromCharCode(...bytes.subarray(start, start + n));
  if ((ext === "pdf" || mime === "application/pdf") && /^%PDF-[12]\.\d/.test(ascii(0, 8))) return { type: "pdf" };
  if (["md", "markdown", "txt"].includes(ext) || ["text/markdown", "text/plain"].includes(mime)) {
    try {
      return { type: "text", text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
    } catch {
      throw Error("\u6587\u672C\u9644\u4EF6\u65E0\u6CD5\u6309 UTF-8 \u89E3\u7801");
    }
  }
  let width, height, type;
  if ((ext === "png" || mime === "image/png") && bytes.length >= 33 && bytes.slice(0, 8).every((b, i) => b === [137, 80, 78, 71, 13, 10, 26, 10][i]) && v.getUint32(8) === 13 && ascii(12, 4) === "IHDR") {
    width = v.getUint32(16);
    height = v.getUint32(20);
    type = "image/png";
  } else if ((["jpg", "jpeg"].includes(ext) || mime === "image/jpeg") && bytes[0] === 255 && bytes[1] === 216) {
    let p = 2;
    while (p + 4 <= bytes.length) {
      if (bytes[p++] !== 255) break;
      while (bytes[p] === 255) p++;
      const marker = bytes[p++];
      if (marker === 217 || marker === 218 || p + 2 > bytes.length) break;
      const size = v.getUint16(p);
      if (size < 2 || p + size > bytes.length) break;
      if ([192, 193, 194].includes(marker) && size >= 8) {
        height = v.getUint16(p + 3);
        width = v.getUint16(p + 5);
        type = "image/jpeg";
        break;
      }
      p += size;
    }
  }
  if (!type) throw Error("\u6B64\u6587\u4EF6\u683C\u5F0F\u65E0\u6CD5\u9884\u89C8\uFF0C\u8BF7\u4E0B\u8F7D\u539F\u6587\u4EF6");
  if (!width || !height || width > 16384 || height > 16384 || width * height > MAX_PIXELS) throw Error("\u56FE\u7247\u5C3A\u5BF8\u8FC7\u5927\uFF0C\u65E0\u6CD5\u9884\u89C8");
  return { type, width, height };
}
async function readLimited(response, signal) {
  if (Number(response.headers.get("content-length")) > MAX_BYTES) throw Error("\u9644\u4EF6\u8D85\u8FC7 20 MB");
  const reader = response.body.getReader(), chunks = [];
  let total = 0;
  try {
    while (true) {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > MAX_BYTES) throw Error("\u9644\u4EF6\u8D85\u8FC7 20 MB");
      chunks.push(value);
    }
    const result = new Uint8Array(total);
    let at = 0;
    for (const chunk of chunks) {
      result.set(chunk, at);
      at += chunk.length;
    }
    return result;
  } finally {
    await reader.cancel().catch(() => {
    });
    reader.releaseLock();
  }
}
var sessions = /* @__PURE__ */ new Map();
var thumbnails = /* @__PURE__ */ new Set();
var dormantTabs = /* @__PURE__ */ new Map();
var shell = null;
var tabbar = null;
var libraryTab = null;
var windowTitle = null;
var readerWindow = null;
var current = null;
var owner = null;
var maximized = false;
function activeDocument(id) {
  if (!owner) return;
  try {
    const key = "knowhow-reader:" + owner;
    if (id) sessionStorage.setItem(key, id);
    else sessionStorage.removeItem(key);
  } catch {
  }
}
function rememberTabs() {
  if (!owner) return;
  try {
    sessionStorage.setItem("knowhow-reader-tabs:" + owner, JSON.stringify([...dormantTabs.keys(), ...sessions.keys()].slice(-5)));
  } catch {
  }
}
function restoreTabs(options, activeId) {
  if (!options.findAttachment || sessions.size || dormantTabs.size) return;
  try {
    const ids = JSON.parse(sessionStorage.getItem("knowhow-reader-tabs:" + owner) || "[]");
    if (!Array.isArray(ids)) return;
    for (const id of ids.slice(-5)) {
      if (id === activeId || dormantTabs.has(id)) continue;
      const file = options.findAttachment(id);
      if (!file) continue;
      const wrap = node("div", void 0, "reader-document-tab");
      const tab = button(file.name || file.filename, "\u7EE7\u7EED\u9605\u8BFB", () => options.openAttachment(file));
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-selected", "false");
      wrap.append(tab, button("\xD7", "\u5173\u95ED\u6587\u4EF6", () => {
        wrap.remove();
        dormantTabs.delete(id);
        rememberTabs();
      }));
      tabbar.append(wrap);
      dormantTabs.set(id, wrap);
    }
  } catch {
  }
}
function readPosition(owner2, id) {
  try {
    return JSON.parse(localStorage.getItem("knowhow-page:" + owner2 + ":" + id)) || {};
  } catch {
    return {};
  }
}
function readerMode(open) {
  document.body.classList?.toggle("attachment-reader-open", open);
  if (shell) {
    shell.className = "attachment-reader" + (open ? " is-reading" : "") + (maximized ? " reader-maximized" : "");
    shell.hidden = !open;
    if (open && !shell.open) shell.showModal();
    else if (!open && shell.open) shell.close();
  }
}
function isPreviewOpen() {
  return Boolean(current && shell && !shell.hidden);
}
function showLibrary() {
  activeDocument(null);
  current?.suspend?.();
  current = null;
  readerMode(false);
  if (windowTitle) windowTitle.textContent = "\u6211\u7684\u6587\u5E93";
  for (const s of sessions.values()) {
    s.panel.hidden = true;
    s.tab.setAttribute("aria-selected", "false");
  }
  libraryTab?.setAttribute("aria-selected", "true");
}
function closePreview() {
  readerMode(false);
  dormantTabs.clear();
  for (const dispose of [...thumbnails]) dispose();
  for (const s of [...sessions.values()]) s.close();
  shell?.remove();
  shell = tabbar = libraryTab = windowTitle = readerWindow = null;
  owner = null;
  maximized = false;
  readerMode(false);
}
function ensureShell(userId) {
  if (owner !== null && owner !== userId) closePreview();
  owner = userId;
  if (shell) return;
  shell = node("dialog", void 0, "attachment-reader");
  shell.setAttribute("aria-label", "\u6587\u4EF6\u9605\u8BFB\u5668");
  shell.addEventListener("cancel", (event) => {
    event.preventDefault();
    showLibrary();
  });
  const window2 = node("div", void 0, "reader-window");
  readerWindow = window2;
  const titlebar = node("div", void 0, "reader-titlebar");
  const lights = node("div", void 0, "reader-lights");
  const closeLight = button("", "\u5173\u95ED\u9605\u8BFB\u5668", closePreview);
  closeLight.className = "reader-light reader-light-close";
  const minLight = button("", "\u6536\u8D77\u5230\u6211\u7684\u6587\u5E93", showLibrary);
  minLight.className = "reader-light reader-light-min";
  const maxLight = button("", "\u5168\u5C4F\u9605\u8BFB", () => {
    maximized = !maximized;
    shell.classList?.toggle("reader-maximized", maximized);
    maxLight.setAttribute("aria-pressed", String(maximized));
  });
  maxLight.className = "reader-light reader-light-max";
  maxLight.setAttribute("aria-pressed", "false");
  lights.append(closeLight, minLight, maxLight);
  windowTitle = node("span", "\u6587\u4EF6\u9605\u8BFB\u5668", "reader-window-title");
  windowTitle.id = "readerWindowTitle";
  titlebar.append(lights, windowTitle, node("span", void 0, "reader-titlebar-spacer"));
  tabbar = node("div", void 0, "reader-tabs");
  tabbar.setAttribute("role", "tablist");
  libraryTab = button("\u25A5 \u6211\u7684\u6587\u5E93", "\u8FD4\u56DE\u6211\u7684\u6587\u5E93", showLibrary);
  libraryTab.className = "reader-library-tab";
  libraryTab.setAttribute("role", "tab");
  tabbar.append(libraryTab);
  window2.append(titlebar, tabbar);
  shell.append(window2);
  const main = document.querySelector?.("main") || document.body;
  if (main.prepend) main.prepend(shell);
  else main.append(shell);
}
function activate(s) {
  if (current !== s) current?.suspend?.();
  current = s;
  activeDocument(s.id);
  readerMode(true);
  if (windowTitle) windowTitle.textContent = s?.name || "\u6587\u4EF6\u9605\u8BFB\u5668";
  libraryTab.setAttribute("aria-selected", "false");
  for (const entry of sessions.values()) {
    entry.panel.hidden = entry !== s;
    entry.tab.setAttribute("aria-selected", String(entry === s));
  }
  s.paint?.();
}
function makeResource(attachment, { userId, onExpired, fetcher = fetch, loadPDF = () => import("/pdfjs/pdf.mjs") } = {}) {
  const controller = new AbortController();
  let loading = null, bitmap = null, closed = false;
  const resource = { controller, pdf: null, lib: null, bitmap: null, info: null, close() {
    if (closed) return;
    closed = true;
    controller.abort();
    bitmap?.close();
    bitmap = null;
    void loading?.destroy().catch(() => {
    });
    resource.pdf = resource.bitmap = null;
  } };
  resource.ready = (async () => {
    const response = await fetcher("/api/attachments/" + encodeURIComponent(attachment.id), { credentials: "same-origin", redirect: "manual", cache: "no-store", headers: { "X-PKM-User": userId }, signal: controller.signal });
    if (response.status === 401 || response.type === "opaqueredirect") {
      onExpired?.();
      throw Error("\u767B\u5F55\u5DF2\u53D8\u5316\uFF0C\u8BF7\u91CD\u65B0\u767B\u5F55");
    }
    if (response.status === 403 || response.status === 409) {
      const detail = await response.json().catch(() => null);
      if (detail?.code === "account_changed" || detail?.code === "authentication_required") onExpired?.();
      throw Error(detail?.error || "\u6CA1\u6709\u6743\u9650\u6253\u5F00\u8FD9\u4E2A\u6587\u4EF6");
    }
    if (response.status === 404) throw Error("\u8FD9\u4E2A\u9644\u4EF6\u5DF2\u79FB\u9664\uFF0C\u6216\u4E91\u7AEF\u6CA1\u6709\u627E\u5230\u539F\u6587\u4EF6");
    if (!response.ok) throw Error("\u9644\u4EF6\u65E0\u6CD5\u8BFB\u53D6\uFF0C\u8BF7\u91CD\u65B0\u6253\u5F00\u8D44\u6599");
    const bytes = await readLimited(response, controller.signal);
    if (closed) throw new DOMException("Aborted", "AbortError");
    const info = inspect(bytes, attachment.name || attachment.filename, (attachment.mime || "").toLowerCase());
    resource.info = info;
    if (info.type === "pdf") {
      const lib = await loadPDF();
      if (closed) throw new DOMException("Aborted", "AbortError");
      lib.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.mjs";
      loading = lib.getDocument({ data: bytes, isEvalSupported: false, enableXfa: false, useWasm: false, useWorkerFetch: false, disableFontFace: true, isOffscreenCanvasSupported: false, isImageDecoderSupported: false, maxImageSize: MAX_PIXELS, canvasMaxAreaInBytes: 32 * 1024 * 1024, disableAutoFetch: true, disableStream: true, disableRange: true, stopAtErrors: true, cMapUrl: "/pdfjs/cmaps/", cMapPacked: true, standardFontDataUrl: "/pdfjs/standard_fonts/", wasmUrl: "/pdfjs/decoders/" });
      loading.onPassword = () => {
        resource.passwordProtected = true;
        resource.close();
      };
      const pdf = await loading.promise;
      if (closed) throw Error(resource.passwordProtected ? "\u52A0\u5BC6 PDF \u8BF7\u4E0B\u8F7D\u540E\u67E5\u770B" : "\u9884\u89C8\u5DF2\u5173\u95ED");
      if (pdf.numPages > 500) throw Error("PDF \u8D85\u8FC7 500 \u9875\uFF0C\u8BF7\u4E0B\u8F7D\u67E5\u770B");
      resource.pdf = pdf;
      resource.lib = lib;
    } else if (info.type !== "text") {
      const decoded = await createImageBitmap(new Blob([bytes], { type: info.type }));
      if (closed) {
        decoded.close();
        throw new DOMException("Aborted", "AbortError");
      }
      bitmap = decoded;
      if (bitmap.width * bitmap.height > MAX_PIXELS) throw Error("\u56FE\u7247\u5C3A\u5BF8\u8FC7\u5927\uFF0C\u65E0\u6CD5\u9884\u89C8");
      resource.bitmap = bitmap;
    }
    return resource;
  })();
  return resource;
}
function mountAttachmentInfo(host, attachment, options = {}) {
  const frame = node("button", void 0, "attachment-thumbnail");
  frame.type = "button";
  frame.title = "\u6253\u5F00\u6587\u4EF6\u9605\u8BFB\u5668";
  frame.setAttribute("aria-label", "\u6253\u5F00 " + (attachment.name || attachment.filename || "\u9644\u4EF6"));
  const canvas = node("canvas");
  canvas.setAttribute("aria-label", "\u9644\u4EF6\u9996\u9875\u7F29\u7565\u56FE");
  const status = node("span", "\u6B63\u5728\u8F7D\u5165\u9996\u9875\u2026", "attachment-thumbnail-status");
  status.setAttribute("role", "status");
  frame.append(canvas, status);
  host.append(frame);
  const resource = makeResource(attachment, options);
  let disposed = false, renderTask = null;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    clearTimeout(timer);
    renderTask?.cancel();
    resource.close();
    canvas.width = canvas.height = 0;
    frame.remove();
    thumbnails.delete(dispose);
  };
  const fail = (message) => {
    if (disposed) return;
    clearTimeout(timer);
    renderTask?.cancel();
    resource.close();
    canvas.width = canvas.height = 0;
    status.textContent = message;
    status.setAttribute("role", "alert");
    options.onError?.(message);
  };
  const timer = setTimeout(() => fail("\u9996\u9875\u9884\u89C8\u8D85\u65F6\uFF0C\u70B9\u51FB\u6253\u5F00\u91CD\u8BD5"), 3e4);
  thumbnails.add(dispose);
  frame.onclick = () => {
    if (!disposed) (options.onOpen || (() => openPreview(attachment, options)))();
  };
  void resource.ready.then(async (r) => {
    if (disposed || r.controller.signal.aborted) return;
    if (r.pdf) {
      const page = await r.pdf.getPage(1);
      if (disposed || r.controller.signal.aborted) return;
      const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
      const base = page.getViewport({ scale: 1 }), scale = Math.min(2, Math.max(240, host.clientWidth || 320) / base.width, Math.sqrt(2 * 1024 * 1024 / (dpr * dpr * base.width * base.height)));
      const viewport = page.getViewport({ scale });
      if (!Number.isFinite(viewport.width) || !Number.isFinite(viewport.height) || viewport.width <= 0 || viewport.height <= 0 || viewport.width * dpr > 16384 || viewport.height * dpr > 16384) throw Error("\u65E0\u6548\u9875\u9762\u5C3A\u5BF8");
      canvas.width = Math.ceil(viewport.width * dpr);
      canvas.height = Math.ceil(viewport.height * dpr);
      canvas.style.width = Math.round(viewport.width) + "px";
      canvas.style.height = Math.round(viewport.height) + "px";
      renderTask = page.render({ canvasContext: canvas.getContext("2d"), viewport, transform: dpr === 1 ? null : [dpr, 0, 0, dpr, 0, 0], annotationMode: 0 });
      await renderTask.promise;
      page.cleanup();
      if (!disposed) options.onMetadata?.({ numPages: r.pdf.numPages, type: "pdf" });
    } else if (r.info.type === "text") {
      canvas.hidden = true;
      frame.append(node("span", r.info.text.slice(0, 140), "attachment-thumbnail-status"));
      options.onMetadata?.({ type: "text", numPages: 1 });
    } else {
      canvas.width = r.bitmap.width;
      canvas.height = r.bitmap.height;
      canvas.getContext("2d").drawImage(r.bitmap, 0, 0);
      if (!disposed) options.onMetadata?.({ ...r.info, numPages: 1 });
    }
    if (!disposed && !r.controller.signal.aborted) {
      status.hidden = true;
      clearTimeout(timer);
      resource.close();
    }
  }).catch((error) => {
    if (!disposed) fail(error.message || "\u9996\u9875\u65E0\u6CD5\u9884\u89C8\uFF0C\u70B9\u51FB\u6253\u5F00\u91CD\u8BD5");
  });
  return dispose;
}
async function openPreview(attachment, options = {}) {
  ensureShell(options.userId);
  const id = String(attachment.id);
  restoreTabs(options, id);
  if (dormantTabs.has(id)) {
    dormantTabs.get(id).remove();
    dormantTabs.delete(id);
  }
  if (dormantTabs.size && sessions.size + dormantTabs.size >= 5 && !sessions.has(id)) {
    const oldest = dormantTabs.keys().next().value;
    dormantTabs.get(oldest).remove();
    dormantTabs.delete(oldest);
  }
  if (sessions.has(id)) {
    const prior = sessions.get(id);
    if (!prior.failed?.()) {
      activate(prior);
      if (options.anchor) prior.jump(options.anchor);
      return;
    }
    prior.close();
  }
  if (sessions.size >= 5) sessions.values().next().value.close();
  ensureShell(options.userId);
  const panel = node("div", void 0, "reader-panel"), tabWrap = node("div", void 0, "reader-document-tab"), tab = button("\u25B1 " + (attachment.name || attachment.filename || "\u9644\u4EF6"), "\u5207\u6362\u6587\u4EF6", () => activate(session));
  tab.setAttribute("role", "tab");
  const status = node("p", "\u6B63\u5728\u8F7D\u5165\u2026", "reader-status");
  status.setAttribute("role", "status");
  const toolbar = node("div", void 0, "reader-toolbar");
  toolbar.setAttribute("aria-label", "\u6587\u4EF6\u9605\u8BFB\u5DE5\u5177");
  const work = node("div", void 0, "reader-work");
  const stage = node("div", void 0, "reader-stage");
  stage.tabIndex = 0;
  const surface = node("div", void 0, "reader-sheet"), canvas = node("canvas");
  canvas.setAttribute("aria-label", "\u9644\u4EF6\u9875\u9762\u9884\u89C8");
  const textLayer = node("div", void 0, "reader-text-layer"), marks = node("div", void 0, "reader-marks");
  marks.setAttribute("aria-hidden", "true");
  surface.append(canvas, textLayer, marks);
  stage.append(surface);
  work.append(stage);
  panel.append(toolbar, status, work);
  (readerWindow || shell).append(panel);
  tabbar.append(tabWrap);
  let closed = false, failed = false, pageNo = 1, zoom = 1, fitMode = "width", renderTask = null, rendering = false, pending = false, timer, resizeObserver;
  const position = readPosition(options.userId, id);
  pageNo = Number.isSafeInteger(position.page) && position.page > 0 ? position.page : 1;
  zoom = Number.isFinite(position.zoom) ? Math.min(3, Math.max(0.5, position.zoom)) : 1;
  fitMode = position.fitMode === "page" ? "page" : "width";
  let requestedAnchor = options.anchor, restoreScroll = !requestedAnchor;
  stage.addEventListener("scroll", () => {
    if (!restoreScroll) rememberPosition();
  }, { passive: true });
  function rememberPosition() {
    if (!closed && !failed && current === session) try {
      localStorage.setItem("knowhow-last-reader:" + options.userId, id);
      localStorage.setItem("knowhow-page:" + options.userId + ":" + id, JSON.stringify({ page: pageNo, zoom, fitMode, top: stage.scrollTop, left: stage.scrollLeft }));
    } catch {
    }
  }
  const resource = makeResource(attachment, options);
  const close = () => {
    if (closed) return;
    closed = true;
    reader.dispose();
    clearTimeout(timer);
    resizeObserver?.disconnect();
    renderTask?.cancel();
    resource.close();
    canvas.width = canvas.height = 0;
    panel.remove();
    tabWrap.remove();
    sessions.delete(id);
    rememberTabs();
    if (current === session) showLibrary();
    if (!sessions.size && !dormantTabs.size) {
      shell?.remove();
      shell = tabbar = libraryTab = null;
      readerMode(false);
    }
  };
  const reader = readerTools({ work, stage, textLayer, marks, resource, attachment, options, go, currentPage: () => pageNo });
  const session = { id, jump(value) {
    requestedAnchor = value;
    if (resource.pdf) {
      reader.locate(value);
      requestedAnchor = null;
    }
  }, name: attachment.name || attachment.filename || "\u9644\u4EF6", panel, tab, close, failed: () => failed, suspend: reader.suspend, paint: () => {
    if (resource.pdf || resource.bitmap || resource.info?.type === "text") void paint();
  } };
  sessions.set(id, session);
  rememberTabs();
  tabWrap.append(tab, button("\xD7", "\u5173\u95ED " + (attachment.name || attachment.filename || "\u9644\u4EF6"), close));
  activate(session);
  const fail = (message) => {
    if (closed || failed) return;
    failed = true;
    clearTimeout(timer);
    renderTask?.cancel();
    resource.close();
    canvas.width = canvas.height = 0;
    status.hidden = false;
    status.textContent = message;
    status.setAttribute("role", "alert");
    controls.forEach((b) => b.disabled = true);
    reader.dispose();
  };
  const armTimeout = () => {
    clearTimeout(timer);
    timer = setTimeout(() => fail("\u9884\u89C8\u8D85\u65F6\uFF0C\u8BF7\u5173\u95ED\u540E\u91CD\u8BD5\u6216\u4E0B\u8F7D"), 3e4);
  };
  armTimeout();
  const previous = button("\u2303", "\u4E0A\u4E00\u9875", () => go(pageNo - 1)), next = button("\u2304", "\u4E0B\u4E00\u9875", () => go(pageNo + 1));
  const pageInput = node("input");
  pageInput.type = "number";
  pageInput.min = "1";
  pageInput.value = "1";
  pageInput.setAttribute("aria-label", "\u9875\u7801");
  pageInput.onchange = () => go(Number(pageInput.value));
  const pages = node("span", "/ \u2014", "reader-page-count");
  pages.setAttribute("aria-live", "polite");
  const zoomLabel = node("span", "100%", "reader-zoom-label");
  const minus = button("\u2212", "\u7F29\u5C0F", () => {
    zoom = Math.max(0.5, zoom - 0.25);
    void paint();
  }), plus = button("\uFF0B", "\u653E\u5927", () => {
    zoom = Math.min(3, zoom + 0.25);
    void paint();
  });
  const fitWidth = button("\u2194", "\u9002\u5408\u5BBD\u5EA6", () => {
    fitMode = "width";
    zoom = 1;
    void paint();
  }), fitPage = button("\u25A3", "\u9002\u5408\u6574\u9875", () => {
    fitMode = "page";
    zoom = 1;
    void paint();
  });
  const download = node("a", "\u2193 \u4E0B\u8F7D\u539F\u6587\u4EF6", "reader-download");
  download.href = "/api/attachments/" + encodeURIComponent(attachment.id);
  download.download = attachment.name || attachment.filename || "";
  const controls = [previous, next, pageInput, minus, plus, fitWidth, fitPage];
  controls.forEach((b) => b.disabled = true);
  toolbar.append(minus, plus, fitWidth, fitPage, zoomLabel, node("span", "", "reader-separator"), previous, next, pageInput, pages, reader.indexButton, reader.aiButton, reader.graphButton, download);
  function go(value) {
    if (!resource.pdf || !Number.isInteger(value) || value < 1 || value > resource.pdf.numPages) {
      pageInput.value = String(pageNo);
      return;
    }
    if (value !== pageNo) {
      pageNo = value;
      reader.navigate();
      stage.scrollTop = 0;
    }
    void paint();
  }
  async function paint() {
    if (closed || failed) return;
    if (rendering) {
      pending = true;
      return;
    }
    rendering = true;
    armTimeout();
    controls.forEach((b) => b.disabled = true);
    try {
      const pdf = resource.pdf, bitmap = resource.bitmap;
      if (pdf) {
        const paintedPage = pageNo, page = await pdf.getPage(paintedPage);
        if (closed || failed) return;
        const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
        const base = page.getViewport({ scale: 1 });
        const widthFit = Math.min(1.5, Math.max(240, stage.clientWidth - 48) / base.width), heightFit = Math.max(180, (stage.clientHeight || 800) - 48) / base.height;
        const fit = fitMode === "page" ? Math.min(widthFit, heightFit) : widthFit;
        const scale = Math.min(fit * zoom, Math.sqrt(8 * 1024 * 1024 / (dpr * dpr * base.width * base.height)));
        const viewport = page.getViewport({ scale });
        if (!Number.isFinite(viewport.width) || viewport.width <= 0 || viewport.height <= 0 || viewport.width * dpr > 16384 || viewport.height * dpr > 16384) throw Error("\u65E0\u6548\u9875\u9762\u5C3A\u5BF8");
        surface.classList.add("reader-pdf-sheet");
        surface.style.width = viewport.width + "px";
        surface.style.height = viewport.height + "px";
        surface.style.setProperty("--total-scale-factor", String(viewport.scale * viewport.userUnit));
        canvas.width = Math.ceil(viewport.width * dpr);
        canvas.height = Math.ceil(viewport.height * dpr);
        canvas.style.width = viewport.width + "px";
        canvas.style.height = viewport.height + "px";
        reader.clearLayer();
        renderTask = page.render({ canvasContext: canvas.getContext("2d"), viewport, transform: dpr === 1 ? null : [dpr, 0, 0, dpr, 0, 0], annotationMode: 0 });
        await renderTask.promise;
        if (closed || failed) return;
        if (paintedPage === pageNo) void reader.paintText(page, viewport, paintedPage);
        else page.cleanup();
        pages.textContent = reader.pageLabel(paintedPage) + " / " + pdf.numPages;
        pageInput.max = String(pdf.numPages);
        pageInput.value = String(pageNo);
        zoomLabel.textContent = Math.round(scale * 100) + "%";
      } else if (bitmap) {
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        canvas.getContext("2d").drawImage(bitmap, 0, 0);
        const widthFit = Math.min(1, Math.max(240, stage.clientWidth - 48) / bitmap.width), heightFit = Math.max(180, (stage.clientHeight || 800) - 48) / bitmap.height;
        const fit = fitMode === "page" ? Math.min(widthFit, heightFit) : widthFit;
        canvas.style.width = Math.round(bitmap.width * fit * zoom) + "px";
        pages.textContent = "/ 1";
        zoomLabel.textContent = Math.round(fit * zoom * 100) + "%";
      }
      if (resource.info?.type === "text") {
        let pre = surface.querySelector("pre");
        if (!pre) {
          pre = node("pre", resource.info.text);
          pre.style.whiteSpace = "pre-wrap";
          pre.style.overflowWrap = "anywhere";
          surface.replaceChildren(pre);
        }
        pre.style.fontSize = zoom + "em";
        pages.textContent = "/ 1";
        zoomLabel.textContent = Math.round(zoom * 100) + "%";
      }
      if (!closed && !failed) {
        if (restoreScroll) {
          restoreScroll = false;
          stage.scrollTop = Number(position.top) || 0;
          stage.scrollLeft = Number(position.left) || 0;
        }
        rememberPosition();
        status.hidden = true;
        clearTimeout(timer);
      }
    } catch {
      if (!closed && !failed) fail("\u65E0\u6CD5\u9884\u89C8\u6B64\u9644\u4EF6\uFF0C\u8BF7\u4E0B\u8F7D\u67E5\u770B");
    } finally {
      rendering = false;
      if (!closed && !failed) {
        controls.forEach((b) => b.disabled = false);
        previous.disabled = !resource.pdf || pageNo <= 1;
        next.disabled = !resource.pdf || pageNo >= resource.pdf.numPages;
        pageInput.disabled = !resource.pdf;
        minus.disabled = zoom <= 0.5;
        plus.disabled = zoom >= 3;
        fitWidth.setAttribute("aria-pressed", String(fitMode === "width"));
        fitPage.setAttribute("aria-pressed", String(fitMode === "page"));
        if (pending) {
          pending = false;
          void paint();
        }
      }
    }
  }
  stage.onkeydown = (e) => {
    if (e.key === "PageDown") {
      e.preventDefault();
      go(pageNo + 1);
    } else if (e.key === "PageUp") {
      e.preventDefault();
      go(pageNo - 1);
    }
  };
  if (typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver(() => {
      if (current === session && (resource.pdf || resource.bitmap)) void paint();
    });
    resizeObserver.observe(stage);
  }
  try {
    await resource.ready;
    if (closed || failed) return;
    if (resource.pdf) {
      pageNo = Math.min(pageNo, resource.pdf.numPages);
      reader.start(pages);
      if (requestedAnchor) {
        const value = requestedAnchor;
        requestedAnchor = null;
        reader.locate(value);
      }
    } else pageNo = 1;
    await paint();
  } catch (error) {
    if (!closed && !failed) fail(resource.passwordProtected ? "\u52A0\u5BC6 PDF \u8BF7\u4E0B\u8F7D\u540E\u67E5\u770B" : error.name === "AbortError" ? "\u9884\u89C8\u5DF2\u53D6\u6D88\uFF0C\u8BF7\u91CD\u8BD5" : error.message || "\u65E0\u6CD5\u9884\u89C8\u6B64\u9644\u4EF6\uFF0C\u8BF7\u4E0B\u8F7D\u67E5\u770B");
  }
}
if (typeof window !== "undefined") {
  window.addEventListener("popstate", closePreview);
}
export {
  MAX_BYTES,
  MAX_PIXELS,
  closePreview,
  inspect,
  isPreviewOpen,
  mountAttachmentInfo,
  openPreview,
  readLimited,
  showLibrary
};

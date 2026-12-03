/*
 * Bounded JSON Canvas 1.0 append planner for KnowHow, schemaVersion 2.
 * Spec: https://jsoncanvas.org/spec/1.0/ (2024-03-11).
 * Static source review only. Runtime and interoperability are unverified.
 * No invocation, DOM, network, storage, clock, randomness, or owner/session access.
 * All objects passed to this API must be ordinary immutable JSON data, not Proxies.
 */
export function createKnowHowCanvasImportPlanner() {
  const MAX_BYTES = 6 * 1024 * 1024;
  const MAX_ENVELOPE_BYTES = 7 * 1024 * 1024;
  const MAX_RECORDS = 10000, MAX_DEPTH = 64, MAX_DIAGNOSTICS = 200;
  const PALETTE = new Set(['#f7e8a4', '#cfe8ff', '#d9f2d9', '#f6d5e8', '#e5dcff']);
  const NODE_BASE_KEYS = ['id', 'type', 'x', 'y', 'width', 'height', 'color'];
  const NODE_KEYS = new Map([
    ['text', new Set([...NODE_BASE_KEYS, 'text'])],
    ['group', new Set([...NODE_BASE_KEYS, 'label', 'background', 'backgroundStyle'])],
    ['file', new Set([...NODE_BASE_KEYS, 'file', 'subpath'])],
    ['link', new Set([...NODE_BASE_KEYS, 'url'])],
  ]);
  const EDGE_KEYS = new Set(['id', 'fromNode', 'toNode', 'fromSide', 'toSide', 'fromEnd', 'toEnd', 'color', 'label']);
  const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
  const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const boundedText = (value, max) => typeof value === 'string' && value.length <= max;
  const identity = value => boundedText(value, 200) && value.trim().length > 0;
  const bytes = value => new TextEncoder().encode(value).byteLength;
  const pathKey = (path, key) => path + '[' + JSON.stringify(key.slice(0, 100)) + ']';

  function report() {
    return {
      stage: 'json-canvas-append-plan', ok: false, status: 'blocked',
      verification: 'static-source-review-only; runtime-and-interoperability-unverified',
      mutationPermission: 'not-evaluated',
      blockerCount: 0, noticeCount: 0, blockers: [], notices: [],
      blockersTruncated: false, noticesTruncated: false,
      counts: {
        source: {nodes: 0, text: 0, group: 0, file: 0, link: 0, other: 0, edges: 0},
        existing: null, added: null, resulting: null,
      },
      sourceByteLength: null, baseStateByteLength: null,
      candidateByteLength: null, envelopeByteLength: null,
      candidate: null, added: null, allocatedIds: null, idMap: null,
      hasAdditions: false, parentId: null, expectedRevision: null,
      allocation: null,
    };
  }
  function diagnostic(result, severity, code, path, message) {
    const countKey = severity === 'blocker' ? 'blockerCount' : 'noticeCount';
    const listKey = severity === 'blocker' ? 'blockers' : 'notices';
    result[countKey]++;
    if (result[listKey].length < MAX_DIAGNOSTICS) result[listKey].push({code, path, message});
    else result[listKey + 'Truncated'] = true;
  }
  const block = (result, code, path, message) => diagnostic(result, 'blocker', code, path, message);
  const notice = (result, code, path, message) => diagnostic(result, 'notice', code, path, message);

  function unknownKeys(value, allowed, path, result) {
    for (const key of Object.keys(value)) {
      if (!allowed.has(key)) block(result, 'unsupported_property', pathKey(path, key),
        'This property has no supported destination. The entire file is blocked; it will not be discarded.');
    }
  }

  // Every numeric field in the supported source subset is integer geometry.
  // Check the decimal token itself: JSON.parse can otherwise turn a fraction
  // into an integer through rounding or underflow. This permits exact integral
  // forms such as decimal/exponent spellings without a huge BigInt allocation.
  // null means invalid number grammar; the full JSON parser reports syntax.
  function exactIntegerToken(token) {
    const match = /^(-?)(0|[1-9][0-9]*)(?:\.([0-9]+))?(?:[eE]([+-]?)([0-9]+))?$/.exec(token);
    if (!match) return null;
    const fraction = match[3] || '', digits = match[2] + fraction;
    let first = 0, end = digits.length;
    while (first < end && digits[first] === '0') first++;
    if (first === end) return true;
    while (end > first && digits[end - 1] === '0') end--;
    const exponentDigits = (match[5] || '0').replace(/^0+/, '') || '0';
    // At most MAX_BYTES coefficient digits can offset an exponent. A larger
    // magnitude cannot yield a nonzero safe integer within this input bound.
    if (exponentDigits.length > 7) return false;
    const magnitude = Number(exponentDigits);
    if (magnitude > MAX_BYTES + 16) return false;
    const exponent = match[4] === '-' ? -magnitude : magnitude;
    const scale = exponent - fraction.length + digits.length - end;
    const integerLength = end - first + scale;
    if (scale < 0 || integerLength > 16) return false;
    const integerDigits = digits.slice(first, end) + '0'.repeat(scale);
    return integerLength < 16 || integerDigits <= '9007199254740991';
  }

  function parseSource(source, result) {
    if (typeof source !== 'string' || source.length > MAX_BYTES) {
      block(result, 'input_size', '$', 'Expected a JSON string of at most 6 MiB UTF-8.');
      return null;
    }
    result.sourceByteLength = bytes(source);
    if (result.sourceByteLength > MAX_BYTES) {
      block(result, 'input_size', '$', 'The source exceeds 6 MiB UTF-8.');
      return null;
    }
    // Scan nesting, decoded object keys, and exact numeric values before the
    // full parse. JSON.parse still determines syntax. Nothing is repaired.
    const stack = [];
    try {
      for (let i = 0; i < source.length; i++) {
        const char = source[i];
        if (char === '"') {
          const start = i;
          for (i++; i < source.length; i++) {
            if (source[i] === '\\') i++;
            else if (source[i] === '"') break;
          }
          const frame = stack[stack.length - 1];
          if (frame && frame.keys && frame.keyExpected) {
            const key = JSON.parse(source.slice(start, i + 1));
            if (frame.keys.has(key)) {
              block(result, 'duplicate_property', '$', 'A JSON object repeats a decoded property name near character ' + start + '.');
              return null;
            }
            frame.keys.add(key);
            frame.keyExpected = false;
          }
        } else if (char === '-' || (char >= '0' && char <= '9')) {
          const start = i;
          while (i + 1 < source.length && '0123456789.eE+-'.includes(source[i + 1])) i++;
          if (exactIntegerToken(source.slice(start, i + 1)) === false) {
            block(result, 'numeric_precision', '$', 'A numeric token near character ' + start + ' is not an exact safe integer. Fractional, rounded, overflowed, or underflowed geometry is not imported.');
            return null;
          }
        } else if (char === '{' || char === '[') {
          stack.push(char === '{' ? {keys: new Set(), keyExpected: true} : {});
          if (stack.length > MAX_DEPTH) {
            block(result, 'json_depth', '$', 'JSON nesting exceeds 64 container levels.');
            return null;
          }
        } else if (char === '}' || char === ']') stack.pop();
        else if (char === ',' && stack.length && stack[stack.length - 1].keys) {
          stack[stack.length - 1].keyExpected = true;
        }
      }
      const value = JSON.parse(source);
      if (!record(value)) {
        block(result, 'root_object', '$', 'JSON Canvas requires an object root.');
        return null;
      }
      return value;
    } catch {
      block(result, 'invalid_json', '$', 'The source is not valid JSON.');
      return null;
    }
  }

  // Establish a bounded, side-effect-free JSON-data contract before stringify.
  // This is not backend schema validation. It rejects accessors, custom objects,
  // sparse arrays and cycles instead of invoking getters/toJSON or losing data.
  // Count the compact serialized size while walking, stopping at the byte cap.
  function measurePlainJSON(value, result, path) {
    const ancestors = new Set();
    let total = 0;
    function add(length) {
      total += length;
      if (total > MAX_BYTES) throw {code: 'state_size', path, message: 'The state exceeds 6 MiB UTF-8.'};
    }
    function fail(at, message) { throw {code: 'state_json_data', path: at, message}; }
    function stringSize(text, at) {
      if (text.length > MAX_BYTES) fail(at, 'A state string exceeds the bounded JSON-data limit.');
      add(bytes(JSON.stringify(text)));
    }
    function visit(item, at, depth) {
      if (item === null) { add(4); return; }
      if (typeof item === 'string') { stringSize(item, at); return; }
      if (typeof item === 'boolean') { add(item ? 4 : 5); return; }
      if (typeof item === 'number') {
        if (!Number.isFinite(item)) fail(at, 'State numbers must be finite JSON numbers.');
        add(JSON.stringify(item).length); return;
      }
      if (typeof item !== 'object') fail(at, 'State must contain only JSON data, without undefined, functions, symbols, or BigInt.');
      if (depth >= MAX_DEPTH) fail(at, 'State JSON nesting exceeds 64 container levels.');
      if (ancestors.has(item)) fail(at, 'State must not contain a cyclic reference.');
      const isArray = Array.isArray(item), proto = Object.getPrototypeOf(item);
      if (isArray ? proto !== Array.prototype : proto !== Object.prototype && proto !== null) {
        fail(at, 'State must contain only plain objects and arrays.');
      }
      const descriptors = Object.getOwnPropertyDescriptors(item);
      const keys = Reflect.ownKeys(descriptors);
      for (const key of keys) {
        const descriptor = descriptors[key];
        if (typeof key !== 'string' || !own(descriptor, 'value')) fail(at, 'State symbols and accessors are not supported.');
        if (isArray && key === 'length') continue;
        if (!descriptor.enumerable) fail(at, 'Non-enumerable state data is not supported.');
      }
      ancestors.add(item);
      add(2);
      if (isArray) {
        if (item.length > MAX_BYTES || keys.length !== item.length + 1) fail(at, 'State arrays must be dense and have no custom properties.');
        for (let index = 0; index < item.length; index++) {
          if (!own(descriptors, String(index))) fail(at, 'State arrays must not have holes or custom properties.');
          if (index) add(1);
          visit(descriptors[index].value, at + '[' + index + ']', depth + 1);
        }
      } else {
        let index = 0;
        for (const key of keys) {
          if (index++) add(1);
          stringSize(key, at); add(1);
          visit(descriptors[key].value, pathKey(at, key), depth + 1);
        }
      }
      ancestors.delete(item);
    }
    try { visit(value, path, 0); return total; }
    catch (error) {
      block(result, error && error.code || 'state_json_data', error && error.path || path,
        error && error.message || 'The state is not a bounded plain JSON snapshot.');
      return null;
    }
  }

  function inspectState(state, parentId, result) {
    if (!record(state)) {
      block(result, 'state_object', '$state', 'Expected an immutable backend-validated schemaVersion 2 state object.');
      return null;
    }
    result.baseStateByteLength = measurePlainJSON(state, result, '$state');
    if (result.baseStateByteLength === null) return null;
    if (state.schemaVersion !== 2 || !Array.isArray(state.topics) || !Array.isArray(state.edges)) {
      block(result, 'state_shape', '$state', 'Expected schemaVersion 2 with topics and edges arrays.');
      return null;
    }
    const groups = state.canvasGroups == null ? [] : state.canvasGroups;
    if (!Array.isArray(groups)) {
      block(result, 'state_groups', '$state.canvasGroups', 'Existing canvasGroups must be an array, absent, or null.');
      return null;
    }
    if (state.topics.length > MAX_RECORDS || state.edges.length > MAX_RECORDS) {
      block(result, 'state_capacity', '$state', 'Existing topics or edges already exceed 10,000 records.');
    }
    const used = new Set(), topics = new Map(), edgeIds = new Set();
    for (let i = 0; i < state.topics.length; i++) {
      const topic = state.topics[i];
      if (!record(topic) || !identity(topic.id) || topics.has(topic.id)) {
        block(result, 'state_topic_id', '$state.topics[' + i + ']', 'An existing topic ID is invalid or duplicated.');
      } else { topics.set(topic.id, topic); used.add(topic.id); }
    }
    for (let i = 0; i < groups.length; i++) {
      const group = groups[i];
      // Keep valid legacy group IDs, including duplicates or whitespace-only
      // IDs, reserved. Do not newly invalidate the old group identity rules.
      if (!record(group) || !boundedText(group.id, 200) || !group.id) {
        block(result, 'state_group_id', '$state.canvasGroups[' + i + ']', 'An existing group ID is invalid.');
      } else used.add(group.id);
    }
    for (let i = 0; i < state.edges.length; i++) {
      const edge = state.edges[i];
      if (!record(edge) || !identity(edge.id) || edgeIds.has(edge.id)) {
        block(result, 'state_edge_id', '$state.edges[' + i + ']', 'An existing edge ID is invalid or duplicated.');
      } else { edgeIds.add(edge.id); used.add(edge.id); }
    }
    if (typeof parentId !== 'string' || (parentId !== '' && (!identity(parentId) || !topics.has(parentId)))) {
      block(result, 'missing_parent', '$parentId', 'Choose the root canvas (empty string) or an existing topic as the parent.');
    }
    result.counts.existing = {topics: state.topics.length, groups: groups.length, edges: state.edges.length};
    return {topics: state.topics, groups, edges: state.edges, used};
  }

  function geometry(node, kind, path, result) {
    const bounds = kind === 'group' ? {width: [120, 8000], height: [100, 8000]} : {width: [180, 640], height: [80, 8000]};
    for (const key of ['x', 'y', 'width', 'height']) {
      const value = node[key];
      if (!Number.isSafeInteger(value)) {
        block(result, 'integer_geometry', path + '.' + key, 'Geometry must use safe integer pixel values. No rounding is performed.');
      } else if (key === 'x' || key === 'y') {
        if (Math.abs(value) > 1000000) block(result, 'coordinate_limit', path + '.' + key, 'Coordinates must be within ±1,000,000 pixels.');
      } else if (value < bounds[key][0] || value > bounds[key][1]) {
        block(result, 'dimension_limit', path + '.' + key, 'Supported ' + key + ' is ' + bounds[key][0] + '–' + bounds[key][1] + ' pixels. No resize is performed.');
      }
    }
  }
  function inspectColor(node, path, result) {
    if (!own(node, 'color')) return;
    if (typeof node.color !== 'string' || !PALETTE.has(node.color.toLowerCase())) {
      block(result, typeof node.color === 'string' && /^[1-6]$/.test(node.color) ? 'preset_color' : 'unsupported_color', path + '.color',
        'Only an omitted color or one of the five exact local palette hex values is supported. Preset RGB values are undefined by the standard.');
    } else if (node.color !== node.color.toLowerCase()) {
      notice(result, 'hex_case_normalized', path + '.color', 'Hexadecimal letter case is normalized without changing the RGB value.');
    }
  }
  function inspectLabel(object, max, path, result) {
    if (own(object, 'label') && (!boundedText(object.label, max) || /[\r\n]/.test(object.label))) {
      block(result, 'label_value', path + '.label', 'An optional label must be a string of at most ' + max + ' UTF-16 code units without CR or LF. Empty and absent labels are distinct and supported.');
    }
  }

  function inspectSource(document, result) {
    unknownKeys(document, new Set(['nodes', 'edges']), '$', result);
    const nodes = own(document, 'nodes') ? document.nodes : [];
    const edges = own(document, 'edges') ? document.edges : [];
    for (const [key, value] of [['nodes', nodes], ['edges', edges]]) {
      if (!Array.isArray(value) || value.length > MAX_RECORDS) {
        block(result, 'source_record_limit', '$.' + key, 'Expected an array containing at most 10,000 records.');
      }
    }
    if (!Array.isArray(nodes) || !Array.isArray(edges) || nodes.length > MAX_RECORDS || edges.length > MAX_RECORDS) return null;
    result.counts.source.nodes = nodes.length;
    result.counts.source.edges = edges.length;
    const nodeById = new Map(), edgeIds = new Set();
    let sawNonGroup = false, previousGroupArea = Infinity;
    for (let index = 0; index < nodes.length; index++) {
      const node = nodes[index], path = '$.nodes[' + index + ']';
      if (!record(node)) {
        result.counts.source.other++;
        block(result, 'node_object', path, 'A node must be an object.');
        sawNonGroup = true; continue;
      }
      const kind = NODE_KEYS.has(node.type) ? node.type : 'other';
      result.counts.source[kind]++;
      if (!identity(node.id)) block(result, 'node_id', path + '.id', 'A node ID must be nonblank and at most 200 UTF-16 code units.');
      else if (nodeById.has(node.id)) block(result, 'duplicate_node_id', path + '.id', 'Source node IDs must be unique; ambiguous references cannot be remapped.');
      else nodeById.set(node.id, node);
      unknownKeys(node, NODE_KEYS.get(kind) || new Set(NODE_BASE_KEYS), path, result);
      inspectColor(node, path, result);
      if (kind !== 'other') geometry(node, kind, path, result);
      if (kind === 'group') {
        inspectLabel(node, 300, path, result);
        if (own(node, 'background') || own(node, 'backgroundStyle')) {
          block(result, 'group_background', path, 'Group backgrounds and background styles have no supported persistence/rendering contract.');
        }
        const area = Number.isSafeInteger(node.width) && Number.isSafeInteger(node.height) ? node.width * node.height : NaN;
        if (sawNonGroup || (Number.isFinite(area) && area > previousGroupArea)) {
          block(result, 'stacking_order', path, 'All groups must precede all text nodes and already be in descending area order. Equal-area source order is preserved.');
        }
        if (Number.isFinite(area)) previousGroupArea = area;
      } else {
        sawNonGroup = true;
        if (kind === 'text') {
          if (!boundedText(node.text, 100000)) block(result, 'text_value', path + '.text', 'Text must be a string of at most 100,000 UTF-16 code units. Empty text is supported.');
        } else if (kind === 'file' || kind === 'link') {
          const key = kind === 'file' ? 'file' : 'url';
          if (!boundedText(node[key], 8192) || !node[key].trim() || /[\u0000-\u001f\u007f]/.test(node[key])) block(result, 'reference_value', path + '.' + key, 'Reference must be a nonblank string of at most 8192 characters without control characters.');
          if (kind === 'file' && own(node, 'subpath') && (!boundedText(node.subpath, 8192) || !node.subpath.startsWith('#') || /[\u0000-\u001f\u007f]/.test(node.subpath))) block(result, 'subpath_value', path + '.subpath', 'File subpath must start with # and contain no control characters.');
          if (kind === 'file') notice(result, 'file_reference_only', path, 'File path preserved as a reference; importing does not read or upload the referenced file.');
        } else block(result, 'node_type', path + '.type', 'Only JSON Canvas text, file, link and group nodes can be imported.');
      }
    }
    for (let index = 0; index < edges.length; index++) {
      const edge = edges[index], path = '$.edges[' + index + ']';
      if (!record(edge)) { block(result, 'edge_object', path, 'An edge must be an object.'); continue; }
      unknownKeys(edge, EDGE_KEYS, path, result);
      if (!identity(edge.id)) block(result, 'edge_id', path + '.id', 'An edge ID must be nonblank and at most 200 UTF-16 code units.');
      else if (edgeIds.has(edge.id)) block(result, 'duplicate_edge_id', path + '.id', 'Source edge IDs must be unique within the edge list.');
      else edgeIds.add(edge.id);
      for (const key of ['fromNode', 'toNode']) {
        if (!identity(edge[key]) || !nodeById.has(edge[key])) block(result, 'missing_endpoint', path + '.' + key, 'The endpoint does not identify a source node.');
        else if (!['text', 'file', 'link'].includes(nodeById.get(edge[key]).type)) block(result, 'nontext_endpoint', path + '.' + key, 'Group endpoints are not supported.');
      }
      if (edge.fromNode === edge.toNode) block(result, 'self_edge', path, 'Self-edges are not supported.');
      for (const key of ['fromSide', 'toSide']) {
        if (own(edge, key) && !['top', 'right', 'bottom', 'left'].includes(edge[key])) block(result, 'edge_port', path + '.' + key, 'Edge sides must be top, right, bottom, or left.');
      }
      for (const key of ['fromEnd', 'toEnd']) {
        if (own(edge, key) && !['none', 'arrow'].includes(edge[key])) block(result, 'edge_end', path + '.' + key, 'Edge endpoint shapes must be none or arrow.');
      }
      if (own(edge, 'color')) block(result, 'edge_color', path + '.color', 'Per-edge color is not supported.');
      inspectLabel(edge, 80, path, result);
    }
    return {nodes, edges};
  }

  function inspectOptions(options, result) {
    if (!record(options) || (Object.getPrototypeOf(options) !== Object.prototype && Object.getPrototypeOf(options) !== null)) {
      block(result, 'options', '$options', 'Provide plain options with allocationPrefix, allocationSeed, and expectedRevision.');
      return false;
    }
    const descriptors = Object.getOwnPropertyDescriptors(options);
    if (Reflect.ownKeys(descriptors).some(key => typeof key !== 'string' || !own(descriptors[key], 'value') || !descriptors[key].enumerable)) {
      block(result, 'options', '$options', 'Options must contain only enumerable JSON data properties.');
      return false;
    }
    unknownKeys(options, new Set(['allocationPrefix', 'allocationSeed', 'expectedRevision', 'additionalReservedIds']), '$options', result);
    for (const key of ['allocationPrefix', 'allocationSeed']) {
      if (typeof options[key] !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(options[key])) {
        block(result, 'allocation_input', '$options.' + key, 'Use a fixed 1–64 character ASCII letter/digit/underscore/hyphen token for this import attempt.');
      }
    }
    if (!Number.isSafeInteger(options.expectedRevision) || options.expectedRevision < 0) {
      block(result, 'revision', '$options.expectedRevision', 'The exact save-envelope revision must be a nonnegative safe integer.');
    }
    if (own(options, 'additionalReservedIds')) {
      const ids = options.additionalReservedIds;
      if (!Array.isArray(ids) || Object.getPrototypeOf(ids) !== Array.prototype || ids.length > MAX_RECORDS) {
        block(result, 'additional_reservations', '$options.additionalReservedIds', 'Additional ID reservations must be an array of at most 10,000 IDs.');
      } else {
        const fields = Object.getOwnPropertyDescriptors(ids), keys = Reflect.ownKeys(fields);
        let valid = keys.length === ids.length + 1;
        for (const key of keys) {
          const field = fields[key];
          if (typeof key !== 'string' || !own(field, 'value') || (key !== 'length' && !field.enumerable)) valid = false;
        }
        for (let index = 0; index < ids.length; index++) {
          if (!own(fields, String(index)) || !identity(fields[index].value)) valid = false;
        }
        if (!valid) block(result, 'additional_reservations', '$options.additionalReservedIds', 'Additional reservations must be a dense array of nonblank IDs, at most 200 UTF-16 code units each, without accessors or extra properties.');
      }
    }
    return result.blockerCount === 0;
  }

  function localTitle(source, fallback) {
    const lines = source.split(/\r\n|[\r\n\u2028\u2029]/);
    let title = '';
    for (const line of lines) {
      if (line.trim()) { title = line.trim().replace(/^#{1,6}[ \t]+/, '').trim(); break; }
    }
    if (!title) return fallback;
    // Truncate only a separately derived local title, never source text/label.
    // Do not split a surrogate pair at the 300-code-unit title limit.
    if (title.length > 300) {
      title = title.slice(0, 300);
      const last = title.charCodeAt(title.length - 1);
      if (last >= 0xd800 && last <= 0xdbff) title = title.slice(0, -1);
    }
    return title.trim() || fallback;
  }

  function makeAllocator(existingIds, nodes, edges, options) {
    const used = new Set(existingIds), reserved = new Set(existingIds);
    for (const id of options.additionalReservedIds || []) { used.add(id); reserved.add(id); }
    for (const source of nodes) reserved.add(source.id);
    for (const source of edges) reserved.add(source.id);
    const maxAttempts = reserved.size + nodes.length + edges.length + 1;
    let serial = 0;
    return function allocate(preferred, kind) {
      if (!used.has(preferred)) { used.add(preferred); return preferred; }
      let id;
      do {
        if (++serial > maxAttempts) return null;
        id = options.allocationPrefix + '-' + options.allocationSeed + '-' + kind + '-' + serial.toString(36);
      } while (reserved.has(id) || used.has(id));
      used.add(id);
      return id;
    };
  }

  function planImport(sourceJSON, currentState, parentId, options) {
    const result = report();
    const optionsOK = inspectOptions(options, result);
    const document = parseSource(sourceJSON, result);
    const source = document ? inspectSource(document, result) : null;
    const existing = inspectState(currentState, parentId, result);
    if (!optionsOK || !source || !existing || result.blockerCount) return result;

    const addCount = {topics: result.counts.source.text + result.counts.source.file + result.counts.source.link, groups: result.counts.source.group, edges: source.edges.length};
    const total = {topics: existing.topics.length + addCount.topics, groups: existing.groups.length + addCount.groups, edges: existing.edges.length + addCount.edges};
    if (total.topics > MAX_RECORDS || total.edges > MAX_RECORDS) {
      block(result, 'result_capacity', '$state', 'The complete append would exceed 10,000 topics or 10,000 edges.');
    }
    if (total.groups > Math.max(existing.groups.length, MAX_RECORDS)) {
      block(result, 'group_capacity', '$state.canvasGroups', 'The append would exceed 10,000 groups or add to a legacy workspace already above that count. An import adding zero groups remains allowed.');
    }
    if (result.blockerCount) return result;

    const added = {topics: [], canvasGroups: [], edges: []};
    const allocatedIds = {topics: [], groups: [], edges: []};
    const idMap = {nodes: [], edges: []};
    const nodeTargets = new Map();
    const allocate = makeAllocator(existing.used, source.nodes, source.edges, options);
    for (let index = 0; index < source.nodes.length; index++) {
      const node = source.nodes[index], kind = node.type === 'group' ? 'group' : 'topic';
      const id = allocate(node.id, kind);
      if (id === null) { block(result, 'allocation_exhausted', '$', 'The bounded deterministic allocator could not produce a collision-free ID.'); return result; }
      nodeTargets.set(node.id, id);
      idMap.nodes.push({sourceIndex: index, sourceId: node.id, sourceType: node.type, targetId: id});
      if (id !== node.id) notice(result, 'id_remapped', '$.nodes[' + index + '].id', 'A preferred ID was already reserved in the destination shared namespace. The mapping records its deterministic replacement.');
      if (node.type !== 'group') {
        const topic = {
          id, title: localTitle(node.type === 'text' ? node.text : node.type === 'file' ? node.file : node.url, 'Canvas 节点 ' + (added.topics.length + 1)),
          field: '', note: node.type === 'text' ? node.text : '', question: '', level: 0,
          parentId: parentId === '' ? null : parentId,
          canvasKind: node.type === 'text' ? 'note' : node.type, canvasSourceKind: 'json-canvas-' + node.type,
          canvasX: node.x, canvasY: node.y, canvasW: node.width, canvasH: node.height,
        };
        if (node.type === 'file') { topic.canvasFile = node.file; if (own(node, 'subpath')) topic.canvasSubpath = node.subpath; }
        if (node.type === 'link') topic.canvasUrl = node.url;
        if (own(node, 'color')) topic.canvasColor = node.color.toLowerCase();
        added.topics.push(topic); allocatedIds.topics.push(id);
      } else {
        const group = {
          id, title: localTitle(own(node, 'label') ? node.label : '', 'Canvas 分组 ' + (added.canvasGroups.length + 1)),
          parentId, x: node.x, y: node.y, w: node.width, h: node.height,
          canvasSourceKind: 'json-canvas-group',
        };
        if (own(node, 'label')) group.canvasLabel = node.label;
        if (own(node, 'color')) group.color = node.color.toLowerCase();
        added.canvasGroups.push(group); allocatedIds.groups.push(id);
      }
    }
    for (let index = 0; index < source.edges.length; index++) {
      const sourceEdge = source.edges[index], id = allocate(sourceEdge.id, 'edge');
      if (id === null) { block(result, 'allocation_exhausted', '$', 'The bounded deterministic allocator could not produce a collision-free ID.'); return result; }
      const edge = {id, from: nodeTargets.get(sourceEdge.fromNode), to: nodeTargets.get(sourceEdge.toNode), canvasSourceKind: 'json-canvas-edge'};
      if (own(sourceEdge, 'label')) edge.canvasLabel = sourceEdge.label;
      for (const key of ['fromSide', 'toSide', 'fromEnd', 'toEnd']) {
        if (own(sourceEdge, key)) edge['canvas' + key[0].toUpperCase() + key.slice(1)] = sourceEdge[key];
      }
      added.edges.push(edge); allocatedIds.edges.push(id);
      idMap.edges.push({sourceIndex: index, sourceId: sourceEdge.id, targetId: id});
      if (id !== sourceEdge.id) notice(result, 'id_remapped', '$.edges[' + index + '].id', 'The source edge ID collides in the destination shared namespace. Node and edge source namespaces remain independent.');
    }

    // Append only. Existing record objects and unrelated root properties are
    // retained. In particular, null/absent legacy groups stay so when none add.
    const candidate = {...currentState, topics: existing.topics.concat(added.topics), edges: existing.edges.concat(added.edges)};
    if (added.canvasGroups.length) candidate.canvasGroups = existing.groups.concat(added.canvasGroups);
    let encoded, envelope;
    try {
      encoded = JSON.stringify(candidate);
      result.candidateByteLength = bytes(encoded);
      envelope = JSON.stringify({state: candidate, revision: options.expectedRevision});
      result.envelopeByteLength = bytes(envelope);
    } catch {
      block(result, 'candidate_serialization', '$state', 'The complete candidate or exact mutation envelope cannot be serialized.');
      return result;
    }
    if (result.candidateByteLength > MAX_BYTES) block(result, 'result_size', '$state', 'The complete candidate state exceeds 6 MiB UTF-8.');
    if (result.envelopeByteLength > MAX_ENVELOPE_BYTES) block(result, 'envelope_size', '$envelope', 'The exact {state, revision} request envelope exceeds 7 MiB UTF-8.');
    if (result.blockerCount) return result;

    if (added.topics.length) notice(result, 'local_titles_derived', '$.nodes', 'The full source Markdown, including empty text, is retained unchanged in note. Separate bounded local titles are derived or use Canvas 文本 N.');
    if (added.canvasGroups.length) notice(result, 'geometric_groups', '$.nodes', 'Group label absence, empty text, and exact strings are retained in canvasLabel; local titles are separate. No memberIds or containment-based hierarchy is inferred.');
    if (added.edges.length) notice(result, 'ordinary_edges', '$.edges', 'Edges retain explicit sides and endpoint shapes, including absent default fields, and exact optional labels. No native relation type or fallback native label is invented.');
    notice(result, 'rendering_contract', '$', 'Positions, dimensions, and source stacking within the supported subset are retained. Markdown rendering, overflow, and automatic edge routing can differ between applications; interoperability is unverified.');
    if (!source.nodes.length && !source.edges.length) notice(result, 'empty_import', '$', 'The valid source contains no records. This plan makes no additions and should not be saved as an import.');
    result.counts.added = addCount; result.counts.resulting = total;
    result.candidate = candidate; result.added = added; result.allocatedIds = allocatedIds; result.idMap = idMap;
    result.hasAdditions = Boolean(source.nodes.length || source.edges.length);
    result.parentId = parentId; result.expectedRevision = options.expectedRevision;
    result.allocation = {prefix: options.allocationPrefix, seed: options.allocationSeed,
      additionalReservedIds: (options.additionalReservedIds || []).slice()};
    result.ok = true; result.status = 'planned';
    return result;
  }

  return {planImport};
}


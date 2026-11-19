import {isCanvasShape} from './canvas-shapes.mjs';
/**
 * Typed JSON Canvas source records, additive to workspace schemaVersion 2.
 *
 * No raw source document, inferred group members, normalization, or migration
 * is stored here. pkm.validate retains ownership of the base schema and limits.
 * The capability negotiates whole-state writer behavior only. Authentication,
 * origin, operation lease, membership compatibility, and CAS still apply.
 */
export const CANVAS_SOURCE_CAPABILITY = 'json-canvas-source-v3';
export const CANVAS_SOURCE_HEADER = 'X-PKM-Canvas-Source';

const SOURCE_KINDS = {
  topics: 'json-canvas-text',
  canvasGroups: 'json-canvas-group',
  edges: 'json-canvas-edge',
};
const SOURCE_FIELDS = {
  topics: new Set(['id', 'title', 'level', 'field', 'note', 'question', 'parentId',
    'canvasFile', 'canvasSubpath', 'canvasUrl', 'canvasKind', 'canvasX', 'canvasY', 'canvasW', 'canvasH', 'canvasColor', 'canvasSourceKind']),
  canvasGroups: new Set(['id', 'title', 'parentId', 'x', 'y', 'w', 'h', 'color',
    'memberIds', 'canvasLabel', 'canvasSourceKind']),
  edges: new Set(['id', 'from', 'to', 'note', 'canvasLabel', 'canvasSourceKind',
    'canvasFromSide', 'canvasToSide', 'canvasFromEnd', 'canvasToEnd']),
};
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
const integer = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
const COLORS = new Set(['', '#f7e8a4', '#cfe8ff', '#d9f2d9', '#f6d5e8', '#e5dcff']);
const invalid = message => {
  throw Object.assign(new Error(message), {status: 400, code: 'canvas_source_invalid'});
};
const incompatible = () => {
  throw Object.assign(new Error('此页面不支持导入画布记录，请刷新后重试'), {
    status: 409,
    code: 'canvas_source_client_required',
  });
};
const sourceMarked = value => record(value) && own(value, 'canvasSourceKind');
const scope = parentId => parentId == null || parentId === '' ? '' : parentId;

function sourceFields(value, collection) {
  if (!sourceMarked(value)) return false;
  if (!(collection === 'topics' ? ['json-canvas-text', 'json-canvas-file', 'json-canvas-link'].includes(value.canvasSourceKind) : value.canvasSourceKind === SOURCE_KINDS[collection])) invalid('画布来源类型与记录不匹配');
  // Narrow only marked records. Legacy/native extension properties remain
  // subject to the unchanged base schema, not a new global allowlist.
  if (Object.keys(value).some(key => !SOURCE_FIELDS[collection].has(key))) {
    invalid('导入画布记录包含不支持的字段');
  }
  return true;
}

function label(value, max) {
  if (own(value, 'canvasLabel') &&
      (typeof value.canvasLabel !== 'string' || value.canvasLabel.length > max || /[\r\n]/.test(value.canvasLabel))) {
    invalid('画布标签无效或包含换行');
  }
}

function color(value, field) {
  if (own(value, field) && !COLORS.has(value[field])) invalid('导入画布颜色无效');
}

/**
 * Pure, source-only checks before JSON cloning as well as base validation.
 * Checking the raw input prevents undefined labels/markers from disappearing
 * into the JSON clone and losing the absent-versus-empty source distinction.
 * Base validation still checks arrays, identities, hierarchy, colors, required
 * local titles/levels, text limits, memberships, and edge endpoint existence.
 */
export function validateCanvasSourceRecords(state) {
  if (!record(state)) invalid('画布资料库无效');
  const topics = Array.isArray(state.topics) ? state.topics : [];
  const groups = Array.isArray(state.canvasGroups) ? state.canvasGroups : [];
  const edges = Array.isArray(state.edges) ? state.edges : [];
  for (const topic of topics) {
    if (!record(topic)) continue;
    if (own(topic, 'canvasH') && !integer(topic.canvasH, isCanvasShape(topic) ? 40 : 80, 8000)) invalid('主题高度无效');
    if (!sourceFields(topic, 'topics')) continue;
    const kind = topic.canvasSourceKind.slice('json-canvas-'.length);
    if (topic.canvasKind !== (kind === 'text' ? 'note' : kind) || typeof topic.note !== 'string' || topic.note.length > 100000) invalid('导入节点类型或内容无效');
    const reference = key => typeof topic[key] === 'string' && topic[key].trim().length > 0 && topic[key].length <= 8192 && !/[\u0000-\u001f\u007f]/.test(topic[key]);
    if (kind === 'file' && (!reference('canvasFile') || own(topic, 'canvasUrl'))) invalid('文件引用无效');
    if (kind === 'link' && (!reference('canvasUrl') || own(topic, 'canvasFile') || own(topic, 'canvasSubpath'))) invalid('链接引用无效');
    if (kind === 'text' && ['canvasFile', 'canvasSubpath', 'canvasUrl'].some(key => own(topic, key))) invalid('文本节点不能包含文件或链接引用');
    if (own(topic, 'canvasSubpath') && (!reference('canvasSubpath') || !topic.canvasSubpath.startsWith('#'))) invalid('文件子路径必须以 # 开头');
    if (!integer(topic.canvasX, -1000000, 1000000) || !integer(topic.canvasY, -1000000, 1000000) ||
        !integer(topic.canvasW, 180, 640) || !integer(topic.canvasH, 80, 8000)) {
      invalid('导入节点的画布位置或尺寸无效');
    }
    color(topic, 'canvasColor');
  }
  for (const group of groups) {
    if (!sourceFields(group, 'canvasGroups')) continue;
    if (!integer(group.x, -1000000, 1000000) || !integer(group.y, -1000000, 1000000) ||
        !integer(group.w, 120, 8000) || !integer(group.h, 100, 8000)) {
      invalid('导入分组的画布位置或尺寸无效');
    }
    label(group, 300);
    color(group, 'color');
    // memberIds is deliberately allowed: initial import omits it, but a later
    // explicit adoption uses the existing membership validation and guard.
  }
  for (const edge of edges) {
    if (!sourceFields(edge, 'edges')) continue;
    // The allowlist also rejects even empty/undefined native relation/label.
    // The base schema checks from/to and the independent local note limit.
    label(edge, 80);
    for (const key of ['canvasFromSide', 'canvasToSide']) {
      if (own(edge, key) && !['top', 'right', 'bottom', 'left'].includes(edge[key])) invalid('画布连线端口无效');
    }
    for (const key of ['canvasFromEnd', 'canvasToEnd']) {
      if (own(edge, key) && !['none', 'arrow'].includes(edge[key])) invalid('画布连线端点无效');
    }
  }

  // Legacy duplicate or topic-colliding group IDs remain valid unless a marked
  // node is involved. Imported nodes must be unambiguous for editing and export.
  const nodeCounts = new Map();
  for (const node of [...topics, ...groups]) {
    if (record(node)) nodeCounts.set(node.id, (nodeCounts.get(node.id) || 0) + 1);
  }
  for (const node of [...topics, ...groups]) {
    if (sourceMarked(node) &&
        (typeof node.id !== 'string' || !node.id.trim() || node.id.length > 200 || nodeCounts.get(node.id) !== 1)) {
      invalid('导入画布节点 ID 无效或存在冲突');
    }
  }
  return state;
}

// Ignore object key insertion order, never string contents or array order.
function ordered(value) {
  if (Array.isArray(value)) return value.map(ordered);
  if (!record(value)) return value;
  return Object.keys(value).sort().map(key => [key, ordered(value[key])]);
}

function protectedScopes(state, collection) {
  const rows = state[collection] == null ? [] : state[collection];
  if (!Array.isArray(rows)) invalid('画布记录列表无效');
  const parents = collection === 'edges'
    ? new Map((state.topics || []).map(topic => [topic.id, scope(topic.parentId)]))
    : null;
  const result = new Map();
  for (const row of rows) {
    if (!sourceMarked(row)) continue;
    // An edge's visible scope follows its endpoint topics, not a new parentId.
    // Include both scopes for a cross-scope edge, independent of its direction.
    const key = collection === 'edges'
      ? JSON.stringify([parents.get(row.from), parents.get(row.to)].sort())
      : JSON.stringify(scope(row.parentId));
    if (!result.has(key)) result.set(key, []);
    result.get(key).push(ordered(row));
  }
  return result;
}

/**
 * Call after base validation and revision comparison, before the atomic write.
 * Without the recognized capability, protect every source record completely
 * and preserve marked-record relative order within each relevant scope.
 * Unrelated native insertion/deletion/reordering does not shift this sequence.
 * Library and standalone-note updates can therefore continue from old clients.
 * Capable writes still pass pkm validation and the independent membership guard.
 */
export function assertCanvasSourceWrite(previous, candidate, {capability} = {}) {
  if (capability === CANVAS_SOURCE_CAPABILITY) return candidate;
  for (const collection of Object.keys(SOURCE_KINDS)) {
    const before = protectedScopes(previous, collection);
    const after = protectedScopes(candidate, collection);
    if (before.size !== after.size) incompatible();
    for (const [key, records] of before) {
      if (!after.has(key) || JSON.stringify(records) !== JSON.stringify(after.get(key))) incompatible();
    }
  }
  return candidate;
}

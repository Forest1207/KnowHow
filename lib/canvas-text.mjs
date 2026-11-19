/** Additive body-first text nodes. No normalization, migration, or storage. */
export const CANVAS_TEXT_CAPABILITY = 'canvas-text-v1';
export const CANVAS_TEXT_HEADER = 'X-PKM-Canvas-Text';

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
const marked = value => record(value) && own(value, 'canvasText');
const invalid = message => {
  throw Object.assign(new Error(message), {status: 400, code: 'canvas_text_invalid'});
};
const incompatible = () => {
  throw Object.assign(new Error('请刷新页面后操作文本节点'), {
    status: 409,
    code: 'canvas_text_client_required',
  });
};

export function isCanvasText(topic) {
  return record(topic) && topic.canvasText === true && topic.canvasKind === 'note' &&
    !own(topic, 'canvasSourceKind') && !own(topic, 'canvasShape');
}

/** Validate both the original input and its JSON-decoded copy. */
export function validateCanvasTextRecords(state) {
  if (!record(state)) invalid('文本节点资料库无效');
  const topics = Array.isArray(state.topics) ? state.topics : [];
  const groups = Array.isArray(state.canvasGroups) ? state.canvasGroups : [];
  const edges = Array.isArray(state.edges) ? state.edges : [];
  for (const row of [...groups, ...edges]) {
    if (marked(row)) invalid('文本节点标记不能用于分组或连线');
  }
  const nodeCounts = new Map();
  for (const node of [...topics, ...groups]) {
    if (record(node)) nodeCounts.set(node.id, (nodeCounts.get(node.id) || 0) + 1);
  }
  for (const topic of topics) {
    if (!marked(topic)) continue;
    if (!isCanvasText(topic) || own(topic, 'canvasGroupKind')) {
      invalid('文本节点标记只能用于原生笔记节点');
    }
    if (typeof topic.id !== 'string' || !topic.id.trim() || topic.id.length > 200 ||
        nodeCounts.get(topic.id) !== 1) {
      invalid('文本节点 ID 无效或存在冲突');
    }
    if (typeof topic.note !== 'string' || topic.note.length > 100000) {
      invalid('文本节点正文无效');
    }
  }
  return state;
}

/** Call after base validation and revision comparison, before the atomic write. */
export function assertCanvasTextWrite(previous, candidate, {capability} = {}) {
  const oldTopics = new Map((previous.topics || []).map(topic => [topic.id, topic]));
  const newTopics = new Map((candidate.topics || []).map(topic => [topic.id, topic]));
  const capable = capability === CANVAS_TEXT_CAPABILITY;
  for (const [id, topic] of oldTopics) {
    const next = newTopics.get(id);
    if (!isCanvasText(topic)) {
      if (next && isCanvasText(next)) invalid('请新建文本节点，不能转换已有节点');
      continue;
    }
    if (next && !isCanvasText(next)) invalid('已有文本节点不能移除标记或更改类型');
    if (!next && !capable) incompatible();
  }
  for (const [id, topic] of newTopics) {
    if (isCanvasText(topic) && !oldTopics.has(id) && !capable) incompatible();
  }
  return candidate;
}

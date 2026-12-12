// The reader supplies data and a transcript. Only the user chooses what to ask.
function invalid(message) {
  throw Object.assign(new Error(message), {status: 400});
}

export function readerMessages(input) {
  const {operation, question, targetLanguage, segments, history = [], scope = 'page'} = input;
  const translate = operation === 'translate';
  if (!translate && operation !== 'ask') invalid('不支持的阅读器操作');
  if (!['document', 'page', 'selection', 'step'].includes(scope)) invalid('阅读范围无效');
  if (!Array.isArray(history) || history.length > 12) invalid('对话记录无效');
  if (translate) {
    if (history.length || question !== undefined || !['zh', 'en'].includes(targetLanguage ?? 'zh')) invalid('翻译请求无效');
  } else if (typeof question !== 'string' || !question.trim() || question.length > 2000 || targetLanguage !== undefined) {
    invalid('阅读器问题格式无效');
  }

  const paper = scope === 'document' && !translate;
  if (!Array.isArray(segments) || !segments.length || segments.length > (paper ? 96 : 25)) invalid('原文片段数量无效');
  const ids = new Set(), parts = [];
  let previousPage, chars = 0;
  for (const segment of segments) {
    if (!segment || Object.keys(segment).some(k => !['id','text','page'].includes(k))) invalid('原文片段格式无效');
    const {id, page, text} = segment;
    if (typeof id !== 'string' || !/^S[1-9]\d{0,2}$/.test(id) || ids.has(id)
      || typeof text !== 'string' || !text.trim() || text.length > 18000) invalid('原文片段格式无效');
    if (page !== undefined && (!Number.isSafeInteger(page) || page < 1)) invalid('原文页码无效');
    ids.add(id);
    chars += text.length;
    if (chars > (paper ? 72000 : 24000)) invalid('原文片段过长，请缩小范围');
    if (page !== undefined && page !== previousPage && !translate) parts.push('[第 '+page+' 页]');
    parts.push(text);
    previousPage = page;
  }
  const messages = [{role:'user', content:parts.join('\n\n')}];
  let remaining = 24000;
  for (const turn of history) {
    if (!turn || Object.keys(turn).some(k => !['question','answer'].includes(k))
      || typeof turn.question !== 'string' || !turn.question.trim() || turn.question.length > 2000
      || typeof turn.answer !== 'string' || !turn.answer.trim()) invalid('对话记录无效');
    remaining -= turn.question.length + turn.answer.length;
    if (remaining < 0) invalid('对话记录过长');
    messages.push({role:'user',content:turn.question},{role:'assistant',content:turn.answer});
  }
  messages.push({role:'user',content:translate ? (targetLanguage === 'en' ? '翻译成英文' : '翻译成简体中文') : question});
  return messages;
}

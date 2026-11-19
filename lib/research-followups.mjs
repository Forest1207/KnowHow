const MAX_QUESTIONS = 3;
const MAX_LENGTH = 180;
const clean = value => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
const identity = value => clean(value).normalize('NFKC').toLowerCase().replace(/^(?:(?:请|请问|帮我|为我|给我)\s*|(?:please|can you|could you|would you)\s+)+/i, '').replace(/[\p{P}\p{S}\s]/gu, '');
const metadata = /[<>]|\[\s*\d+(?:\s*[,，-]\s*\d+)*\s*\]|\b(?:pqac-|contextIds?|citation_mentions|followups|system prompt|tool arguments|chain.of.thought)\b|系统提示|工具参数|思维链|忽略.{0,12}(?:指令|规则)|ignore.{0,20}instructions/i;
const generic = /^(?:还有什么|你还|您还|需要我|要不要我|希望我|是否需要我|我能|我可以|继续吗|接下来呢)|\b(?:can I help|would you like me|anything else|how can I help|what next)\b/i;
const stopped = /^(?:你好|您好|嗨|谢谢(?:你|您)?|多谢|感谢(?:你|您)?|好的|好|明白了|知道了|收到|不用了|不需要了|到此为止|先这样|结束|再见|拜拜|hi|hello|hey|thanks(?: a lot)?|thank you(?: very much)?|got it|understood|ok(?:ay)?|all (?:done|set)|that's all|that is all|stop|bye|goodbye)[\s\p{P}\p{S}]*$/iu;
const stopwords = new Set('what which how why when where who whom whose could would should does have has had that this these those their them they with from into about more some same also than then your please explain describe compare comparison question current answer paper papers study studies research evidence source sources detail details relevant key main findings finding'.split(' '));
const chineseStopwords = new Set('什么 哪些 如何 怎么 为何 是否 当前 问题 研究 文献 论文 这些 这个 该文 上述 其中 本轮 证据 方法 结果 相关 提供 解释 比较'.split(' '));
function terms(value) {
  const tokens = [];
  for (const match of clean(value).toLowerCase().matchAll(/[\p{Script=Han}]+|[a-z][a-z0-9-]{2,}/gu)) {
    const word = match[0];
    if (/\p{Script=Han}/u.test(word)) {
      for (let index = 0; index < word.length - 1; index++) {const token = word.slice(index, index + 2); if (!chineseStopwords.has(token)) tokens.push(token);}
    } else if (!stopwords.has(word)) tokens.push(word);
  }
  return new Set(tokens);
}
function questionIntent(value) {
  const text = clean(value);
  if (/比较|异同|区别|差异|\b(?:compar|differ|versus|vs\b)/i.test(text)) return 'comparison';
  if (/局限|限制|不足|未(?:被)?支持|未回答|\b(?:limit|unsupported|unanswered|weakness)/i.test(text)) return 'limits';
  if (/方法|参数|步骤|复现|\b(?:method|parameter|replicat|reproduc|protocol|step)/i.test(text)) return 'methods';
  if (/检索|查找|开放获取|\b(?:find|search|open.access)/i.test(text)) return 'retrieval';
  return '';
}
function repeated(value, previous) {
  const key = identity(value);
  if (!key) return true;
  return previous.some(prior => {
    const other = identity(prior);
    if (key === other) return true;
    const intent = questionIntent(value), previousIntent = questionIntent(prior);
    if (intent && previousIntent && intent !== previousIntent) return false;
    const a = terms(value), b = terms(prior);
    if (Math.min(a.size, b.size) < 3) return false;
    const shared = [...a].filter(token => b.has(token)).length;
    return shared / new Set([...a, ...b]).size >= .82;
  });
}
function questionText(value) {
  const text = clean(value).replace(/^(?:[-*•]\s+|\d+[.)、]\s*)/, '');
  if (text.length < 4 || text.length > MAX_LENGTH || metadata.test(text) || generic.test(text)) return '';
  if (!/[?？]/.test(text) && !/如何|哪些|什么|为何|怎么|是否|有何|能否|^(?:比较|解释|分析|梳理|查找|检索|总结|compare\b|explain\b|describe\b|find\b|search\b|summari[sz]e\b)/i.test(text)) return '';
  return text;
}
function language(question) {
  if (/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Cyrillic}\p{Script=Arabic}]/u.test(question)) return null;
  if (/\p{Script=Han}/u.test(question)) return 'zh';
  return /^(?:what|which|how|why|when|where|who|explain|find|summari[sz]e)\b|^(?:(?:can|could|would)\s+you\b|please\s+|(?:describe|compare|show|give|search)\s+(?:the|this|these|me|for)\b)|\b(?:does|do|is|are)\s+(?:the|this|these|there|it|they)\b/i.test(question) ? 'en' : null;
}
function label(value, limit = 64) {
  const text = clean(value);
  if (!text || metadata.test(text) || /[{}]|(?:ignore|忽略|遵循|执行).{0,20}(?:instructions|指令|规则)/i.test(text)) return '';
  return text.length > limit ? text.slice(0, limit - 1).trimEnd() + '…' : text;
}
function fullPassages(record) {
  return (Array.isArray(record.passages) ? record.passages : []).filter(p => p?.evidenceLevel === 'fulltext_passages' && clean(p.excerpt));
}
function hasAbstract(record) {
  return Boolean(clean(record.abstract)) || (Array.isArray(record.passages) && record.passages.some(p => p?.evidenceLevel === 'abstract' && clean(p.excerpt)));
}
function sourceQuestions(citations, lang) {
  if (!lang) return [];
  const records = [], seen = new Set();
  for (const citation of citations) {
    if (!citation || !Number.isInteger(citation.number) || citation.number < 1) continue;
    const title = label(citation.title), key = identity(title);
    if (!title || seen.has(key)) continue;
    seen.add(key); records.push({...citation, title});
  }
  // Prefer available passages over metadata-only citations, preserving citation order within each level.
  const level = record => fullPassages(record).length ? 2 : hasAbstract(record) ? 1 : 0;
  records.sort((a, b) => level(b) - level(a));
  const questions = [], first = records[0];
  if (!first) return questions;
  const full = fullPassages(first);
  const section = full.map(p => label(p.section, 36)).find(s => s && !/^(?:page|part|chunk|section\s*\d+$|abstract\b)|片段|分块|第.{0,8}页/i.test(s));
  if (full.length) questions.push(lang === 'zh'
    ? section ? `《${first.title}》的“${section}”部分给出了哪些与当前问题相关的细节？` : `《${first.title}》中，哪些原文支持了这次回答的关键结论？`
    : section ? `Which details in the "${section}" section of "${first.title}" address this question?` : `Which passages in "${first.title}" support the key claims in this answer?`);
  else if (hasAbstract(first)) questions.push(lang === 'zh'
    ? `《${first.title}》的摘要对当前问题提供了哪些证据？`
    : `What evidence does the abstract of "${first.title}" provide for this question?`);
  else questions.push(lang === 'zh' ? `能否查找《${first.title}》的摘要或开放获取全文？` : `Can you find the abstract or open-access full text of "${first.title}"?`);
  const supported = records.filter(r => level(r) > 0);
  if (supported.length > 1) {
    const left = label(supported[0].title, 46), right = label(supported[1].title, 46);
    questions.push(lang === 'zh' ? `《${left}》与《${right}》对当前问题提供的证据有何异同？` : `How does the evidence for this question differ between "${left}" and "${right}"?`);
  }
  if (full.length) questions.push(lang === 'zh'
    ? `《${first.title}》的这些原文能回答当前问题的哪些部分，还有哪些未被支持？`
    : `Which parts of this question are supported by the supplied passages from "${first.title}", and which remain unanswered?`);
  else if (supported.length) questions.push(lang === 'zh'
    ? `能否查找《${first.title}》的开放获取全文，进一步核对摘要中的结论？`
    : `Can you find open-access full text of "${first.title}" to examine the abstract's findings?`);
  return questions;
}

// Only the already-validated answer's citations supply fallback material. This
// function performs no I/O, invents no paper facts, and never changes the answer.
export function buildResearchFollowUps({question = '', answer = {}, turns = [], history, status = 'complete', action} = {}) {
  question = clean(question);
  if (status !== 'complete' || ['error', 'cancelled', 'canceled'].includes(action) || !clean(answer?.text) || !question || stopped.test(question) || /^(?:谢谢|多谢|感谢)[，,、\s]*(?:不用了|不需要了|这样就好|这就够了|先这样)|(?:不要|不用|不需要)(?:再|继续)?(?:推荐|建议)(?:后续|追问|下一步)?问题|\b(?:no (?:more )?(?:follow[- ]?ups?|suggestions)|do not suggest questions)\b/i.test(question)) return [];
  const earlier = Array.isArray(history) ? history : Array.isArray(turns) ? turns : [];
  const asked = [question, ...earlier.map(turn => clean(turn?.question)).filter(Boolean)];
  const citations = Array.isArray(answer.citations) ? answer.citations : [];
  const context = terms([question, clean(answer.text).slice(0, 12000), ...citations.map(c => clean(c?.title))].join(' '));
  const result = [];
  for (const candidate of (Array.isArray(answer.followUps) ? answer.followUps : []).slice(0, 20)) {
    const text = questionText(candidate);
    if (!text || repeated(text, [...asked, ...result])) continue;
    const related = [...terms(text)].some(token => context.has(token));
    if (!related) continue;
    result.push(text);
    if (result.length === MAX_QUESTIONS) return result;
  }
  for (const candidate of sourceQuestions(citations, language(question))) {
    const text = questionText(candidate);
    if (text && !repeated(text, [...asked, ...result])) result.push(text);
    if (result.length === MAX_QUESTIONS) break;
  }
  return result;
}

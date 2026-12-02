import {publicationRequest} from './publication-request.mjs';
// Consume command vocabulary only when it accounts for the entire turn.
// Unconsumed text is a new subject, even when it follows a search verb.
const categories = {
  action: '检索 搜索 搜 查找 查 找 看看 核实',
  web: '联网 上网 网上 网络 网页 最新 版本 消息 情况 进展',
  papers: '文献 论文 文章',
  filler: '进行 做 请问 请 麻烦 你可以 可以 帮我 给我 为我 一下 一查 一搜 一找 个 更多 一些 几篇 相关 的 信息 内容 资料 这个 这件事 它 吗 么 吧',
};
const tokens = Object.entries(categories).flatMap(([kind, words]) =>
  words.split(' ').map(word => ({kind, word}))).sort((a,b) => b.word.length-a.word.length);
function commandTarget(question) {
  let rest = question.trim().replace(/[。！？?!.\s]+$/u,'').replace(/\s+/gu,'');
  const seen = new Set();
  while (rest) {
    const token = tokens.find(({word}) => rest.startsWith(word));
    if (!token) return null;
    seen.add(token.kind);
    rest = rest.slice(token.word.length);
  }
  return seen.has('action') ? (seen.has('papers') ? 'publications' : 'web') : null;
}
const continuation = /^(?:继续(?:讲|说)?|接着讲|go on|continue)[。！？?!.]*$/i;
export function topicText(question) {
  return question.trim().replace(/^(?:请)?(?:介绍|解释|说说|讲讲|搜索|检索|查找)(?:一下)?\s*/u,'')
    .replace(/(?:是什么|如何工作)[？?。]*$/u,'').replace(/[？?。]+$/u,'').trim();
}
export function resolveDialogueTopic(conversation, input, {presentationOnly, avoidSearch}) {
  const q = input.question;
  const request = ['auto','search'].includes(input.mode) && publicationRequest(q);
  const constraints = request ? {publicationTypes:request.publicationTypes,sortBy:request.sortBy} : {};
  if(request?.subject)return {...constraints,question:q,topic:request.subject,newTopic:request.subject,searchTarget:'publications'};
  const substantive = value => value && !commandTarget(value) && publicationRequest(value)?.subject!=='' && !presentationOnly(value) &&
    !continuation.test(value) && !avoidSearch.test(value);
  const latest = conversation.turns.findLast(turn => turn.status === 'complete' &&
    substantive(turn.question) && !turn.process?.topicClarification);
  const active = (conversation.activeTopic && publicationRequest(conversation.activeTopic.text)?.subject!=='' && !/^(?:综述(?:文献|文章)?|系统综述|原始研究|review)$/i.test(conversation.activeTopic.text) && conversation.activeTopic) || (latest && {text:topicText(latest.question),sourceTurnId:latest.id});
  const target = ['auto','search'].includes(input.mode) && (request ? 'publications' : commandTarget(q));
  const pending = conversation.turns.at(-1)?.process?.topicClarification;
  if (!target && pending && substantive(q) && input.mode === 'auto') {
    const subject = /^(?:两者|二者|都|比较两者)[。！？?]*$/.test(q) && active ? active.text : topicText(q);
    return {...(conversation.turns.at(-1)?.process?.publicationConstraints || {}),question:subject+'；'+(pending === 'web' ? '检索网络信息' : '检索相关文献'),topic:subject,newTopic:subject,searchTarget:pending};
  }
  if (!target) return {question:q, newTopic:substantive(q) ? topicText(q) : null,
    offline:continuation.test(q) && Boolean(conversation.turns.findLast(t => !continuation.test(t.question))?.question.match(avoidSearch))};
  const searchTarget = input.mode === 'search' ? 'publications' : target;
  if (!active?.text) return {...constraints,question:q,searchTarget,clarification:'你想检索哪个主题？'};
  const pair = active.text.match(/([A-Za-z][\w.-]*)\s*(?:和|与|或|、)\s*([A-Za-z][\w.-]*)/u);
  if (pair) return {...constraints,question:q,searchTarget,clarification:'你想检索 '+pair[1]+'、'+pair[2]+'，还是比较两者？'};
  return {...constraints,question:active.text+'；'+q, topic:active.text, sourceTurnId:active.sourceTurnId, searchTarget};
}

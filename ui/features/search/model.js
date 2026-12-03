import {searchTerms, libraryItemMatches, librarySearchFields, matchesSearchTerms, searchHitSnippet, hiddenSearchTerms} from '../../core/search.mjs';

export function searchResults(query, items, topics) {
  const terms = searchTerms(query);
  const itemResult = item => ({kind: 'item', id: item.id, title: item.title,
    meta: [item.authors, item.date].filter(Boolean).join(' · '),
    hit: searchHitSnippet(hiddenSearchTerms(terms, item.title, item.authors), item.title, item.authors, librarySearchFields(item))});
  if (!terms.length) return items.slice(0, 6).map(itemResult);
  return [
    ...items.filter(item => libraryItemMatches(item, terms)).map(itemResult),
    ...topics.filter(topic => matchesSearchTerms(terms, topic.title, topic.note, topic.question)).map(topic => ({
      kind: 'topic', id: topic.id, title: topic.title, meta: '知识域',
      hit: searchHitSnippet(hiddenSearchTerms(terms, topic.title), topic.title, topic.note, topic.question),
    })),
  ].slice(0, 30);
}
export const resultKey = result => `${result.kind}:${result.id}`;
export const resultId = result => `global-search-${encodeURIComponent(resultKey(result))}`;

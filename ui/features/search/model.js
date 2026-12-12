import { noteTitle } from '../notes/markdown.mjs';
import {
  searchTerms,
  libraryItemMatches,
  librarySearchFields,
  matchesSearchTerms,
  searchHitSnippet,
  hiddenSearchTerms,
} from '../../core/search.mjs';

export function searchResults(query, items, topics, notes = []) {
  const terms = searchTerms(query);
  const itemResult = (item) => ({
    kind: 'item',
    id: item.id,
    title: item.title,
    meta: [item.authors, item.date].filter(Boolean).join(' · '),
    hit: searchHitSnippet(
      hiddenSearchTerms(terms, item.title, item.authors),
      item.title,
      item.authors,
      librarySearchFields(item),
    ),
  });
  if (!terms.length) return items.slice(0, 6).map(itemResult);
  // Reserve space for every kind, even with hundreds of matching library items.
  const groups = [[], [], []];
  for (const item of items) {
    if (libraryItemMatches(item, terms)) groups[0].push(itemResult(item));
    if (groups[0].length === 30) break;
  }
  for (const topic of topics) {
    const fields = [
      topic.note,
      topic.question,
      ...(topic.project?.questions || []).map((q) => q.text),
    ];
    if (!matchesSearchTerms(terms, topic.title, fields)) continue;
    groups[1].push({
      kind: 'topic',
      id: topic.id,
      title: topic.title,
      meta: '研究项目',
      hit: searchHitSnippet(hiddenSearchTerms(terms, topic.title), fields),
    });
    if (groups[1].length === 30) break;
  }
  for (const note of notes) {
    if (note.deletedAt) continue;
    const body = note.body.replace(/\(knowhow-source:[^)]*\)/g, '');
    if (!matchesSearchTerms(terms, body)) continue;
    const title = noteTitle(body);
    groups[2].push({
      kind: 'note',
      id: note.id,
      title,
      meta: '笔记',
      hit: searchHitSnippet(hiddenSearchTerms(terms, title), body),
    });
    if (groups[2].length === 30) break;
  }
  const ranked = [];
  for (let i = 0; i < 30; i++) {
    for (const group of groups) if (group[i]) ranked.push(group[i]);
  }
  return ranked
    .slice(0, 30)
    .sort(
      (a, b) =>
        Number(matchesSearchTerms(terms, b.title)) -
        Number(matchesSearchTerms(terms, a.title)),
    );
}
export const resultKey = (result) => `${result.kind}:${result.id}`;
export const resultId = (result) =>
  `global-search-${encodeURIComponent(resultKey(result))}`;

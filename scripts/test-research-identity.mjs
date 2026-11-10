import assert from 'node:assert/strict';
import {
  normalizeResearchDOI, researchIdentity, compatibleResearchIdentity, sharedResearchIdentity,
  matchesResearchPublication, deduplicateResearch, parseArxivFeed, record,
} from '../lib/research-search.mjs';
import * as identity from '../lib/research-identity.mjs';
import {importResearchCandidates} from '../lib/research-sessions.mjs';
import {emptyState} from '../lib/pkm.mjs';

const paper = (fields = {}, source = 'crossref') => record(source, {
  title: 'Cell therapy outcomes', date: '2025-03', authors: ['Ada Example'], ...fields,
});
const permutations = list => list.length < 2 ? [list] : list.flatMap((item, i) =>
  permutations(list.filter((_, j) => j !== i)).map(rest => [item, ...rest]));
const checkPermutations = (records, check) => {
  const snapshot = structuredClone(records);
  for (const order of permutations(records)) check(deduplicateResearch(order, [['cell'], ['therapy']]));
  assert.deepEqual(records, snapshot, 'deduplication must not mutate input metadata');
};

assert.equal(normalizeResearchDOI, identity.normalizeResearchDOI, 'old import surface re-exports canonical helper');
assert.equal(normalizeResearchDOI('https://doi.org/10.1234%2FABC'), '10.1234/abc');
assert.equal(normalizeResearchDOI('10.1234/%ZZ'), null);
assert.deepEqual(researchIdentity({doi: '10.1234/A', pmcid: 'pmc123', openalex: 'https://openalex.org/w12'}),
  {doi: '10.1234/a', pmid: null, pmcid: 'PMC123', arxiv: null, openalex: 'W12'});
assert.equal(compatibleResearchIdentity({doi: '10.1234/a'}, {doi: '10.1234/b'}), false);
assert.equal(sharedResearchIdentity({pmcid: 'pmc123'}, {pmcid: 'PMC123'}), true);
assert.equal(matchesResearchPublication(paper({doi: '10.1234/a'}), paper({pmid: '123'})), false);
assert.equal(matchesResearchPublication({...paper(), doi: 'invalid'}, {...paper(), pmid: 'invalid'}), true);

checkPermutations([paper({doi: '10.1234/a'}), paper({doi: 'https://doi.org/10.1234/A', pmid: '123'}, 'pubmed')], result => {
  assert.equal(result.length, 1);
  assert.equal(result[0].id, 'research:10.1234/a', 'ordinary candidate IDs remain unchanged');
  assert.equal(result[0].pmid, '123');
  assert.equal(result[0].sourceRecords.length, 2);
});
checkPermutations([paper({doi: '10.1234/a'}), paper(), paper({doi: '10.1234/b'})], result => {
  assert.equal(result.length, 3, 'title-only bridge cannot choose between conflicting DOIs by arrival order');
  assert.equal(result.filter(r => r.dedupAmbiguous).length, 1);
});
const conflict = [paper({doi: '10.1234/a', pmid: '1'}), paper({doi: '10.1234/a', pmid: '2'})];
let conflictIds;
checkPermutations(conflict, result => {
  assert.equal(result.length, 2);
  const ids = result.map(r => r.id).sort();
  assert.equal(new Set(ids).size, 2, 'same DOI with conflicting identifiers must have separate citation keys');
  assert.ok(ids.every(id => id.length < 200));
  conflictIds ??= ids;
  assert.deepEqual(ids, conflictIds);
});

const arxiv1 = paper({arxiv: '2501.12345v1'}, 'arxiv');
const arxiv2 = paper({arxiv: '2501.12345v2'}, 'arxiv');
const arxivBase = paper({arxiv: '2501.12345'}, 'arxiv');
assert.equal(compatibleResearchIdentity(arxiv1, arxiv2), false);
assert.equal(matchesResearchPublication(arxiv1, arxiv2), false, 'explicit versions never match as the same publication');
assert.equal(matchesResearchPublication(arxiv1, arxivBase), true);
assert.equal(identity.researchVersionIdentity(arxiv2).arxivVersion, '2');
assert.equal(JSON.stringify(researchIdentity(arxiv2)), JSON.stringify({doi: null, pmid: null, pmcid: null, arxiv: '2501.12345', openalex: null}), 'saved native-answer versionIdentity signatures remain byte-for-byte compatible');
checkPermutations([arxiv1, arxivBase], result => {
  assert.equal(result.length, 1);
  assert.equal(result[0].arxiv, '2501.12345v1', 'merging unversioned metadata preserves known version');
});
checkPermutations([arxiv1, arxiv2, arxivBase], result => {
  assert.equal(result.length, 3, 'unversioned metadata must not bridge explicit versions');
  assert.equal(new Set(result.map(r => r.id)).size, 3);
});
const feed = '<feed xmlns="http://www.w3.org/2005/Atom"><entry><id>http://arxiv.org/abs/2501.12345v2</id><title>Cell therapy</title></entry></feed>';
assert.equal(parseArxivFeed(feed).entries[0].id, '2501.12345v2', 'source adapter preserves explicit arXiv version');

const ranked = deduplicateResearch([
  paper({doi: '10.1234/partial', title: 'Cell cells cellular cell', abstract: 'Cell treatments'}),
  paper({doi: '10.1234/full', title: 'Cell therapy outcomes'}),
], [['cell', 'cells', 'cellular'], ['therapy']]);
assert.equal(ranked[0].doi, '10.1234/full', 'concept coverage beats repeating one concept');
assert.equal(ranked[0].rank.coverage, 1);
assert.ok(ranked[1].rank.coverage < 1);

checkPermutations([paper({doi: '10.1234/' + 'a'.repeat(450), pmid: '1'}), paper({doi: '10.1234/' + 'a'.repeat(450), pmid: '2'})], result => {
  assert.ok(result.every(r => r.id.length < 200), 'collision keys stay compact even for long DOIs');
  assert.equal(new Set(result.map(r => r.id)).size, 2);
});
const repeated = Array.from({length: 300}, () => paper({doi: '10.1234/same'}));
assert.equal(deduplicateResearch(repeated).length, 1, 'large identical result batches still merge');


let importSessionSequence = 0;
const importPapers = (records, state = emptyState(), sessionId = 'session-' + (++importSessionSequence)) => {
  const candidates = records.map((r, i) => ({...r, id: 'candidate-' + i, type: 'article'}));
  return importResearchCandidates(state, {id: sessionId, createdAt: '2026-11-10T10:00:00.000Z', candidates, plan: {}}, {
    confirmed: true, candidateIds: candidates.map(c => c.id), typeConfirmations: Object.fromEntries(candidates.map(c => [c.id, 'article'])),
  }, '2026-11-10T10:00:00.000Z');
};
assert.equal(importPapers([paper({doi: '10.1234/a'}), paper({doi: 'https://doi.org/10.1234/A'})]).result.added, 1);
assert.equal(importPapers([paper({pmid: '123'}), paper({pmid: '123'})]).result.added, 1);
assert.equal(importPapers(conflict).result.added, 2, 'import must preserve shared DOI with conflicting PMID');
assert.equal(importPapers([paper({doi: '10.1234/a'}), paper({pmid: '123'})]).result.added, 2, 'title does not join unrelated strong identifiers');
assert.equal(importPapers([paper({date: ''}), paper({date: ''})]).result.added, 2, 'absent years never identify a publication by title');
assert.equal(importPapers([paper({date: 'undated'}), paper({date: 'undated'})]).result.added, 2);
assert.equal(importPapers([{...paper(), year: null, date: '2025-nonsense'}, {...paper(), year: null, date: '2025-nonsense'}]).result.added, 2);
const versions = deduplicateResearch([arxiv1, arxiv2, arxivBase]);
for (const order of permutations(versions)) {
  const imported = importPapers(order);
  assert.equal(imported.result.added, 3, 'import preserves ambiguous unversioned record and both explicit versions');
  const second = importPapers([arxiv1, arxiv2], imported.state);
  assert.equal(second.result.added, 0, 'known version reimports are skipped using persisted provenance');
}
const provenance = importPapers([paper({pmcid: 'PMC123', arxiv: '2501.12345v2', openalex: 'W123'})]).state.items[0].provenance.identifiers;
assert.deepEqual(provenance, {doi: '', pmid: '', pmcid: 'PMC123', arxiv: '2501.12345v2', openalex: 'W123'});
const pmcState = importPapers([paper({pmcid: 'PMC123'})]).state;
assert.equal(importPapers([paper({pmcid: 'pmc123', title: 'Changed source title'})], pmcState).result.added, 0);
const ambiguousPapers = deduplicateResearch([paper({doi: '10.1234/a'}), paper(), paper({doi: '10.1234/b'})]);
const firstAmbiguous = importPapers(ambiguousPapers, emptyState(), 'immutable-ambiguous-session');
assert.equal(firstAmbiguous.result.added, 3);
const retryAmbiguous = importPapers(ambiguousPapers, firstAmbiguous.state, 'immutable-ambiguous-session');
assert.equal(retryAmbiguous.result.added, 0, 'retrying an identical session must not re-add identifierless ambiguous candidates');
assert.equal(retryAmbiguous.result.skipped, 3);
assert.deepEqual(retryAmbiguous.state, firstAmbiguous.state, 'retry leaves every imported record unchanged');
assert.ok(firstAmbiguous.state.items.every(item => item.provenance.candidateId && item.provenance.sessionId === 'immutable-ambiguous-session'));
const newAmbiguousSession = importPapers(ambiguousPapers, firstAmbiguous.state);
assert.equal(newAmbiguousSession.result.added, 1, 'a new session cannot use a reused local candidate ID as publication identity');
const missingDateSession = [paper({date: ''}), paper({date: ''})];
const firstMissingDate = importPapers(missingDateSession, emptyState(), 'immutable-missing-date-session');
assert.equal(importPapers(missingDateSession, firstMissingDate.state, 'immutable-missing-date-session').result.added, 0);
assert.equal(importPapers(missingDateSession, firstMissingDate.state).result.added, 2);
console.log('PASS: canonical identity, immutable/order-independent deduplication, distinct IDs and versions, ranking, import compatibility and persisted identifier provenance.');

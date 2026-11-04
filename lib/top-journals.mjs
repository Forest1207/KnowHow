const UA = 'KnowledgeAtlas/3.0 (top-journal latest lookup)';
const FIELDS = {
 cns: {label: 'CNS', journals: [
  {name: 'Nature', issns: ['0028-0836']},
  {name: 'Science', issns: ['0036-8075']},
  {name: 'Cell', issns: ['0092-8674']}
 ]},
 bioinformatics: {label: '生物信息学', journals: [
  {name: 'Nature Biotechnology', issns: ['1087-0156']},
  {name: 'Nature Methods', issns: ['1548-7091']},
  {name: 'Nature Genetics', issns: ['1061-4036']},
  {name: 'Nature Reviews Genetics', issns: ['1471-0056']},
  {name: 'Genome Biology', issns: ['1474-760X']},
  {name: 'Genome Research', issns: ['1088-9051']},
  {name: 'Nucleic Acids Research', issns: ['0305-1048']},
  {name: 'Bioinformatics', issns: ['1367-4803']},
  {name: 'Briefings in Bioinformatics', issns: ['1467-5463']},
  {name: 'Cell Systems', issns: ['2405-4712']}
 ]},
 'medical-ai': {label: '医学人工智能', journals: [
  {name: 'Nature Medicine', issns: ['1078-8956']},
  {name: 'The Lancet Digital Health', issns: ['2589-7500']},
  {name: 'npj Digital Medicine', issns: ['2398-6352']},
  {name: 'Journal of Biomedical Informatics', issns: ['1532-0464']},
  {name: 'Medical Image Analysis', issns: ['1361-8415']},
  {name: 'IEEE Transactions on Medical Imaging', issns: ['0278-0062']}
 ]},
 'computer-science': {label: '计算机科学', journals: [
  {name: 'Nature Machine Intelligence', issns: ['2522-5839']},
  {name: 'Journal of the ACM', issns: ['0004-5411']},
  {name: 'IEEE Transactions on Pattern Analysis and Machine Intelligence', issns: ['0162-8828']},
  {name: 'International Journal of Computer Vision', issns: ['0920-5691']},
  {name: 'Artificial Intelligence', issns: ['0004-3702']},
  {name: 'Journal of Machine Learning Research', issns: ['1532-4435']}
 ]}
};

export const TOP_JOURNAL_FIELDS = Object.fromEntries(Object.entries(FIELDS).map(([key, value]) => [key, value.label]));

const clean = value => String(value ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const date = value => {
 const parts = value?.['date-parts']?.[0];
 if (!Array.isArray(parts) || !parts.length) return '';
 return parts.length >= 3 ? `${parts[0]}-${String(parts[1]).padStart(2, '0')}-${String(parts[2]).padStart(2, '0')}` : parts.length === 2 ? `${parts[0]}-${String(parts[1]).padStart(2, '0')}` : String(parts[0]);
};
const authors = item => (item?.author || []).map(author => [author?.given, author?.family].filter(Boolean).join(' ').trim()).filter(Boolean).slice(0, 20).join('; ');

async function journalRows(journal, since, rows, fetchImpl) {
 const issn = journal.issns[0];
 const url = new URL('https://api.crossref.org/works');
 url.searchParams.set('filter', `issn:${issn},from-pub-date:${since}`);
 url.searchParams.set('sort', 'published');
 url.searchParams.set('order', 'desc');
 url.searchParams.set('rows', String(rows));
 url.searchParams.set('select', 'DOI,title,author,published,container-title,type,URL,abstract');
 let response;
 try { response = await fetchImpl(url, {signal: AbortSignal.timeout(12000), headers: {Accept: 'application/json', 'User-Agent': UA}}); } catch (error) { throw error; }
 if (!response.ok) throw new Error('Crossref HTTP ' + response.status);
 let payload;
 try { payload = await response.json(); } catch (error) { throw new Error('Crossref response invalid'); }
 return Array.isArray(payload?.message?.items) ? payload.message.items : [];
}

export async function latestTopJournalArticles(field, {days = 30, rows = 5, fetchImpl = fetch, pauseMs = 300} = {}) {
 const config = FIELDS[field];
 if (!config) throw Object.assign(new Error('未知领域'), {status: 400});
 const safeDays = Math.max(1, Math.min(90, Number(days) || 30));
 const safeRows = Math.max(1, Math.min(20, Number(rows) || 5));
 const since = new Date(Date.now() - safeDays * 86400000).toISOString().slice(0, 10);
 const items = new Map();
 const warnings = [];
 for (let index = 0; index < config.journals.length; index++) {
  const journal = config.journals[index];
  try {
   const journalItems = await journalRows(journal, since, safeRows, fetchImpl);
   for (const raw of journalItems) {
    const doi = clean(raw?.DOI).toLowerCase();
    if (!doi || items.has(doi)) continue;
    const title = clean(Array.isArray(raw?.title) ? raw.title[0] : raw?.title);
    if (!title) continue;
    items.set(doi, {
     title, authors: authors(raw), journal: journal.name, date: date(raw?.published),
     doi, url: 'https://doi.org/' + doi, abstract: clean(raw?.abstract), type: clean(raw?.type),
     container: clean(Array.isArray(raw?.['container-title']) ? raw['container-title'][0] : raw?.['container-title'])
    });
   }
  } catch {
   warnings.push(journal.name);
  }
  if (pauseMs > 0 && index < config.journals.length - 1) await new Promise(resolve => setTimeout(resolve, pauseMs));
 }
 return {
  field, label: config.label, days: safeDays, since,
  count: items.size,
  items: [...items.values()].sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.journal.localeCompare(b.journal)),
  warnings
 };
}

"""Scholarly sources: arXiv, PubMed, Europe PMC search; references/citations; open-access full text."""
import asyncio
import re
import time
import xml.etree.ElementTree as ET
from urllib.parse import urlparse

import httpx

from pasa.ar5iv import parse_html

ALLOWED_HOSTS = {'export.arxiv.org', 'ar5iv.labs.arxiv.org', 'eutils.ncbi.nlm.nih.gov', 'www.ebi.ac.uk'}
SPACING = {'export.arxiv.org': 3.0, 'ar5iv.labs.arxiv.org': 0.5, 'eutils.ncbi.nlm.nih.gov': 0.4, 'www.ebi.ac.uk': 0.2}
ATOM = {'a': 'http://www.w3.org/2005/Atom', 'arxiv': 'http://arxiv.org/schemas/atom', 'os': 'http://a9.com/-/spec/opensearch/1.1/'}
MAX_BYTES = 8 * 1024 * 1024
STOP = set('a an and are as at be by for from how in into is of on or the to using via what which with within without'.split())


class SourceError(ValueError):
    """A public error code, never an upstream response or request URL."""
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


class SearchResults(list):
    def __init__(self, papers, total: int | None = None):
        super().__init__(papers)
        self.total = total


def safe_source_error(error: BaseException) -> dict:
    if isinstance(error, httpx.HTTPStatusError):
        status = error.response.status_code
        return {'error': 'rate_limited' if status == 429 else 'http_error', 'httpStatus': status}
    if isinstance(error, (httpx.TimeoutException, TimeoutError)):
        return {'error': 'request_timeout'}
    if isinstance(error, httpx.HTTPError):
        return {'error': 'request_failed'}
    if isinstance(error, SourceError):
        return {'error': error.code}
    if isinstance(error, (ValueError, TypeError, KeyError, AttributeError, ET.ParseError)):
        return {'error': 'invalid_response'}
    return {'error': 'source_failed'}


def result_count(value) -> int:
    if isinstance(value, bool) or not re.fullmatch(r'\d+', str(value)):
        raise SourceError('invalid_response')
    return int(value)


def xml_root(body: str | bytes, expected: str):
    text = body.decode('utf-8', errors='replace') if isinstance(body, bytes) else body
    if re.search(r'<!ENTITY|<!DOCTYPE[^>]*\[', text, re.I):
        raise SourceError('invalid_response')
    root = ET.fromstring(body)
    if root.tag != expected:
        raise SourceError('invalid_response')
    if any(e.tag.rsplit('}', 1)[-1].lower() == 'error' for e in root.iter()):
        raise SourceError('source_error')
    return root


def title_key(title: str) -> str:
    return re.sub(r'[^a-z0-9]', '', (title or '').lower())


def plain(value) -> str:
    return ' '.join(str(value or '').split())


def words(query: str, n: int = 8) -> list[str]:
    out = []
    for w in re.findall(r'[A-Za-z0-9][A-Za-z0-9+#.-]*', query):
        w = w.strip('.-')
        if len(w) > 1 and w.lower() not in STOP and w.lower() not in (x.lower() for x in out):
            out.append(w)
    return out[:n]


class Sources:
    def __init__(self, timeout: float = 30):
        self.client = httpx.AsyncClient(timeout=timeout, follow_redirects=False, headers={'User-Agent': 'KnowHow-literature-agent/1.0 (scholarly search)'})
        self.locks = {h: asyncio.Lock() for h in ALLOWED_HOSTS}
        self.last = {h: 0.0 for h in ALLOWED_HOSTS}
        self.requests = 0
        self.ar5iv_cache: dict[str, dict | None] = {}

    async def close(self):
        await self.client.aclose()

    async def get(self, url: str, params: dict | None = None) -> httpx.Response:
        host = urlparse(url).hostname
        if urlparse(url).scheme != 'https' or host not in ALLOWED_HOSTS:
            raise SourceError('host_not_allowed')
        for attempt in range(3):
            async with self.locks[host]:
                wait = self.last[host] + SPACING[host] - time.monotonic()
                if wait > 0:
                    await asyncio.sleep(wait)
                self.last[host] = time.monotonic()
                self.requests += 1
                r = await self.client.get(url, params=params)
            if r.status_code in (429, 500, 502, 503, 504) and attempt < 2:
                await asyncio.sleep(4 * (attempt + 1))
                continue
            r.raise_for_status()
            if len(r.content) > MAX_BYTES:
                raise SourceError('response_too_large')
            return r
        r.raise_for_status()
        return r

    # ---------- arXiv ----------
    def _atom(self, text: str) -> list[dict]:
        root = xml_root(text, '{http://www.w3.org/2005/Atom}feed')
        total = result_count(root.findtext('os:totalResults', None, ATOM))
        out = []
        for e in root.findall('a:entry', ATOM):
            paper_id = e.findtext('a:id', '', ATOM).strip()
            if '/api/errors' in paper_id:
                raise SourceError('source_error')
            m = re.search(r'arxiv\.org/abs/([\w./-]+?)(?:v\d+)?$', paper_id)
            if not m:
                raise SourceError('invalid_response')
            doi = e.findtext('arxiv:doi', '', ATOM)
            if not plain(e.findtext('a:title', '', ATOM)):
                raise SourceError('invalid_response')
            out.append({'title': plain(e.findtext('a:title', '', ATOM)), 'abstract': plain(e.findtext('a:summary', '', ATOM)),
                        'authors': [plain(a.findtext('a:name', '', ATOM)) for a in e.findall('a:author', ATOM)][:19],
                        'date': e.findtext('a:published', '', ATOM)[:10], 'journal': plain(e.findtext('arxiv:journal_ref', '', ATOM)) or 'arXiv',
                        'doi': doi.lower() or None, 'pmid': None, 'arxiv': m.group(1), 'source': 'arXiv'})
        if bool(total) != bool(out) or total < len(out):
            raise SourceError('invalid_response')
        return SearchResults(out, total)

    async def arxiv_search(self, query: str, n: int, year_from=None, year_to=None, boolean: bool = False) -> list[dict]:
        q = query if boolean else ' AND '.join('all:' + w for w in words(query))
        if not q:
            raise SourceError('invalid_query')
        if year_from or year_to:
            q = f'({q}) AND submittedDate:[{year_from or 1990}01010000 TO {year_to or 2100}12312359]'
        r = await self.get('https://export.arxiv.org/api/query', {'search_query': q, 'start': 0, 'max_results': n, 'sortBy': 'relevance'})
        return self._atom(r.text)

    async def arxiv_by_titles(self, titles: list[str]) -> dict[str, dict]:
        """Resolve reference titles (PaSa search_paper_by_title) in batches of 8 per request."""
        found = {}
        for i in range(0, len(titles), 8):
            batch = [t for t in titles[i:i + 8] if len(words(t, 12)) >= 2]
            if not batch:
                continue
            q = ' OR '.join('(' + ' AND '.join('ti:' + w for w in words(t, 8)) + ')' for t in batch)
            try:
                r = await self.get('https://export.arxiv.org/api/query', {'search_query': q, 'start': 0, 'max_results': 3 * len(batch)})
            except (httpx.HTTPError, ValueError):
                continue
            keys = {title_key(t): t for t in batch}
            for paper in self._atom(r.text):
                if title_key(paper['title']) in keys:
                    found[keys[title_key(paper['title'])]] = paper
        return found

    async def ar5iv(self, arxiv_id: str) -> dict | None:
        if arxiv_id in self.ar5iv_cache:
            return self.ar5iv_cache[arxiv_id]
        doc = None
        if re.fullmatch(r'\d{4}\.\d{4,5}', arxiv_id):
            try:
                r = await self.get(f'https://ar5iv.labs.arxiv.org/html/{arxiv_id}')
                if 'ltx_document' in r.text:
                    doc = parse_html(r.text)
            except (httpx.HTTPError, ValueError, AttributeError):
                doc = None
        self.ar5iv_cache[arxiv_id] = doc
        return doc

    # ---------- PubMed ----------
    async def pubmed_search(self, query: str, n: int, year_from=None, year_to=None, boolean: bool = False) -> list[dict]:
        term = query if boolean else ' AND '.join(words(query))
        if not term:
            raise SourceError('invalid_query')
        if year_from or year_to:
            term = f'({term}) AND ({year_from or 1800}:{year_to or 2100}[Date - Publication])'
        r = await self.get('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi', {'db': 'pubmed', 'term': term, 'retmode': 'json', 'retmax': n, 'sort': 'relevance', 'tool': 'KnowHow'})
        data = r.json()
        if not isinstance(data, dict) or data.get('error'):
            raise SourceError('source_error' if isinstance(data, dict) and data.get('error') else 'invalid_response')
        result = data.get('esearchresult')
        if not isinstance(result, dict) or not isinstance(result.get('idlist'), list):
            raise SourceError('invalid_response')
        if result.get('ERROR') or result.get('error'):
            raise SourceError('source_error')
        errors = result.get('errorlist', {})
        if not isinstance(errors, dict) or any(not isinstance(items, list) or any(not isinstance(item, str) for item in items) for items in errors.values()):
            raise SourceError('invalid_response')
        for kind, items in errors.items():
            if not items:
                continue
            if kind.lower() in ('fieldnotfound', 'fieldsnotfound'):
                raise SourceError('invalid_query')
            # Unmatched phrases are normal translation feedback, including valid zero-hit searches.
            if kind.lower() not in ('phrasenotfound', 'phrasesnotfound'):
                raise SourceError('source_error')
        total = result_count(result.get('count'))
        ids = result['idlist'][:n]
        if any(not isinstance(i, str) or not i.isdigit() for i in ids) or bool(total) != bool(ids) or total < len(ids):
            raise SourceError('invalid_response')
        return SearchResults(await self.pubmed_fetch(ids), total)

    async def pubmed_fetch(self, ids: list[str]) -> list[dict]:
        if not ids:
            return []
        r = await self.get('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi', {'db': 'pubmed', 'id': ','.join(ids), 'retmode': 'xml', 'tool': 'KnowHow'})
        out = {}
        root = xml_root(r.content, 'PubmedArticleSet')
        for art in root.iter('PubmedArticle'):
            pmid = art.findtext('MedlineCitation/PMID') or ''
            a = art.find('MedlineCitation/Article')
            if a is None or not pmid.isdigit():
                continue
            abstract = '\n'.join(((t.get('Label') + ': ') if t.get('Label') else '') + plain(''.join(t.itertext())) for t in a.findall('Abstract/AbstractText'))
            authors = [plain(x.findtext('CollectiveName') or ' '.join(filter(None, [x.findtext('ForeName'), x.findtext('LastName')]))) for x in a.findall('AuthorList/Author')]
            doi = next((plain(x.text) for x in art.findall('PubmedData/ArticleIdList/ArticleId') if x.get('IdType') == 'doi'), None)
            pmc = next((plain(x.text) for x in art.findall('PubmedData/ArticleIdList/ArticleId') if x.get('IdType') == 'pmc'), None)
            year = a.findtext('Journal/JournalIssue/PubDate/Year') or (re.search(r'\d{4}', a.findtext('Journal/JournalIssue/PubDate/MedlineDate') or '') or [None])[0]
            out[pmid] = {'title': plain(''.join(a.find('ArticleTitle').itertext())) if a.find('ArticleTitle') is not None else '', 'abstract': abstract,
                         'authors': [x for x in authors if x][:19], 'date': year or '', 'journal': plain(a.findtext('Journal/Title')), 'doi': doi.lower() if doi else None,
                         'pmid': pmid, 'pmcid': pmc, 'arxiv': None, 'source': 'PubMed',
                         'publicationTypes': [plain(x.text) for x in a.findall('PublicationTypeList/PublicationType')]}
        papers = [out[i] for i in ids if i in out and out[i]['title']]
        if not papers:
            raise SourceError('invalid_response')
        return papers

    # ---------- Europe PMC ----------
    @staticmethod
    def _epmc(r: dict) -> dict:
        return {'title': plain(r.get('title')).rstrip('.'), 'abstract': plain(re.sub(r'<[^>]+>', ' ', r.get('abstractText') or '')),
                'authors': [plain(a.get('fullName')) for a in (r.get('authorList') or {}).get('author', []) if a.get('fullName')][:19],
                'date': r.get('firstPublicationDate') or r.get('pubYear') or '', 'journal': plain(((r.get('journalInfo') or {}).get('journal') or {}).get('title')),
                'doi': (r.get('doi') or '').lower() or None, 'pmid': r.get('pmid') or (r.get('id') if r.get('source') == 'MED' else None),
                'pmcid': r.get('pmcid'), 'arxiv': None, 'source': 'EuropePMC', 'citedBy': r.get('citedByCount'),
                'openAccess': r.get('isOpenAccess') == 'Y', 'publicationTypes': (r.get('pubTypeList') or {}).get('pubType', [])}

    def _epmc_results(self, data) -> SearchResults:
        if not isinstance(data, dict):
            raise SourceError('invalid_response')
        if data.get('error') or data.get('errMsg') or data.get('errorMessage'):
            raise SourceError('source_error')
        total = result_count(data.get('hitCount'))
        results = data.get('resultList')
        if not isinstance(results, dict) or not isinstance(results.get('result'), list):
            raise SourceError('invalid_response')
        items = results['result']
        if bool(total) != bool(items) or total < len(items) or any(not isinstance(x, dict) or not isinstance(x.get('title'), str) or not x['title'].strip() for x in items):
            raise SourceError('invalid_response')
        return SearchResults([self._epmc(x) for x in items], total)

    async def epmc_search(self, query: str, n: int, year_from=None, year_to=None, boolean: bool = False) -> list[dict]:
        q = query if boolean else ' AND '.join(words(query))
        if not q:
            raise SourceError('invalid_query')
        if year_from or year_to:
            q = f'({q}) AND FIRST_PDATE:[{year_from or 1800}-01-01 TO {year_to or 2100}-12-31]'
        r = await self.get('https://www.ebi.ac.uk/europepmc/webservices/rest/search', {'query': q, 'format': 'json', 'resultType': 'core', 'pageSize': n})
        results = self._epmc_results(r.json())
        return SearchResults(results[:n], results.total)

    async def epmc_links(self, pmid: str, kind: str, n: int) -> list[str]:
        r = await self.get(f'https://www.ebi.ac.uk/europepmc/webservices/rest/MED/{pmid}/{kind}', {'format': 'json', 'pageSize': n, 'page': 1})
        data = r.json()
        items = (data.get('referenceList') or {}).get('reference', []) if kind == 'references' else (data.get('citationList') or {}).get('citation', [])
        return [str(x['id']) for x in items if x.get('source') == 'MED' and str(x.get('id', '')).isdigit()][:n]

    async def epmc_by_pmids(self, pmids: list[str]) -> list[dict]:
        out = []
        for i in range(0, len(pmids), 40):
            batch = pmids[i:i + 40]
            r = await self.get('https://www.ebi.ac.uk/europepmc/webservices/rest/search', {'query': '(' + ' OR '.join('EXT_ID:' + p for p in batch) + ') AND SRC:MED', 'format': 'json', 'resultType': 'core', 'pageSize': len(batch)})
            out += self._epmc_results(r.json())
        return out

    async def epmc_fulltext(self, pmcid: str) -> dict[str, str]:
        """JATS full text from Europe PMC (open-access subset) as {section title: text}."""
        if not re.fullmatch(r'PMC\d+', pmcid or ''):
            return {}
        try:
            r = await self.get(f'https://www.ebi.ac.uk/europepmc/webservices/rest/{pmcid}/fullTextXML')
            root = ET.fromstring(r.content)
        except (httpx.HTTPError, ValueError, ET.ParseError):
            return {}
        sections = {}
        def walk(sec, prefix):
            name = ' '.join(filter(None, [prefix, plain(sec.findtext('title'))])) or 'Body'
            text = ' '.join(plain(''.join(p.itertext())) for p in sec.findall('p'))
            if len(text) > 80:
                sections[name] = text
            for child in sec.findall('sec'):
                walk(child, name)
        body = root.find('body')
        if body is not None:
            for sec in body.findall('sec') or [body]:
                walk(sec, '')
        return sections

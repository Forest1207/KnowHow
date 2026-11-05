"""Scholarly sources: arXiv, PubMed, Europe PMC search; references/citations; open-access full text."""
import asyncio
import os
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
import re
import time
import xml.etree.ElementTree as ET
from urllib.parse import urlparse, unquote

import httpx

from pasa.ar5iv import parse_html

ALLOWED_HOSTS = {'export.arxiv.org', 'arxiv.org', 'ar5iv.labs.arxiv.org', 'eutils.ncbi.nlm.nih.gov', 'www.ebi.ac.uk', 'api.openalex.org'}
SPACING = {'arxiv.org': 1.0, 'export.arxiv.org': 3.0, 'ar5iv.labs.arxiv.org': 0.5, 'eutils.ncbi.nlm.nih.gov': 0.4, 'www.ebi.ac.uk': 0.2, 'api.openalex.org': 0.2}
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



def normalize_doi(value) -> str | None:
    value = unquote(plain(value)).lower()
    value = re.sub(r'^(?:doi:\s*|https?://(?:dx\.)?doi\.org/)', '', value)
    return value if re.fullmatch(r'10\.\d{4,9}/\S+', value) else None


def publication_identity(paper: dict) -> dict:
    """Identifiers from one publication version, normalized for comparison."""
    pmid, pmcid = str(paper.get('pmid') or ''), str(paper.get('pmcid') or '').upper()
    return {'doi': normalize_doi(paper.get('doi')),
            'pmid': pmid if re.fullmatch(r'\d{1,12}', pmid) else None,
            'pmcid': pmcid if re.fullmatch(r'PMC\d+', pmcid) else None}


def publication_identity_matches(expected: dict, actual: dict, required=()) -> bool:
    left, right = publication_identity(expected), publication_identity(actual)
    return (not any(left[k] and right[k] and left[k] != right[k] for k in left)
            and all(left.get(k) and left[k] == right.get(k) for k in required))


def apply_biomedical_identity(paper: dict, matched: dict | None) -> bool:
    """Adopt one corroborated source identity atomically, retaining its provenance."""
    if not matched:
        return False
    expected, actual = publication_identity(paper), publication_identity(matched)
    anchor = next((k for k in ('doi', 'pmid', 'pmcid') if expected[k]), None)
    if not anchor or expected[anchor] != actual[anchor] or matched.get('source') not in ('PubMed', 'EuropePMC'):
        return False
    paper.update(actual)
    if matched.get('abstract'):
        paper['abstract'] = matched['abstract']
    source = matched['source']
    record = {'source': source, 'id': actual['pmid'] or actual['pmcid'] or actual['doi'],
              **actual, 'status': 'matched', 'publicationTypes': matched.get('publicationTypes') or [],
              'abstract': matched.get('abstract') or None,
              'abstractStatus': 'available' if matched.get('abstract') else 'missing',
              'evidenceFamily': 'PubMed' if actual['pmid'] else source}
    if record not in paper.setdefault('sourceRecords', []):
        paper['sourceRecords'].append(record)
    paper['sources'] = list(dict.fromkeys((paper.get('sources') or []) + [source]))
    return True


def retry_after(value: str | None) -> float | None:
    if not value:
        return None
    try:
        return max(0.0, float(value))
    except ValueError:
        try:
            date = parsedate_to_datetime(value)
            if date.tzinfo is None:
                date = date.replace(tzinfo=timezone.utc)
            return max(0.0, (date - datetime.now(timezone.utc)).total_seconds())
        except (ValueError, TypeError, OverflowError):
            return None


def openalex_id(value) -> str | None:
    match = re.fullmatch(r'(?:https://openalex.org/)?(W\d+)', str(value or ''), re.I)
    return match.group(1).upper() if match else None


def reconstruct_abstract(index) -> str:
    if not isinstance(index, dict):
        return ''
    positions = {}
    for word, offsets in index.items():
        if isinstance(word, str) and isinstance(offsets, list):
            for offset in offsets:
                if isinstance(offset, int) and not isinstance(offset, bool) and 0 <= offset < 20000:
                    positions.setdefault(offset, word)
    return ' '.join(positions[i] for i in sorted(positions))


class Sources:
    def __init__(self, timeout: float = 30):
        self.client = httpx.AsyncClient(timeout=timeout, follow_redirects=False, headers={'User-Agent': 'KnowHow-literature-agent/1.0 (scholarly search)'})
        self.locks = {h: asyncio.Lock() for h in ALLOWED_HOSTS}
        self.last = {h: 0.0 for h in ALLOWED_HOSTS}
        self.requests = 0
        self.openalex_api_key = os.environ.get('OPENALEX_API_KEY', '').strip()
        self.openalex_cache = {}
        self.identity_cache = {}
        self.blocked_until = {h: 0.0 for h in ALLOWED_HOSTS}
        self.ar5iv_cache: dict[str, dict] = {}
        self.fulltext_cache: dict[str, dict] = {}
        self.fulltext_diagnostics: dict[str, list[dict]] = {}
        self.fulltext_denied: set[str] = set()

    async def close(self):
        await self.client.aclose()

    async def get(self, url: str, params: dict | None = None, headers: dict | None = None) -> httpx.Response:
        host = urlparse(url).hostname
        if urlparse(url).scheme != 'https' or host not in ALLOWED_HOSTS:
            raise SourceError('host_not_allowed')
        for attempt in range(3):
            async with self.locks[host]:
                wait = max(self.last[host] + SPACING[host], self.blocked_until[host]) - time.monotonic()
                # Respect upstream cooldown without holding every other source hostage.
                if wait > 12:
                    raise SourceError('rate_limited')
                if wait > 0:
                    await asyncio.sleep(wait)
                self.last[host] = time.monotonic()
                self.requests += 1
            # The lock serializes request starts, not slow downloads. Parallel full
            # texts can progress while retaining each provider's existing spacing.
            r = await self.client.get(url, params=params, headers=headers)
            delay = 4 * (attempt + 1)
            if r.status_code in (429, 503):
                requested = retry_after(r.headers.get('Retry-After'))
                delay = requested if requested is not None else delay
                self.blocked_until[host] = max(self.blocked_until[host], time.monotonic() + delay)
                if delay > 12:
                    raise SourceError('rate_limited')
            if r.status_code in (429, 500, 502, 503, 504) and attempt < 2:
                await asyncio.sleep(delay)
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

    def _fulltext_event(self, key: str, route: str, *, error=None, status='ok'):
        event = {'route': route, 'status': status}
        if error is not None:
            event.update(safe_source_error(error))
            if event.get('httpStatus') in (401, 403):
                self.fulltext_denied.add(key)
        self.fulltext_diagnostics.setdefault(key, []).append(event)

    async def ar5iv(self, arxiv_id: str) -> dict | None:
        key = 'arxiv:' + arxiv_id
        if arxiv_id in self.ar5iv_cache:
            return self.ar5iv_cache[arxiv_id]
        if key in self.fulltext_denied:
            return None
        if not re.fullmatch(r'\d{4}\.\d{4,5}(?:v\d+)?', arxiv_id):
            self._fulltext_event(key, 'ar5iv_html', error=SourceError('invalid_identifier'), status='failed')
            return None
        try:
            r = await self.get(f'https://ar5iv.labs.arxiv.org/html/{arxiv_id}')
            if 'ltx_document' not in r.text:
                raise SourceError('fulltext_markup_missing')
            doc = parse_html(r.text)
            if not doc.get('sections'):
                raise SourceError('fulltext_body_missing')
            doc['_fulltext'] = {'source': 'ar5iv', 'url': f'https://ar5iv.labs.arxiv.org/html/{arxiv_id}'}
            self.ar5iv_cache[arxiv_id] = doc  # Never cache transient failure as None.
            self._fulltext_event(key, 'ar5iv_html')
            return doc
        except (httpx.HTTPError, ValueError, AttributeError) as error:
            self._fulltext_event(key, 'ar5iv_html', error=error, status='failed')
            return None

    async def arxiv_fulltext(self, arxiv_id: str, deadline: float | None = None) -> dict | None:
        """Fixed public repository routes only; never follow redirects or bypass denial."""
        key = 'arxiv:' + arxiv_id
        if arxiv_id in self.fulltext_cache:
            return self.fulltext_cache[arxiv_id]
        if key in self.fulltext_denied:
            return None
        if not re.fullmatch(r'\d{4}\.\d{4,5}(?:v\d+)?', arxiv_id):
            self._fulltext_event(key, 'arxiv', error=SourceError('invalid_identifier'), status='failed')
            return None
        deadline = deadline or time.monotonic() + 24
        for index, route in enumerate(('ar5iv_html', 'arxiv_html', 'arxiv_pdf')):
            if key in self.fulltext_denied or time.monotonic() >= deadline:
                break
            timeout = max(0.001, (deadline - time.monotonic()) / (3 - index))
            try:
                if route == 'ar5iv_html':
                    doc = await asyncio.wait_for(self.ar5iv(arxiv_id), timeout)
                else:
                    url = f"https://arxiv.org/{'html' if route == 'arxiv_html' else 'pdf'}/{arxiv_id}"
                    r = await asyncio.wait_for(self.get(url), timeout)
                    if route == 'arxiv_html':
                        if 'ltx_document' not in r.text:
                            raise SourceError('fulltext_markup_missing')
                        doc = parse_html(r.text)
                    else:
                        if not r.content.startswith(b'%PDF-'):
                            raise SourceError('invalid_pdf')
                        import pymupdf
                        with pymupdf.open(stream=r.content, filetype='pdf') as pdf:
                            if pdf.needs_pass or pdf.page_count > 250:
                                raise SourceError('pdf_unreadable_or_too_large')
                            sections = {f'PDF page {i + 1}': page.get_text(sort=True).strip()
                                        for i, page in enumerate(pdf)}
                        sections = {name: text for name, text in sections.items() if text}
                        doc = {'sections': sections, 'section_refs': {}, 'extractionNote':
                            'PDF text extraction; equations, tables and reading order may be incomplete.'}
                    if not doc or not doc.get('sections'):
                        raise SourceError('fulltext_body_missing')
                    doc['_fulltext'] = {'source': 'arXiv', 'url': url,
                        **({'extractionNote': doc['extractionNote']} if doc.get('extractionNote') else {})}
                    self._fulltext_event(key, route)
                if doc and doc.get('sections'):
                    self.fulltext_cache[arxiv_id] = doc
                    return doc
            except (httpx.HTTPError, ValueError, AttributeError, TimeoutError, RuntimeError) as error:
                self._fulltext_event(key, route, error=error, status='failed')
        return None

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

    async def resolve_biomedical_identity(self, paper: dict) -> dict | None:
        """Resolve the publication's DOI first, never a possibly mixed OpenAlex PMID."""
        identity = publication_identity(paper)
        kind = next((k for k in ('doi', 'pmid', 'pmcid') if identity[k]), None)
        if kind is None:
            return None
        key = (kind, identity[kind])
        if key in self.identity_cache:
            return dict(self.identity_cache[key])
        if kind == 'doi':
            query = 'DOI:"' + identity[kind].replace('"', '') + '"'
        elif kind == 'pmid':
            query = 'EXT_ID:' + identity[kind] + ' AND SRC:MED'
        else:
            query = 'PMCID:' + identity[kind]
        candidates = [p for p in await self.epmc_search(query, 6, boolean=True)
                      if publication_identity(p)[kind] == identity[kind]]
        if not candidates or any(not publication_identity_matches(a, b)
                                 for i, a in enumerate(candidates) for b in candidates[i + 1:]):
            return None
        matched = dict(max(candidates, key=lambda p: sum(bool(p.get(k)) for k in ('doi', 'pmid', 'pmcid'))))
        for candidate in candidates:
            for field in ('doi', 'pmid', 'pmcid'):
                if not matched.get(field) and candidate.get(field):
                    matched[field] = candidate[field]
        self.identity_cache[key] = matched
        return dict(matched)

    async def epmc_fulltext(self, pmcid: str, expected: dict | None = None) -> dict[str, str]:
        """JATS body and appendices, including tables, captions and one math representation."""
        key = 'pmcid:' + str(pmcid)
        if key in self.fulltext_denied:
            return {}
        if not re.fullmatch(r'PMC\d+', pmcid or ''):
            self._fulltext_event(key, 'europepmc_jats', error=SourceError('invalid_identifier'), status='failed')
            return {}
        try:
            if expected and publication_identity(expected)['pmcid'] not in (None, pmcid):
                raise SourceError('publication_identity_mismatch')
            r = await self.get(f'https://www.ebi.ac.uk/europepmc/webservices/rest/{pmcid}/fullTextXML')
            root = xml_root(r.content, 'article')
            # Reference-list identifiers and related-article links do not identify this text.
            identity = {}
            for item in root.findall('front/article-meta/article-id'):
                kind = {'doi': 'doi', 'pmid': 'pmid', 'pmc': 'pmcid', 'pmcid': 'pmcid'}.get(item.get('pub-id-type'))
                if kind:
                    value = plain(''.join(item.itertext()))
                    if kind == 'pmcid' and value.isdigit():
                        value = 'PMC' + value
                    normalized = publication_identity({kind: value})[kind]
                    if normalized:
                        if identity.get(kind) and identity[kind] != normalized:
                            raise SourceError('publication_identity_mismatch')
                        identity[kind] = normalized
            requested = dict(expected or {}, pmcid=pmcid)
            required = ('doi',) if requested.get('doi') else ('pmid',) if requested.get('pmid') else ('pmcid',)
            if not publication_identity_matches(requested, identity, required):
                raise SourceError('publication_identity_mismatch')
        except (httpx.HTTPError, ValueError, ET.ParseError) as error:
            self._fulltext_event(key, 'europepmc_jats', error=error, status='failed')
            return {}
        import bs4
        from pasa.ar5iv import extract_sections, flatten, generate_full_toc

        # Reuse the evidence-preserving renderer after normalizing JATS containers.
        # Parse sanitized XML, not the upstream DTD or external entities.
        soup = bs4.BeautifulSoup(ET.tostring(root, encoding='unicode'), 'xml')
        body = soup.find('body')
        appendices = [app for app in soup.find_all('app') if app.find_parent('app') is None
                      and app.find_parent('body') is None]
        containers = ([body] if body is not None else []) + appendices
        for formula in soup.find_all(['alternatives', 'inline-formula', 'disp-formula']):
            preferred = formula.find('tex-math', recursive=False)
            if preferred is None:
                preferred = formula.find('math', recursive=False)
            if preferred is not None:
                for alternative in formula.find_all(['tex-math', 'math', 'graphic'], recursive=False):
                    if alternative is not preferred:
                        alternative.decompose()
        for sec in soup.find_all(['body', 'sec', 'app']):
            default_title = 'Body' if sec.name == 'body' else 'Appendix' if sec.name == 'app' else 'Section'
            sec.name = 'section'
            heading = sec.find('title', recursive=False)
            if heading is None:
                heading = soup.new_tag('h2')
                heading.string = sec.get('sec-type') or default_title
                sec.insert(0, heading)
            else:
                heading.name = 'h2'
        for tag in soup.find_all(['break', 'list-item', 'boxed-text', 'disp-formula', 'fig', 'table-wrap']):
            tag.name = {'break': 'br', 'list-item': 'li', 'boxed-text': 'div', 'disp-formula': 'div',
                        'fig': 'figure', 'table-wrap': 'div'}[tag.name]
        sections = {}
        for container in containers:
            for name, text in flatten(extract_sections(generate_full_toc(container), soup)).items():
                if container is body:
                    name = name.removeprefix('Body ')
                sections[name] = '\n\n'.join(filter(None, [sections.get(name), text]))
        self._fulltext_event(key, 'europepmc_jats', status='ok' if sections else 'unavailable',
            error=None if sections else SourceError('fulltext_body_missing'))
        return sections


    # ---------- OpenAlex ----------
    @staticmethod
    def _openalex(work: dict) -> dict:
        wid = openalex_id(work.get('id'))
        if not wid or not plain(work.get('display_name') or work.get('title')):
            raise SourceError('invalid_response')
        ids = work.get('ids') or {}
        pmid_match = re.search(r'/(\d+)/?$', str(ids.get('pmid') or ''))
        locations = [work.get('best_oa_location'), work.get('primary_location'), *(work.get('locations') or [])]
        locations = [x for x in locations if isinstance(x, dict)]
        arxiv = None
        for location in locations:
            for url in (location.get('landing_page_url'), location.get('pdf_url')):
                parsed = urlparse(str(url or ''))
                if parsed.hostname in ('arxiv.org', 'www.arxiv.org', 'export.arxiv.org'):
                    match = re.fullmatch(r'/(?:abs|pdf)/(\d{4}\.\d{4,5}|[a-z-]+/\d{7})(?:v\d+)?(?:\.pdf)?', parsed.path)
                    if match:
                        arxiv = match.group(1)
        # Biomedical crosslinks can point to another version. Resolve them by DOI
        # before exposing them as identifiers or using them for full text.
        doi = normalize_doi(work.get('doi') or ids.get('doi'))
        oa = work.get('open_access') or {}
        primary = work.get('primary_location') or {}
        oa_location = work.get('best_oa_location') or {}
        return {'title': plain(work.get('display_name') or work.get('title')),
                'abstract': reconstruct_abstract(work.get('abstract_inverted_index')),
                'authors': [plain((a.get('author') or {}).get('display_name')) for a in work.get('authorships', [])][:19],
                'date': work.get('publication_date') or str(work.get('publication_year') or ''),
                'journal': plain((primary.get('source') or {}).get('display_name')),
                'doi': doi,
                'pmid': pmid_match.group(1) if pmid_match and not doi else None,
                'pmcid': None, 'arxiv': arxiv,
                'openalex': wid, 'url': 'https://openalex.org/' + wid, 'source': 'OpenAlex',
                'sources': ['OpenAlex'], 'citedBy': work.get('cited_by_count'),
                'publicationTypes': ([work['type']] if work.get('type') else []) + (['retracted publication'] if work.get('is_retracted') is True else []),
                'openAccess': bool(oa.get('is_oa')), 'oaUrl': oa.get('oa_url'),
                'pdfUrl': oa_location.get('pdf_url'),
                'referencedWorks': list(dict.fromkeys(i for i in (openalex_id(x) for x in work.get('referenced_works', [])) if i))[:100]}

    async def _openalex_get(self, path: str = '', params: dict | None = None):
        params = dict(params or {})
        key = (path, tuple(sorted(params.items())))
        if key not in self.openalex_cache:
            response = await self.get('https://api.openalex.org/works' + path, params, headers={'Authorization': 'Bearer ' + self.openalex_api_key} if self.openalex_api_key else None)
            data = response.json()
            if not isinstance(data, dict) or data.get('error'):
                raise SourceError('invalid_response')
            self.openalex_cache[key] = data
        return self.openalex_cache[key]

    def _openalex_results(self, data) -> SearchResults:
        if not isinstance(data.get('results'), list) or not isinstance(data.get('meta'), dict):
            raise SourceError('invalid_response')
        total = result_count(data['meta'].get('count'))
        items = data['results']
        if bool(total) != bool(items) or total < len(items):
            raise SourceError('invalid_response')
        return SearchResults([self._openalex(w) for w in items if w.get('type') not in ('dataset', 'paratext', 'erratum', 'peer-review')], total)

    async def openalex_search(self, query: str, n: int, year_from=None, year_to=None, boolean: bool = False) -> list[dict]:
        if not query.strip():
            raise SourceError('invalid_query')
        search_field = 'search.title_and_abstract.exact' if '*' in query or '?' in query else 'search.title_and_abstract'
        params = {search_field: query.strip(), 'per-page': max(1, min(n, 50))}
        if year_from or year_to:
            params['filter'] = f'publication_year:{year_from or 1600}-{year_to or 2100}'
        return self._openalex_results(await self._openalex_get(params=params))

    async def openalex_links(self, paper: dict, n: int) -> list[tuple[dict, str]]:
        # At most one identity lookup plus two bounded requests, never one request per reference.
        if not self.openalex_api_key or n <= 0:
            return []
        wid = openalex_id(paper.get('openalex'))
        references = paper.get('referencedWorks')
        if not wid:
            doi = normalize_doi(paper.get('doi'))
            if not doi:
                return []
            from urllib.parse import quote
            work = await self._openalex_get('/https://doi.org/' + quote(doi, safe=''))
            mapped = self._openalex(work)
            wid, references = mapped['openalex'], mapped['referencedWorks']
        elif references is None:
            work = await self._openalex_get('/' + wid)
            references = self._openalex(work)['referencedWorks']
        out = []
        half = min(n, 50) // 2
        refs = list(dict.fromkeys(i for i in (openalex_id(x) for x in references or []) if i))[:half]
        if refs:
            results = self._openalex_results(await self._openalex_get(params={'filter': 'openalex:' + '|'.join(refs), 'per-page': len(refs)}))
            out.extend((p, 'reference') for p in results)
        count = min(n, 50) - half
        if count:
            results = self._openalex_results(await self._openalex_get(params={'filter': 'cites:' + wid, 'per-page': count, 'sort': 'cited_by_count:desc'}))
            out.extend((p, 'citation') for p in results)
        return out[:n]

    async def exact_lookup(self, kind: str, identifier: str) -> list[dict]:
        """Resolve a user-specified scholarly identifier on fixed scholarly endpoints only."""
        if kind == 'arxiv' and re.fullmatch(r'(?:\d{4}\.\d{4,5}|[a-z-]+/\d{7})', identifier):
            response = await self.get('https://export.arxiv.org/api/query', {'id_list': identifier, 'max_results': 1})
            return [p for p in self._atom(response.text) if p.get('arxiv') == identifier]
        if kind == 'pmid' and identifier.isdigit():
            return [p for p in await self.pubmed_fetch([identifier]) if p.get('pmid') == identifier]
        if kind == 'pmcid' and re.fullmatch(r'PMC\d+', identifier):
            return [p for p in await self.epmc_search('PMCID:' + identifier, 3, boolean=True) if p.get('pmcid') == identifier]
        if kind == 'doi' and normalize_doi(identifier):
            from urllib.parse import quote
            identifier = normalize_doi(identifier)
            try:
                matched = await self.resolve_biomedical_identity({'doi': identifier})
                if matched:
                    return [matched]
            except (httpx.HTTPError, ValueError):
                pass
            work = self._openalex(await self._openalex_get('/https://doi.org/' + quote(identifier, safe='')))
            return [work] if work.get('doi') == identifier else []
        return []

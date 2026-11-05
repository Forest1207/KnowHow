"""PaSa-style literature search agent (He et al., ACL 2025; github.com/bytedance/pasa).

PaSa loop: crawler generates queries -> search -> selector judges every paper -> crawler picks
sections of promising papers -> cited papers are resolved and judged -> repeat for N layers.
Changes here: any OpenAI-compatible model plays both roles; search runs on arXiv, PubMed and
Europe PMC instead of Google; biomedical papers expand through Europe PMC references/citations.
"""
import asyncio
import json
import re
import time

from pasa.prompts import GENERATE_QUERY, SELECT_SECTION, GET_SELECTED
from .llm import ChatModel, json_object, LLMError
from .sources import Sources, title_key, safe_source_error, normalize_doi, openalex_id

FIELD_NAMES = {'biomedicine': 'biomedicine', 'computer_science': 'computer science', 'interdisciplinary': 'science'}
FIELD_SOURCES = {'biomedicine': ['pubmed', 'europepmc', 'openalex'], 'computer_science': ['arxiv', 'openalex'], 'interdisciplinary': ['pubmed', 'europepmc', 'arxiv', 'openalex']}


def key_of(p: dict) -> str:
    return 'doi:' + p['doi'] if p.get('doi') else 'pmid:' + p['pmid'] if p.get('pmid') else 'pmcid:' + p['pmcid'] if p.get('pmcid') else 'arxiv:' + p['arxiv'] if p.get('arxiv') else 't:' + title_key(p['title'])


def year_of(p: dict) -> int | None:
    m = re.search(r'(1[6-9]\d{2}|20\d{2})', str(p.get('date') or ''))
    return int(m.group(1)) if m else None


def explicit_identifiers(question: str) -> list[tuple[str, str]]:
    matches = []
    patterns = {
        'doi': r'(?i)(?:https?://(?:dx\.)?doi\.org/|doi\s*:\s*)?(10\.\d{4,9}/[^\s<>"，。；、]+)',
        'arxiv': r'(?i)(?<![\w.])(?:arxiv\s*:\s*|arxiv\.org/(?:abs|pdf)/)?(\d{2}(?:0[1-9]|1[0-2])\.\d{4,5})(?:v\d+)?\b',
        'pmcid': r'(?i)\b(PMC\d+)\b',
        'pmid': r'(?i)(?:PMID\s*:?\s*|pubmed\.ncbi\.nlm\.nih\.gov/)(\d{1,12})\b',
    }
    for kind, pattern in patterns.items():
        for match in re.finditer(pattern, question):
            identifier = match.group(1).rstrip('.,;:')
            if kind == 'doi':
                # A closing prose parenthesis is not part of an otherwise unparenthesized DOI.
                while identifier.endswith(')') and identifier.count(')') > identifier.count('('):
                    identifier = identifier[:-1]
                identifier = normalize_doi(identifier)
            elif kind == 'pmcid':
                identifier = identifier.upper()
            if identifier:
                matches.append((match.start(), kind, identifier))
    for match in re.finditer(r'(?i)(?:arxiv\s*:\s*|arxiv\.org/(?:abs|pdf)/)([a-z-]+/\d{7})(?:v\d+)?\b', question):
        matches.append((match.start(), 'arxiv', match.group(1).lower()))
    return list(dict.fromkeys((kind, identifier) for _, kind, identifier in sorted(matches)))[:3]


class LiteratureAgent:
    def __init__(self, llm: ChatModel, sources: Sources, question: str, field: str = 'interdisciplinary', queries: dict | None = None,
                 seeds: list | None = None, year_from=None, year_to=None, search_queries: int = 5, search_papers: int = 10,
                 expand_layers: int = 2, expand_papers: int = 6, refs_per_paper: int = 30, max_judgements: int = 260, deadline: float = 150):
        self.llm, self.sources, self.question = llm, sources, question
        self.field = field if field in FIELD_SOURCES else 'interdisciplinary'
        self.plan_queries = {k: v for k, v in (queries or {}).items() if k in ('pubmed', 'europepmc', 'arxiv', 'openalex') and isinstance(v, str) and v.strip()}
        self.seeds = seeds or []
        self.exact_identifiers = explicit_identifiers(question)
        self.year_from, self.year_to = year_from, year_to
        self.search_queries, self.search_papers = search_queries, search_papers
        self.expand_layers, self.expand_papers, self.refs_per_paper = expand_layers, expand_papers, refs_per_paper
        self.max_judgements = max_judgements
        self.started, self.deadline = time.monotonic(), deadline
        self.papers: dict[str, dict] = {}
        self.order: list[str] = []
        self.log: list[dict] = []

    def elapsed(self) -> float:
        return time.monotonic() - self.started

    def in_range(self, p: dict) -> bool:
        y = year_of(p)
        return y is None or ((not self.year_from or y >= self.year_from) and (not self.year_to or y <= self.year_to))

    def add(self, paper: dict, via: dict) -> str | None:
        """Merge a paper into the pool; returns its key when it is new."""
        if not paper.get('title') or (not self.in_range(paper) and not any(paper.get(kind) == identifier for kind, identifier in self.exact_identifiers)):
            return None
        paper = dict(paper, doi=normalize_doi(paper.get('doi')))
        if paper.get('openalex'):
            paper['openalex'] = openalex_id(paper['openalex'])
        if paper.get('pmcid'):
            paper['pmcid'] = str(paper['pmcid']).upper()
        if paper.get('arxiv'):
            paper['arxiv'] = re.sub(r'v\d+$', '', str(paper['arxiv']), flags=re.I).lower()
        if paper.get('source') == 'OpenAlex' and paper.get('doi'):
            # Old saved seeds may still carry OpenAlex's preprint PMID/PMCID.
            verified = [r for r in paper.get('sourceRecords', [])
                        if r.get('source') in ('PubMed', 'EuropePMC') and r.get('status') == 'matched'
                        and normalize_doi(r.get('doi')) == paper['doi']]
            coherent = all(len({r[field] for r in verified if r.get(field)}) <= 1 for field in ('pmid', 'pmcid'))
            for field in ('pmid', 'pmcid'):
                values = {r[field] for r in verified if r.get(field)}
                paper[field] = next(iter(values)) if coherent and len(values) == 1 else None
        def aliases(p):
            return [f'{name}:{p[name]}' for name in ('doi', 'pmid', 'pmcid', 'arxiv', 'openalex') if p.get(name)] + ['t:' + title_key(p['title'])]
        keys = aliases(paper)
        identifiers = ('doi', 'pmid', 'pmcid', 'arxiv', 'openalex')
        def compatible(a, b):
            return not any(a.get(f) and b.get(f) and a[f] != b[f] for f in identifiers if f != 'openalex')
        def shares_identity(a, b):
            return any(a.get(f) and a[f] == b.get(f) for f in identifiers)
        candidates = [self.papers[k] for k in self.order if compatible(paper, self.papers[k])]
        matches = [p for p in candidates if shares_identity(paper, p)]
        if not matches:
            matches = [p for p in candidates if title_key(p['title']) and title_key(p['title']) == title_key(paper['title'])
                       and year_of(p) == year_of(paper)
                       and not (any(p.get(f) for f in identifiers[:-1]) and any(paper.get(f) for f in identifiers[:-1]))
                       and not (p.get('_dedupAmbiguous') or paper.get('_dedupAmbiguous'))]
        if any(not compatible(a, b) or (not shares_identity(a, b)
               and any(a.get(f) for f in identifiers[:-1]) and any(b.get(f) for f in identifiers[:-1]))
               for i, a in enumerate(matches) for b in matches[i + 1:]):
            matches = []
            paper['_dedupAmbiguous'] = True
        def merge(existing, incoming):
            for field in ('doi', 'pmid', 'pmcid', 'arxiv', 'openalex', 'abstract', 'journal', 'date', 'url', 'oaUrl', 'pdfUrl', 'referencedWorks'):
                if not existing.get(field) and incoming.get(field):
                    existing[field] = incoming[field]
            for source_record in incoming.get('sourceRecords') or []:
                if source_record not in existing.setdefault('sourceRecords', []):
                    existing['sourceRecords'].append(source_record)
            for field in ('sources', 'publicationTypes'):
                existing[field] = list(dict.fromkeys((existing.get(field) or []) + (incoming.get(field) or [])))
            existing['openAccess'] = bool(existing.get('openAccess') or incoming.get('openAccess'))
            counts = [v for v in (existing.get('citedBy'), incoming.get('citedBy')) if isinstance(v, int) and v >= 0]
            existing['citedBy'] = max(counts) if counts else None
            for found in incoming.get('foundBy', []):
                if found not in existing['foundBy']:
                    existing['foundBy'].append(found)
        if not paper.get('sourceRecords') and paper.get('source'):
            paper['sourceRecords'] = [{'source': paper['source'], 'id': paper.get('openalex') or paper.get('pmid') or paper.get('arxiv') or paper.get('doi'),
                                       'doi': paper.get('doi'), 'pmid': paper.get('pmid'), 'pmcid': paper.get('pmcid'), 'openalex': paper.get('openalex'),
                                       'abstract': paper.get('abstract') or None, 'status': 'matched',
                                       'abstractStatus': 'available' if paper.get('abstract') else 'missing',
                                       'evidenceFamily': 'PubMed' if paper['source'] == 'EuropePMC' and paper.get('pmid') else paper['source'],
                                       'publicationTypes': paper.get('publicationTypes') or []}]
        paper['sources'] = list(dict.fromkeys((paper.get('sources') or []) + ([paper['source']] if paper.get('source') else [])))
        if matches:
            existing = matches[0]
            for duplicate in matches[1:]:
                merge(existing, duplicate)
                self.order = [k for k in self.order if self.papers[k] is not duplicate]
                for alias, record in list(self.papers.items()):
                    if record is duplicate:
                        self.papers[alias] = existing
            merge(existing, {**paper, 'foundBy': [via]})
            for k in keys + aliases(existing):
                if k not in self.papers or self.papers[k] is existing:
                    self.papers[k] = existing
            self.mark_exact(existing)
            return None
        record = {**paper, 'foundBy': [via], 'score': None, 'reason': '', 'depth': via.get('depth', 0), 'expanded': False}
        self.mark_exact(record)
        primary_key = keys[0]
        if primary_key in self.papers:
            primary_key += ':' + str(len(self.order))
        self.papers[primary_key] = record
        for k in keys:
            self.papers.setdefault(k, record)
        self.order.append(primary_key)
        return primary_key

    def mark_exact(self, paper: dict):
        if any(paper.get(kind) == identifier for kind, identifier in self.exact_identifiers):
            paper['score'] = 1.0
            paper['reason'] = 'Exact match to the user-specified paper identifier; selected for full-text inspection.'
            paper['exactMatch'] = True

    async def resolve_exact(self) -> bool:
        source_names = {'arXiv': 'arxiv', 'OpenAlex': 'openalex', 'EuropePMC': 'europepmc', 'PubMed': 'pubmed', 'Crossref': 'crossref'}
        default_source = {'arxiv': 'arxiv', 'doi': 'openalex', 'pmid': 'pubmed', 'pmcid': 'europepmc'}
        missing = []
        for kind, identifier in self.exact_identifiers:
            existing = next((self.papers[k] for k in self.order if self.papers[k].get(kind) == identifier), None)
            if existing:
                self.log.append({'step': 'search', 'method': 'exact_identifier', 'source': source_names.get(existing.get('source'), default_source[kind]),
                                 'query': identifier, 'status': 'ok', 'found': 1, 'total': 1})
            else:
                missing.append((kind, identifier))
        async def one(kind, identifier):
            try:
                papers = await self.sources.exact_lookup(kind, identifier)
                for paper in papers:
                    self.add(paper, {'kind': 'exact_match', 'source': paper.get('source'), 'query': identifier, 'depth': 0})
                source = source_names.get(papers[0].get('source'), default_source[kind]) if papers else default_source[kind]
                self.log.append({'step': 'search', 'method': 'exact_identifier', 'source': source, 'query': identifier,
                                 'status': 'ok', 'found': len(papers), 'total': len(papers)})
            except Exception as error:
                self.log.append({'step': 'search', 'method': 'exact_identifier', 'source': default_source[kind], 'query': identifier,
                                 'status': 'failed', 'found': 0, **safe_source_error(error)})
        if missing:
            try:
                await asyncio.wait_for(asyncio.gather(*(one(kind, identifier) for kind, identifier in missing)), timeout=max(0.1, min(25, self.deadline * 0.25)))
            except TimeoutError:
                pass
        return bool(self.exact_identifiers) and all(any(self.papers[k].get(kind) == identifier for k in self.order)
                                                   for kind, identifier in self.exact_identifiers)

    async def judge(self, keys: list[str]):
        todo = list({id(self.papers[k]): self.papers[k] for k in keys if self.papers[k]['score'] is None}.values())
        budget = max(0, self.max_judgements - sum(1 for k in self.order if self.papers[k]['score'] is not None))
        async def one(p):
            prompt = GET_SELECTED.format(field=FIELD_NAMES[self.field], user_query=self.question, title=p['title'], abstract=p.get('abstract') or '(no abstract available)')
            try:
                p['score'], p['reason'] = await self.llm.decide(prompt)
            except LLMError:
                p['score'], p['reason'] = None, ''
        await asyncio.gather(*(one(p) for p in todo[:budget]))

    async def search(self):
        # Built-in candidates (including Crossref) remain usable when query generation or sources fail.
        new = []
        for seed in self.seeds:
            k = self.add(seed, {'kind': 'seed', 'depth': 0})
            if k:
                new.append(k)
        if await self.resolve_exact():
            # Explicit papers are the retrieval target; spend the remaining budget on their full text.
            self.log.append({'step': 'select', 'layer': 0, 'selected': sum(bool(self.papers[k].get('exactMatch')) for k in self.order), 'method': 'exact_identifier'})
            return
        query_error = None
        try:
            out = await asyncio.wait_for(self.llm.chat(GENERATE_QUERY.format(user_query=self.question, n=self.search_queries), max_tokens=400),
                                         timeout=max(0.1, min(30, self.deadline * 0.2)))
            generated = json_object(out['text']).get('queries', [])
            queries = [q.strip() for q in generated if isinstance(q, str) and q.strip()][:self.search_queries] if isinstance(generated, list) else []
            if not queries:
                queries = re.findall(r'Search\](.*?)\[', out['text'], flags=re.S)[:self.search_queries] or [self.question]
        except (LLMError, TimeoutError):
            queries = [] if self.plan_queries else [self.question]
            query_error = 'query_generation_failed'
        jobs = []
        for source in FIELD_SOURCES[self.field]:
            fn = {'pubmed': self.sources.pubmed_search, 'europepmc': self.sources.epmc_search, 'arxiv': self.sources.arxiv_search, 'openalex': self.sources.openalex_search}[source]
            seen_queries = set()
            source_queries = queries or ([self.question] if source == 'openalex' and source not in self.plan_queries else [])
            if source == 'openalex' and not self.sources.openalex_api_key:
                source_queries = source_queries[:1]
            for q in source_queries:
                if q.strip().casefold() in seen_queries:
                    continue
                seen_queries.add(q.strip().casefold())
                jobs.append((source, q, fn(q, self.search_papers, self.year_from, self.year_to)))
            if source in self.plan_queries and self.plan_queries[source].strip().casefold() not in seen_queries and (source != 'openalex' or self.sources.openalex_api_key or not seen_queries):  # Boolean strategy from the dialogue model
                jobs.append((source, self.plan_queries[source], fn(self.plan_queries[source], self.search_papers, self.year_from, self.year_to, boolean=True)))
        tasks = [asyncio.create_task(j[2]) for j in jobs]
        try:
            if tasks:
                # Reserve the remaining budget for judging seeds and completed search results.
                await asyncio.wait(tasks, timeout=max(0, self.deadline * 0.6 - self.elapsed()))
        finally:
            for task in tasks:
                if not task.done():
                    task.cancel()
            results = await asyncio.gather(*tasks, return_exceptions=True)
        for (source, q, _), result in zip(jobs, results):
            if isinstance(result, asyncio.CancelledError):
                result = TimeoutError()
            ok = not isinstance(result, BaseException)
            self.log.append({'step': 'search', 'source': source, 'query': q, 'status': 'ok' if ok else 'failed',
                             'found': len(result) if ok else 0, 'total': getattr(result, 'total', None) if ok else None,
                             **({} if ok else safe_source_error(result))})
            for rank, paper in enumerate(result if ok else []):
                k = self.add(paper, {'kind': 'search', 'source': source, 'query': q, 'rank': rank + 1, 'depth': 0})
                if k:
                    new.append(k)
        self.log.append({'step': 'queries', 'queries': queries, **({'status': 'fallback', 'error': query_error} if query_error else {})})
        try:
            await asyncio.wait_for(self.judge(new), timeout=max(0.1, self.deadline - self.elapsed()))
        except TimeoutError:
            pass  # Keep any completed judgements instead of discarding the seed pool.
        self.log.append({'step': 'select', 'layer': 0, 'judged': len(new), 'selected': sum(1 for k in new if (self.papers[k]['score'] or 0) > 0.5)})

    async def expand_one(self, p: dict, depth: int) -> list[str]:
        new = []
        if p.get('openalex') or (p.get('doi') and not (p.get('arxiv') or p.get('pmid'))):
            try:
                linked = await self.sources.openalex_links(p, self.refs_per_paper)
                for paper, kind in linked:
                    k = self.add(paper, {'kind': kind, 'source': 'openalex', 'seed': p['title'][:300], 'depth': depth + 1})
                    if k:
                        new.append(k)
                if linked or not (p.get('arxiv') or p.get('pmid')):
                    p['expanded'] = True
                    return new
            except Exception as error:
                self.log.append({'step': 'expand', 'source': 'openalex', 'status': 'failed', **safe_source_error(error)})
        if p.get('arxiv'):
            doc = await self.sources.ar5iv(p['arxiv'])
            if not doc or not doc['section_refs']:
                return new
            names = list(doc['section_refs'])
            try:
                out = await self.llm.chat(SELECT_SECTION.format(user_query=self.question, title=p['title'], abstract=p.get('abstract', ''), sections=json.dumps(names, ensure_ascii=False), n=4), max_tokens=300)
                picked = [s for s in json_object(out['text']).get('sections', []) if s in doc['section_refs']]
            except LLMError:
                picked = []
            picked = picked or names[:2]
            titles = list(dict.fromkeys(t for s in picked for t in doc['section_refs'][s]))[:self.refs_per_paper]
            found = await self.sources.arxiv_by_titles(titles)
            for t, paper in found.items():
                section = next(s for s in picked if t in doc['section_refs'][s])
                k = self.add(paper, {'kind': 'reference', 'seed': p['title'][:300], 'section': section, 'depth': depth + 1})
                if k:
                    new.append(k)
        elif p.get('pmid'):
            ids = []
            for kind in ('references', 'citations'):
                try:
                    ids += [(i, kind) for i in await self.sources.epmc_links(p['pmid'], kind, self.refs_per_paper // 2)]
                except Exception:
                    pass
            fetched = {x['pmid']: x for x in await self.sources.epmc_by_pmids([i for i, _ in ids]) if x.get('pmid')} if ids else {}
            for i, kind in ids:
                if i in fetched:
                    k = self.add(fetched[i], {'kind': 'reference' if kind == 'references' else 'citation', 'seed': p['title'][:300], 'depth': depth + 1})
                    if k:
                        new.append(k)
        p['expanded'] = True
        return new

    async def expand(self, depth: int):
        pool = sorted((self.papers[k] for k in self.order if not self.papers[k]['expanded'] and not self.papers[k].get('exactMatch') and (self.papers[k]['score'] or 0) > 0.5),
                      key=lambda p: (-(p['score'] or 0), p['depth']))[:self.expand_papers]
        if not pool:
            self.log.append({'step': 'expand', 'layer': depth + 1, 'status': 'skipped', 'reason': 'no_selected_paper'})
            return
        results = await asyncio.gather(*(self.expand_one(p, depth) for p in pool), return_exceptions=True)
        new = [k for r in results if not isinstance(r, BaseException) for k in r]
        await self.judge(new)
        self.log.append({'step': 'expand', 'layer': depth + 1, 'seeds': len(pool), 'found': len(new), 'selected': sum(1 for k in new if (self.papers[k]['score'] or 0) > 0.5)})

    async def run(self) -> list[dict]:
        await self.search()
        for depth in range(self.expand_layers):
            if self.elapsed() > self.deadline * 0.6:
                self.log.append({'step': 'expand', 'layer': depth + 1, 'status': 'skipped', 'reason': 'time_budget'})
                break
            try:
                await asyncio.wait_for(self.expand(depth), timeout=max(0.1, self.deadline - self.elapsed()))
            except TimeoutError:
                break
        papers = [self.papers[k] for k in self.order]
        return sorted(papers, key=lambda p: (not p.get('exactMatch', False), -(p['score'] if p['score'] is not None else -1), p['depth'], min((v.get('rank', 99) for v in p['foundBy']), default=99)))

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
from .sources import Sources, title_key, safe_source_error

FIELD_NAMES = {'biomedicine': 'biomedicine', 'computer_science': 'computer science', 'interdisciplinary': 'science'}
FIELD_SOURCES = {'biomedicine': ['pubmed', 'europepmc'], 'computer_science': ['arxiv'], 'interdisciplinary': ['pubmed', 'europepmc', 'arxiv']}


def key_of(p: dict) -> str:
    return 'doi:' + p['doi'] if p.get('doi') else 'pmid:' + p['pmid'] if p.get('pmid') else 'arxiv:' + p['arxiv'] if p.get('arxiv') else 't:' + title_key(p['title'])


def year_of(p: dict) -> int | None:
    m = re.search(r'(1[6-9]\d{2}|20\d{2})', str(p.get('date') or ''))
    return int(m.group(1)) if m else None


class LiteratureAgent:
    def __init__(self, llm: ChatModel, sources: Sources, question: str, field: str = 'interdisciplinary', queries: dict | None = None,
                 seeds: list | None = None, year_from=None, year_to=None, search_queries: int = 5, search_papers: int = 10,
                 expand_layers: int = 2, expand_papers: int = 6, refs_per_paper: int = 30, max_judgements: int = 260, deadline: float = 150):
        self.llm, self.sources, self.question = llm, sources, question
        self.field = field if field in FIELD_SOURCES else 'interdisciplinary'
        self.plan_queries = {k: v for k, v in (queries or {}).items() if k in ('pubmed', 'europepmc', 'arxiv') and isinstance(v, str) and v.strip()}
        self.seeds = seeds or []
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
        if not paper.get('title') or not self.in_range(paper):
            return None
        keys = [key_of(paper), 't:' + title_key(paper['title'])]
        existing = next((self.papers[k] for k in keys if k in self.papers), None)
        if existing:
            for field in ('doi', 'pmid', 'pmcid', 'arxiv', 'abstract', 'journal', 'date', 'citedBy'):
                existing[field] = existing.get(field) or paper.get(field)
            existing['foundBy'] = existing['foundBy'] + [via] if via not in existing['foundBy'] else existing['foundBy']
            return None
        record = {**paper, 'foundBy': [via], 'score': None, 'reason': '', 'depth': via.get('depth', 0), 'expanded': False}
        for k in keys:
            self.papers[k] = record
        self.order.append(keys[0])
        return keys[0]

    async def judge(self, keys: list[str]):
        todo = [self.papers[k] for k in keys if self.papers[k]['score'] is None]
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
            fn = {'pubmed': self.sources.pubmed_search, 'europepmc': self.sources.epmc_search, 'arxiv': self.sources.arxiv_search}[source]
            for q in queries:
                jobs.append((source, q, fn(q, self.search_papers, self.year_from, self.year_to)))
            if source in self.plan_queries:  # Boolean strategy from the dialogue model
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
        pool = sorted((self.papers[k] for k in self.order if not self.papers[k]['expanded'] and (self.papers[k]['score'] or 0) > 0.5),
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
            await self.expand(depth)
        papers = [self.papers[k] for k in self.order]
        return sorted(papers, key=lambda p: (-(p['score'] if p['score'] is not None else -1), p['depth'], min((v.get('rank', 99) for v in p['foundBy']), default=99)))

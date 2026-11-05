"""HTTP API for the KnowHow Worker: POST /v1/search runs the PaSa-style agent and PaperQA2 evidence."""
import hmac
import logging
import os
import time
from importlib.metadata import version
from typing import Literal

from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

from .agent import LiteratureAgent
from .evidence import gather_evidence
from .llm import ChatModel, LLMError
from .sources import Sources
from .paperqa_agent import run_paperqa

TOKEN = os.environ.get('LITAGENT_TOKEN', '')
log = logging.getLogger('literature-agent')
app = FastAPI(title='KnowHow literature agent', docs_url=None, redoc_url=None, openapi_url=None)


def authorized(authorization: str = Header(default='')):
    if len(TOKEN) < 32 or not hmac.compare_digest(authorization.encode(), ('Bearer ' + TOKEN).encode()):
        raise HTTPException(401, 'unauthorized')


class Seed(BaseModel):
    title: str = Field(max_length=1000)
    abstract: str | None = Field(default=None, max_length=20000)
    authors: list[str] = Field(default=[], max_length=100)
    date: str | None = Field(default=None, max_length=40)
    journal: str | None = Field(default=None, max_length=1000)
    doi: str | None = Field(default=None, max_length=500)
    pmid: str | None = Field(default=None, max_length=20)
    arxiv: str | None = Field(default=None, max_length=40)
    source: str | None = Field(default=None, max_length=40)
    citedBy: int | None = None
    pmcid: str | None = Field(default=None, max_length=30)
    openalex: str | None = Field(default=None, max_length=80)
    sources: list[str] = Field(default=[], max_length=10)
    sourceRecords: list[dict] = Field(default=[], max_length=10)
    referencedWorks: list[str] | None = Field(default=None, max_length=100)
    publicationTypes: list[str] = Field(default=[], max_length=30)
    openAccess: bool = False
    oaUrl: str | None = Field(default=None, max_length=2000)
    pdfUrl: str | None = Field(default=None, max_length=2000)
    url: str | None = Field(default=None, max_length=2000)


class LLMConfig(BaseModel):
    base_url: str = Field(max_length=500)
    model: str = Field(max_length=200)
    api_key: str = Field(max_length=2000, repr=False)


class SearchRequest(BaseModel):
    engine: Literal['paperqa2', 'pasa'] = 'paperqa2'
    question: str = Field(min_length=1, max_length=2000)
    field: Literal['biomedicine', 'computer_science', 'interdisciplinary'] = 'interdisciplinary'
    queries: dict[str, str] = {}
    seeds: list[Seed] = Field(default=[], max_length=60)
    yearFrom: int | None = Field(default=None, ge=1600, le=2100)
    yearTo: int | None = Field(default=None, ge=1600, le=2100)
    llm: LLMConfig
    expandLayers: int = Field(default=2, ge=0, le=3)
    evidence: bool = True
    evidencePapers: int = Field(default=8, ge=0, le=12)
    budgetSeconds: int = Field(default=150, ge=30, le=280)


@app.get('/healthz')
def health():
    return {'ok': True, 'engine': 'paperqa2_agent', 'paperqaVersion': version('paper-qa'),
            'tools': ['paper_search', 'read_papers', 'citation_search', 'gather_evidence', 'gen_answer', 'reset', 'complete']}


def public_paper(p: dict, i: int) -> dict:
    via = next((v for v in p['foundBy'] if v['kind'] in ('reference', 'citation')), None) if p['depth'] else None
    return {'id': f'p{i}', 'title': p['title'], 'abstract': p.get('abstract') or None, 'authors': p.get('authors') or [], 'date': p.get('date') or None,
            'journal': p.get('journal') or None, 'doi': p.get('doi'), 'pmid': p.get('pmid'), 'pmcid': p.get('pmcid'), 'arxiv': p.get('arxiv'),
            'source': p.get('source'), 'sourceRecords': p.get('sourceRecords') or [], 'sources': p.get('sources') or [], 'openalex': p.get('openalex'),
            'url': p.get('url'), 'openAccess': p.get('openAccess', False), 'oaUrl': p.get('oaUrl'), 'pdfUrl': p.get('pdfUrl'), 'citedBy': p.get('citedBy'), 'publicationTypes': p.get('publicationTypes') or [],
            'relevance': {'score': p['score'], 'reason': p['reason'], 'judged': p['score'] is not None, 'method': 'exact_match' if p.get('exactMatch') else 'selector'},
            'foundBy': [{k: v for k, v in f.items() if k in ('kind', 'source', 'query', 'rank', 'seed', 'section')} for f in p['foundBy']][:6],
            'depth': p['depth'], **({'via': {'kind': via['kind'], 'seedTitle': via.get('seed', ''), 'section': via.get('section')}} if via else {})}


@app.post('/v1/search', dependencies=[Depends(authorized)])
async def search(req: SearchRequest):
    started = time.monotonic()
    try:
        llm = ChatModel(req.llm.base_url, req.llm.model, req.llm.api_key, concurrency=int(os.environ.get('LITAGENT_LLM_CONCURRENCY', '8')))
    except LLMError as e:
        raise HTTPException(400, str(e))
    sources = Sources()
    try:
        if req.engine == 'paperqa2':
            return await run_paperqa(req, sources, llm, started, public_paper)
        agent = LiteratureAgent(llm, sources, req.question, req.field, req.queries, [s.model_dump() for s in req.seeds], req.yearFrom, req.yearTo,
                                expand_layers=req.expandLayers, deadline=req.budgetSeconds * (0.65 if req.evidence and req.evidencePapers else 1))
        ranked = await agent.run()
        papers = [public_paper(p, i + 1) for i, p in enumerate(ranked)]
        steps = agent.log
        selected = [dict(r, id=p['id']) for r, p in zip(ranked, papers) if (r['score'] or 0) > 0.5]
        evidence = {}
        if req.evidence and selected and req.evidencePapers and time.monotonic() - started < req.budgetSeconds:
            try:
                evidence, ev_log = await gather_evidence(sources, req.question, selected, llm.base_url, req.llm.model, req.llm.api_key,
                    max_papers=req.evidencePapers, deadline=started + req.budgetSeconds, query_model=llm)
                steps += ev_log
            except Exception as error:  # never echo provider errors, which may include request details
                code = 'storage_permission_denied' if isinstance(error, PermissionError) else 'evidence_failed'
                log.warning('evidence failed: %s', code)
                steps.append({'step': 'evidence', 'status': 'failed', 'error': code})
        elif req.evidence:
            steps.append({'step': 'evidence', 'status': 'skipped', 'reason': 'no_selected_paper' if not selected else 'time_budget'})
        for p in papers:
            if p['id'] in evidence:
                p['passages'] = evidence[p['id']][:12]
        return {'papers': papers, 'steps': steps, 'stats': {'seconds': round(time.monotonic() - started, 1), 'modelCalls': llm.calls, 'sourceRequests': sources.requests,
                'judged': sum(1 for p in papers if p['relevance']['judged']), 'selected': len(selected)}, 'method': 'pasa_agent+paperqa2_evidence'}
    except LLMError as e:
        raise HTTPException(502, str(e))
    finally:
        await llm.close()
        await sources.close()

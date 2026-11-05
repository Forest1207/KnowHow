"""Full-text evidence with PaperQA2 (Skarlinski et al. 2024; github.com/Future-House/paper-qa).

Open-access full text (Europe PMC JATS, arXiv via ar5iv) is split by section and added to a
PaperQA2 ``Docs`` collection; ``aget_evidence`` retrieves chunks, has the model write a
question-specific summary with a 0-10 relevance score (PaperQA2's RCS step), and keeps the best.
"""
import os
import re

from paperqa import Docs, Settings
from paperqa.types import Doc, Text

from .sources import Sources

CHUNK = 3000
OVERLAP = 200


def chunks(name: str, text: str):
    if len(text) <= CHUNK:
        yield name, text
        return
    start, part = 0, 1
    while start < len(text):
        yield f'{name} (part {part})', text[start:start + CHUNK]
        start += CHUNK - OVERLAP
        part += 1


def settings_for(base_url: str, model: str, api_key: str, evidence_k: int) -> Settings:
    config = {'name': model, 'model_list': [{'model_name': model, 'litellm_params': {'model': 'openai/' + model, 'api_base': base_url, 'api_key': api_key, 'temperature': 0}}]}
    return Settings(llm=model, llm_config=config, summary_llm=model, summary_llm_config=config, temperature=0,
                    embedding=os.environ.get('LITAGENT_EMBEDDING', 'sparse'),
                    answer={'evidence_k': evidence_k, 'evidence_summary_length': 'about 80 words', 'answer_max_sources': evidence_k, 'max_concurrent_requests': 6},
                    parsing={'use_doc_details': False, 'defer_embedding': False})


async def full_text(sources: Sources, paper: dict) -> dict[str, str]:
    if paper.get('pmcid'):
        sections = await sources.epmc_fulltext(paper['pmcid'])
        if sections:
            return sections
    if paper.get('arxiv'):
        doc = await sources.ar5iv(paper['arxiv'])
        if doc and doc['sections']:
            return doc['sections']
    return {}


async def gather_evidence(sources: Sources, question: str, papers: list[dict], base_url: str, model: str, api_key: str,
                          max_papers: int = 8, evidence_k: int = 12) -> tuple[dict[str, list[dict]], list[dict]]:
    """Returns ({paper id: [passages]}, log)."""
    settings = settings_for(base_url, model, api_key, evidence_k)
    docs, names, log = Docs(), {}, []
    for paper in papers[:max_papers]:
        sections = await full_text(sources, paper)
        if not sections:
            log.append({'step': 'fulltext', 'paper': paper['id'], 'status': 'unavailable'})
            continue
        docname = re.sub(r'\W+', '', (paper.get('authors') or ['Paper'])[0].split(' ')[-1]) + str(len(names) + 1)
        doc = Doc(docname=docname, citation=f"{paper['title']} ({paper.get('date', '')[:4]})", dockey=paper['id'])
        texts = [Text(text=part, name=f'{docname} {name}', doc=doc) for section, body in sections.items() for name, part in chunks(section, body)]
        await docs.aadd_texts(texts, doc, settings=settings)
        names[docname] = paper['id']
        log.append({'step': 'fulltext', 'paper': paper['id'], 'status': 'ok', 'sections': len(sections), 'chunks': len(texts)})
    if not names:
        return {}, log
    session = await docs.aget_evidence(question, settings=settings)
    passages: dict[str, list[dict]] = {}
    for c in sorted(session.contexts, key=lambda c: -c.score):
        if c.score <= 0:
            continue
        docname = c.text.name.split(' ', 1)[0]
        pid = names.get(docname)
        if pid:
            passages.setdefault(pid, []).append({'section': c.text.name.split(' ', 1)[1] if ' ' in c.text.name else '', 'summary': c.context.strip(),
                                                 'excerpt': c.text.text.strip(), 'score': c.score})
    log.append({'step': 'evidence', 'status': 'ok', 'documents': len(names), 'contexts': sum(len(v) for v in passages.values())})
    return passages, log

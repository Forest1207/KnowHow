"""Exercise the real PaperQA environment and citation serializer offline."""
import asyncio
import os
from pathlib import Path
import sys
import time
import unittest
from types import SimpleNamespace
from unittest.mock import patch

import httpx

os.environ.setdefault('LITELLM_LOCAL_MODEL_COST_MAP', 'True')
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from paperqa.types import Context
from app.main import SearchRequest, public_paper
from app.paperqa_agent import run_paperqa


class NativeContinuityTests(unittest.IsolatedAsyncioTestCase):
    async def exercise(self, second_failure=False):
        req = SearchRequest(question='What dose and duration did PMID:456 report?', seeds=[{
            'title': 'Exact target', 'pmid': '456', 'pmcid': 'PMC456', 'source': 'EuropePMC',
            'date': '2025', 'abstract': 'Study abstract.'}],
            llm={'base_url': 'https://example.test/v1', 'model': 'dummy', 'api_key': 'not-a-real-key'})
        class Sources:
            requests = 0
            reads = 0
            async def resolve_exact(self, kind, identifier):
                return []
            async def epmc_fulltext(self, pmcid, expected=None):
                self.reads += 1
                if second_failure == 'upgrade' and self.reads == 1:
                    return {}
                return {'Methods': 'The dose was 50 mg. Treatment lasted 5 days.'}
        sources = Sources()
        client = httpx.AsyncClient()
        llm = SimpleNamespace(base_url=req.llm.base_url, model='dummy', client=client, deepseek=False, calls=0)
        calls, first_key, doc_ids = [], [], []

        async def native(docs, question, settings, **kwargs):
            corpus = kwargs['corpus']
            calls.append(question)
            doc_ids.append(id(docs))
            if len(calls) == 2 and second_failure == 'before_reset':
                raise TimeoutError()
            env = kwargs['env_class'](query=question, settings=settings, docs=docs, corpus=corpus,
                                     llm_model=kwargs['llm_model'], summary_llm_model=kwargs['summary_llm_model'])
            await env.reset()
            state = env.state
            self.assertTrue(state.docs.texts)
            if len(calls) == 2:
                if second_failure != 'upgrade':
                    self.assertEqual(state.session.contexts[0].id, first_key[0])
                if second_failure:
                    raise TimeoutError()
            item = state.docs.texts[0]
            state.session.contexts.append(Context(text=item, context='The dose was 50 mg.' if len(calls) == 1 else 'Treatment lasted 5 days.',
                                                  question='dose' if len(calls) == 1 else 'duration', score=9))
            await corpus.capture(state)
            if not first_key:
                first_key.append(state.session.contexts[0].id)
            keys = [c.id for c in state.session.contexts]
            state.session.context = 'Evidence\nValid Keys: ' + ', '.join(keys)
            state.session.raw_answer = 'The dose was 50 mg (' + keys[0] + ').'
            if len(keys) > 1:
                state.session.raw_answer += ' Treatment lasted 5 days (' + keys[-1] + ').'
            state.session.token_counts = {'dummy': [2, 3]}
            state.session.tool_history = [['gather_evidence'], ['gen_answer'], ['complete']]
            return SimpleNamespace(session=state.session, status='success')

        async def graph(question, model, run_round, observe, remaining):
            await run_round(['dose', 'duration'], [], 60, 1, ['read_papers'])
            before = observe()
            self.assertEqual(before['status'], 'success')
            await run_round(['dose', 'duration'], ['duration'], 60, 2, ['gather_evidence'])
            return {'version': 1, 'rounds': 2, 'persistent': False}

        # Exact resolution is separately covered by existing identity checks;
        # use known target seeds here to avoid any network call.
        with patch('app.paperqa_agent.run_agent', side_effect=native), patch('app.paperqa_agent.Corpus.resolve_primary',
                new=lambda self: self_primary(self)):
            result = await run_paperqa(req, sources, llm, time.monotonic(), public_paper, orchestrate=graph)
        await client.aclose()
        return result, calls, first_key[0], sources.reads, doc_ids

    async def test_shared_docs_keep_context_ids_and_do_not_refetch(self):
        result, calls, first_key, reads, doc_ids = await self.exercise()
        self.assertEqual(len(calls), 2)
        self.assertEqual(calls[0], calls[1])
        self.assertEqual(doc_ids[0], doc_ids[1])
        self.assertEqual(reads, 1)
        self.assertEqual(result['answer']['status'], 'success')
        self.assertEqual(len(result['answer']['citationMentions']), 2)
        self.assertEqual(result['answer']['citationMentions'][0]['contextIds'], [first_key])
        self.assertEqual(result['stats']['tokenCounts']['totalTokens'], 10)

    async def test_failed_supplement_keeps_grounded_answer_but_is_partial(self):
        result, calls, first_key, reads, _ = await self.exercise(second_failure=True)
        self.assertEqual(len(calls), 2)
        self.assertEqual(result['answer']['status'], 'truncated')
        self.assertIn('50 mg', result['answer']['text'])
        self.assertEqual(result['answer']['citationMentions'][0]['contextIds'], [first_key])
        self.assertEqual(reads, 1)

    async def test_fulltext_upgrade_failure_keeps_original_abstract_citation(self):
        result, _, key, reads, _ = await self.exercise(second_failure='upgrade')
        self.assertEqual(result['answer']['status'], 'truncated')
        self.assertIn('50 mg', result['answer']['text'])
        self.assertEqual(reads, 2)
        cited = next(p for p in result['papers'][0]['passages'] if p.get('contextId') == key)
        self.assertEqual(cited['evidenceLevel'], 'abstract')
        self.assertEqual(cited['excerpt'], 'Study abstract.')

    async def test_failure_before_second_state_does_not_duplicate_usage(self):
        result, calls, _, _, _ = await self.exercise(second_failure='before_reset')
        self.assertEqual(len(calls), 2)
        self.assertEqual(result['stats']['tokenCounts']['totalTokens'], 5)
        self.assertEqual(len(result['answer']['toolHistory']), 3)


async def self_primary(corpus):
    papers = list(corpus.by_id.values())
    for paper in papers:
        paper['exactMatch'] = True
    return papers


if __name__ == '__main__':
    unittest.main()
